package bo.prestamos.local;

import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import org.json.*;
import java.io.*;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.zip.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

final class PortableCopy {
    static final int EXPORT = 40, IMPORT = 41;
    final Main activity;
    Uri pending;
    boolean busy;

    PortableCopy(Main a) { activity = a; }

    void pick(boolean export) {
        if (!activity.unlocked || busy) return;
        Intent i = new Intent(export ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/zip");
        if (export) {
            i.putExtra(Intent.EXTRA_TITLE, "Mis-prestamos-" + LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss")) + ".zip");
        }
        try {
            activity.awaitingActivityResult = true;
            activity.startActivityForResult(i, export ? EXPORT : IMPORT);
        } catch (Exception e) {
            activity.awaitingActivityResult = false;
            activity.msg("No hay un selector de archivos disponible.");
        }
    }

    void chosen(int code, Uri uri) {
        if (code == EXPORT) {
            run(() -> {
                int missing = exportFile(uri);
                return missing > 0
                    ? "Copia guardada (" + missing + " comprobante(s) local(es) no encontrado(s))."
                    : "Copia guardada.";
            });
        } else {
            pending = uri;
            confirm();
        }
    }

    void confirm() {
        if (!activity.unlocked || pending == null) return;
        Uri uri = pending;
        pending = null;
        new AlertDialog.Builder(activity)
            .setTitle("Restaurar copia")
            .setMessage("Esta copia reemplazará los préstamos y movimientos actuales en este celular.")
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Restaurar", (d, w) -> run(() -> {
                restore(uri);
                return "Copia restaurada.";
            })).show();
    }

    interface Operation { String execute() throws Exception; }

    void run(Operation op) {
        if (busy) return;
        busy = true;
        activity.web.setEnabled(false);
        new Thread(() -> {
            String msg;
            try { msg = op.execute(); }
            catch (Exception e) { msg = "No se completó la copia: " + e.getMessage(); }
            final String result = msg;
            activity.runOnUiThread(() -> {
                busy = false;
                activity.web.setEnabled(true);
                activity.msg(result);
            });
        }).start();
    }

    static byte[] bounded(InputStream in, int max) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[32768];
        int n;
        while ((n = in.read(buf)) != -1) {
            if (n > max - out.size()) throw new IOException("Archivo demasiado grande.");
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    static Set<String> photos(JSONObject ledger) throws JSONException {
        Set<String> result = new HashSet<>();
        for (String group : Arrays.asList("loans", "rentals")) {
            JSONArray items = ledger.optJSONArray(group);
            if (items == null) continue;
            for (int i = 0; i < items.length(); i++) {
                JSONArray history = items.getJSONObject(i).optJSONArray("history");
                if (history == null) continue;
                for (int j = 0; j < history.length(); j++) {
                    JSONObject item = history.getJSONObject(j);
                    if (!item.has("photo")) continue;
                    String name = item.getString("photo");
                    if (!name.matches("[a-f0-9-]{1,64}\\.jpg")) throw new JSONException("Comprobante inválido.");
                    result.add(name);
                }
            }
        }
        return result;
    }

    int exportFile(Uri uri) throws Exception {
        String data = Main.readLedger(activity);
        int missing = 0;
        try (ZipOutputStream z = new ZipOutputStream(activity.getContentResolver().openOutputStream(uri, "wt"))) {
            z.putNextEntry(new ZipEntry("prestamos-v1.json"));
            z.write(data.getBytes(StandardCharsets.UTF_8));
            z.closeEntry();
            for (String name : photos(new JSONObject(data))) {
                File f = new File(activity.getFilesDir(), name);
                if (!f.exists()) {
                    missing++;
                    continue;
                }
                z.putNextEntry(new ZipEntry(name));
                Files.copy(f.toPath(), z);
                z.closeEntry();
            }
        }
        return missing;
    }

    static void check(Object node, String key) throws JSONException {
        if (node instanceof JSONObject) {
            JSONObject o = (JSONObject) node;
            for (Iterator<String> it = o.keys(); it.hasNext(); ) {
                String k = it.next();
                check(o.get(k), k);
            }
        } else if (node instanceof JSONArray) {
            JSONArray a = (JSONArray) node;
            for (int i = 0; i < a.length(); i++) check(a.get(i), key);
        } else if (Arrays.asList("id", "client", "movement").contains(key) && !node.toString().matches("[a-zA-Z0-9-]{1,100}")) {
            throw new JSONException("Identificador inválido.");
        } else if (key.equals("date") && !node.toString().matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) {
            throw new JSONException("Fecha inválida.");
        }
    }

    void restore(Uri uri) throws Exception {
        File temp = File.createTempFile("respaldo", ".zip", activity.getCacheDir());
        List<File> imported = new ArrayList<>();
        boolean committed = false;
        try {
            try (InputStream in = activity.getContentResolver().openInputStream(uri); OutputStream out = new FileOutputStream(temp)) {
                byte[] buf = new byte[32768];
                int n;
                long total = 0;
                while ((n = in.read(buf)) != -1) {
                    total += n;
                    if (total > temp.getUsableSpace() / 2 + temp.length()) throw new IOException("Espacio insuficiente.");
                    out.write(buf, 0, n);
                }
            }
            try (ZipFile zip = new ZipFile(temp)) {
                ZipEntry header = zip.getEntry("prestamos-v1.json");
                if (header == null) throw new IOException("Formato de copia desconocido.");
                JSONObject data;
                try (InputStream in = zip.getInputStream(header)) {
                    data = new JSONObject(new String(bounded(in, 32 * 1024 * 1024), StandardCharsets.UTF_8));
                }
                check(data, "");
                Set<String> clients = new HashSet<>();
                JSONArray people = data.getJSONArray("clients"), loans = data.getJSONArray("loans");
                for (int i = 0; i < people.length(); i++) {
                    JSONObject p = people.getJSONObject(i);
                    p.getString("name");
                    clients.add(p.getString("id"));
                }
                for (int i = 0; i < loans.length(); i++) {
                    JSONObject l = loans.getJSONObject(i);
                    l.getString("id");
                    if (!clients.contains(l.getString("client"))) throw new IOException("Cliente ausente.");
                    JSONArray rows = l.getJSONArray("rows");
                    for (int j = 0; j < rows.length(); j++) {
                        JSONObject q = rows.getJSONObject(j);
                        q.getString("date");
                        q.getLong("capital");
                        q.getLong("interest");
                    }
                    JSONArray h = l.getJSONArray("history");
                    for (int j = 0; j < h.length(); j++) {
                        JSONObject e = h.getJSONObject(j);
                        e.getString("id");
                        e.getString("kind");
                        e.getString("time");
                    }
                }
                JSONArray rentals = data.optJSONArray("rentals");
                if (rentals != null) {
                    for (int i = 0; i < rentals.length(); i++) {
                        JSONObject r = rentals.getJSONObject(i);
                        r.getString("id");
                        r.getJSONObject("tenant").getString("name");
                        JSONArray rh = r.optJSONArray("history");
                        if (rh != null) {
                            for (int j = 0; j < rh.length(); j++) {
                                JSONObject e = rh.getJSONObject(j);
                                e.getString("id");
                                e.getString("kind");
                                e.getString("time");
                            }
                        }
                    }
                }
                for (String name : photos(data)) {
                    ZipEntry entry = zip.getEntry(name);
                    if (entry == null) continue; // Tolerant if photo was missing on source export
                    byte[] photo;
                    try (InputStream in = zip.getInputStream(entry)) { photo = bounded(in, 16 * 1024 * 1024); }
                    File f = new File(activity.getFilesDir(), name);
                    if (f.exists()) {
                        if (!Arrays.equals(Files.readAllBytes(f.toPath()), photo)) throw new IOException("Comprobante incompatible con el existente.");
                    } else {
                        imported.add(f);
                        Files.write(f.toPath(), photo);
                    }
                }
                Main.writeLedger(activity, data.toString());
                committed = true;
                activity.runOnUiThread(() -> {
                    if (activity.unlocked) activity.web.reload();
                    else activity.reloadOnOpen = true;
                });
            }
        } finally {
            temp.delete();
            if (!committed) for (File f : imported) f.delete();
        }
    }
}
