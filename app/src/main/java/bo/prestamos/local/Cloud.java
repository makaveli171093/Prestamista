package bo.prestamos.local;

import android.app.AlertDialog;
import android.content.*;
import androidx.work.*;
import com.google.android.gms.auth.GoogleAuthUtil;
import com.google.android.gms.auth.api.signin.*;
import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.time.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.regex.*;

public final class Cloud {
    static final String SCOPE = "https://www.googleapis.com/auth/drive.appdata";
    static final String API = "https://www.googleapis.com/drive/v3/files";
    static final ZoneId ZONE = ZoneId.of("America/La_Paz");
    static final Object TRANSFER = new Object();
    final Context ctx;
    final String token;

    Cloud(Context c) throws Exception {
        ctx = c;
        GoogleSignInAccount account = GoogleSignIn.getLastSignedInAccount(c);
        if (account == null || account.getAccount() == null) throw new IOException("Conecte su cuenta de Google Drive.");
        token = GoogleAuthUtil.getToken(c, account.getAccount(), "oauth2:" + SCOPE);
    }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("drive", 0); }

    static String status(Context c) {
        return prefs(c).getString("status", "Sin copia verificada.") + " · Última copia: " + prefs(c).getString("last", "ninguna");
    }

    static Constraints network() { return new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build(); }

    static void schedule(Context c) {
        long due = prefs(c).getLong("due", 0);
        if (due == 0) {
            ZonedDateTime now = ZonedDateTime.now(ZONE), first = now.toLocalDate().atTime(23, 0).atZone(ZONE);
            if (!first.isAfter(now)) first = first.plusDays(1);
            due = first.toInstant().toEpochMilli();
            prefs(c).edit().putLong("due", due).commit();
        }
        OneTimeWorkRequest task = new OneTimeWorkRequest.Builder(Job.class)
            .setConstraints(network())
            .setInitialDelay(Math.max(0, due - System.currentTimeMillis()), TimeUnit.MILLISECONDS)
            .setInputData(new Data.Builder().putLong("due", due).build())
            .build();
        WorkManager.getInstance(c).enqueueUniqueWork("turno-" + due, ExistingWorkPolicy.KEEP, task);
    }

    static void now(Context c) {
        WorkManager.getInstance(c).enqueueUniqueWork("manual", ExistingWorkPolicy.KEEP,
            new OneTimeWorkRequest.Builder(Job.class).setConstraints(network()).build());
    }

    public static final class Job extends Worker {
        public Job(Context c, WorkerParameters p) { super(c, p); }

        @Override
        public Result doWork() {
            Context c = getApplicationContext();
            try {
                synchronized (TRANSFER) { new Cloud(c).upload(); }
                long due = getInputData().getLong("due", 0);
                if (due > 0) {
                    while (due <= System.currentTimeMillis()) due += TimeUnit.DAYS.toMillis(2);
                    prefs(c).edit().putLong("due", due).commit();
                    schedule(c);
                }
                return Result.success();
            } catch (Exception ex) {
                prefs(c).edit().putString("status", "Respaldo pendiente: " + ex.getMessage()).apply();
                return Result.retry();
            }
        }
    }

    byte[] call(String method, String url, String type, byte[] body) throws Exception {
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        try {
            con.setConnectTimeout(20000);
            con.setReadTimeout(60000);
            con.setRequestMethod(method);
            con.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                con.setDoOutput(true);
                con.setRequestProperty("Content-Type", type);
                try (OutputStream out = con.getOutputStream()) { out.write(body); }
            }
            int code = con.getResponseCode();
            if (code < 200 || code >= 300) throw new IOException("Google Drive (" + code + ")");
            try (InputStream in = con.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                return out.toByteArray();
            }
        } finally {
            con.disconnect();
        }
    }

    static String enc(String s) throws Exception { return URLEncoder.encode(s, "UTF-8"); }

    Map<String, String> files() throws Exception {
        Map<String, String> map = new TreeMap<>();
        String page = "";
        do {
            String url = API + "?spaces=appDataFolder&q=trashed%3Dfalse&fields=nextPageToken,files(id,name)&pageSize=1000"
                + (page.isEmpty() ? "" : "&pageToken=" + enc(page));
            JSONObject r = new JSONObject(new String(call("GET", url, null, null), StandardCharsets.UTF_8));
            JSONArray items = r.getJSONArray("files");
            for (int i = 0; i < items.length(); i++) {
                JSONObject item = items.getJSONObject(i);
                map.put(item.getString("name"), item.getString("id"));
            }
            page = r.optString("nextPageToken", "");
        } while (!page.isEmpty());
        return map;
    }

    byte[] get(String id) throws Exception { return call("GET", API + "/" + id + "?alt=media", null, null); }

    String put(String name, byte[] bytes) throws Exception {
        String boundary = UUID.randomUUID().toString();
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        JSONObject meta = new JSONObject().put("name", name).put("parents", new JSONArray().put("appDataFolder"));
        data.write(("--" + boundary + "\r\nContent-Type: application/json\r\n\r\n" + meta
            + "\r\n--" + boundary + "\r\nContent-Type: application/octet-stream\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        data.write(bytes);
        data.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        String id = new JSONObject(new String(call("POST",
            "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
            "multipart/related; boundary=" + boundary, data.toByteArray()), StandardCharsets.UTF_8)).getString("id");
        if (!Arrays.equals(bytes, get(id))) throw new IOException("La verificación de la copia falló.");
        return id;
    }

    static String hash(byte[] b) throws Exception {
        StringBuilder s = new StringBuilder();
        for (byte v : MessageDigest.getInstance("SHA-256").digest(b)) s.append(String.format(Locale.ROOT, "%02x", v));
        return s.toString();
    }

    static List<String> snapshots(Map<String, String> map) {
        List<String> list = new ArrayList<>();
        for (String key : map.keySet()) if (key.startsWith("copia-")) list.add(key);
        list.sort(Collections.reverseOrder());
        return list;
    }

    void upload() throws Exception {
        String ledger = Main.readLedger(ctx);
        byte[] bytes = ledger.getBytes(StandardCharsets.UTF_8);
        String digest = hash(bytes);
        Map<String, String> map = files();
        List<String> copies = snapshots(map);
        int missingPhotos = 0;
        if (copies.isEmpty() || !copies.get(0).endsWith(digest)) {
            JSONObject pictures = new JSONObject();
            Matcher m = Pattern.compile("\"photo\"\\s*:\\s*\"([a-f0-9-]+[.]jpg)\"").matcher(ledger);
            while (m.find()) {
                String local = m.group(1);
                if (pictures.has(local)) continue;
                File photoFile = new File(ctx.getFilesDir(), local);
                if (!photoFile.exists()) {
                    missingPhotos++;
                    continue;
                }
                byte[] b = Files.readAllBytes(photoFile.toPath());
                String object = "img-" + hash(b);
                if (!map.containsKey(object)) map.put(object, put(object, b));
                pictures.put(local, object);
            }
            String key = "copia-" + System.currentTimeMillis() + "-" + digest;
            JSONObject snapshot = new JSONObject().put("ledger", new JSONObject(ledger)).put("photos", pictures);
            map.put(key, put(key, snapshot.toString().getBytes(StandardCharsets.UTF_8)));
            copies = snapshots(map);
        }
        Set<String> keep = new HashSet<>();
        for (String key : copies.subList(0, Math.min(2, copies.size()))) {
            JSONObject imgs = load(map, key).getJSONObject("photos");
            for (Iterator<String> it = imgs.keys(); it.hasNext(); ) keep.add(imgs.getString(it.next()));
        }
        for (int i = 2; i < copies.size(); i++) call("DELETE", API + "/" + map.get(copies.get(i)), null, null);
        for (String key : map.keySet()) if (key.startsWith("img-") && !keep.contains(key)) call("DELETE", API + "/" + map.get(key), null, null);
        long time = Long.parseLong(copies.get(0).split("-")[1]);
        String statusText = missingPhotos > 0
            ? "Copia verificada (" + missingPhotos + " comprobante(s) local(es) ausente(s))"
            : "Copia verificada";
        prefs(ctx).edit()
            .putString("status", statusText)
            .putString("last", Instant.ofEpochMilli(time).atZone(ZONE).toLocalDateTime().toString())
            .commit();
    }

    JSONObject load(Map<String, String> map, String key) throws Exception {
        String id = map.get(key);
        if (id == null) throw new IOException("Copia no encontrada en Drive.");
        return new JSONObject(new String(get(id), StandardCharsets.UTF_8));
    }

    void choose(Main activity) throws Exception {
        Map<String, String> map = files();
        List<String> keys = snapshots(map);
        if (keys.isEmpty()) { activity.msg("Todavía no hay copias."); return; }
        String[] labels = new String[keys.size()];
        for (int i = 0; i < labels.length; i++) {
            labels[i] = Instant.ofEpochMilli(Long.parseLong(keys.get(i).split("-")[1])).atZone(ZONE).toLocalDateTime().toString();
        }
        activity.runOnUiThread(() -> new AlertDialog.Builder(activity)
            .setTitle("Elegir copia")
            .setItems(labels, (d, i) -> new AlertDialog.Builder(activity)
                .setMessage("¿Reemplazar los datos locales por la copia del " + labels[i] + "?")
                .setNegativeButton("Volver", null)
                .setPositiveButton("Restaurar", (dd, w) -> {
                    activity.web.setEnabled(false);
                    new Thread(() -> {
                        List<File> imported = new ArrayList<>();
                        boolean committed = false;
                        try {
                            synchronized (TRANSFER) {
                                JSONObject snap = load(map, keys.get(i));
                                JSONObject imgs = snap.getJSONObject("photos");
                                JSONObject ledger = snap.getJSONObject("ledger");
                                PortableCopy.check(ledger, "");
                                ledger.getJSONArray("loans");
                                ledger.getJSONArray("clients");
                                for (Iterator<String> it = imgs.keys(); it.hasNext(); ) {
                                    String name = it.next(), obj = imgs.getString(name);
                                    if (!name.matches("[a-f0-9-]+[.]jpg")) throw new IOException("Nombre de comprobante incorrecto.");
                                    String fileId = map.get(obj);
                                    if (fileId == null) throw new IOException("Falta un comprobante en Google Drive.");
                                    byte[] b = get(fileId);
                                    if (!obj.equals("img-" + hash(b))) throw new IOException("Comprobante incompleto.");
                                    File out = new File(ctx.getFilesDir(), name);
                                    if (!out.exists()) imported.add(out);
                                    Files.write(out.toPath(), b);
                                }
                                Main.writeLedger(ctx, ledger.toString());
                                committed = true;
                            }
                            activity.runOnUiThread(() -> activity.web.reload());
                            activity.msg("Copia restaurada.");
                        } catch (Exception e) {
                            activity.msg("Restauración fallida: " + e.getMessage());
                        } finally {
                            if (!committed) for (File f : imported) f.delete();
                            activity.runOnUiThread(() -> activity.web.setEnabled(true));
                        }
                    }).start();
                }).show()).show());
    }
}
