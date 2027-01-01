package bo.prestamos.local;

import android.Manifest;
import android.app.*;
import android.app.KeyguardManager;
import android.content.*;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.res.Configuration;
import android.graphics.*;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.AtomicFile;
import android.util.TypedValue;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import androidx.core.content.FileProvider;
import com.google.android.gms.auth.api.signin.*;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.Executors;

public class Main extends Activity {
    WebView web;
    volatile boolean unlocked;
    boolean prompting;
    boolean awaitingActivityResult;
    long lastStoppedAt;
    static final long GRACE_MS = 20_000L;
    PinAccess access;
    PortableCopy portable;
    boolean reloadOnOpen;
    String loan, event;
    File camera;
    OnBackInvokedCallback backCallback;
    static final int LOGIN = 10, CAMERA = 11, PICK = 12, NOTIF_PERM = 13;
    static final Object LOCK = new Object();

    static File ledger(Context c) { return new File(c.getFilesDir(), "ledger.json"); }

    static String readLedger(Context c) throws Exception {
        synchronized (LOCK) {
            if (!ledger(c).exists()) return "{\"clients\":[],\"loans\":[]}";
            return new String(new AtomicFile(ledger(c)).readFully(), StandardCharsets.UTF_8);
        }
    }

    static void writeLedger(Context c, String data) throws Exception {
        synchronized (LOCK) {
            AtomicFile file = new AtomicFile(ledger(c));
            FileOutputStream out = file.startWrite();
            try {
                out.write(data.getBytes(StandardCharsets.UTF_8));
                file.finishWrite(out);
            } catch (Exception ex) {
                file.failWrite(out);
                throw ex;
            }
        }
    }

    @Override
    public void onCreate(Bundle b) {
        super.onCreate(b);
        if (!getPreferences(0).getBoolean("allowScreenshots", false)) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
        if (b != null) {
            loan = b.getString("loan");
            event = b.getString("event");
            if (b.getString("camera") != null) camera = new File(b.getString("camera"));
        }
        portable = new PortableCopy(this);
        access = new PinAccess(this);
        FrameLayout root = buildLaunchContainer();
        web = new WebView(this);
        web.setVisibility(View.INVISIBLE);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setBlockNetworkLoads(true);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
                Uri uri = r.getUrl();
                if (uri != null) {
                    String s = uri.toString();
                    if (s.startsWith("tel:") || s.startsWith("https://wa.me/")) {
                        try {
                            awaitingActivityResult = true;
                            startActivity(new Intent(Intent.ACTION_VIEW, uri));
                        } catch (Exception ex) {
                            awaitingActivityResult = false;
                            msg("No hay una aplicación disponible para abrir este enlace.");
                        }
                    }
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView w, String url) { deliver(); }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        Cloud.schedule(this);
        Reminders.schedule(this);
        if (Build.VERSION.SDK_INT >= 33) {
            backCallback = this::handleBackAction;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback
            );
        }
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private FrameLayout buildLaunchContainer() {
        String prefTheme = getPreferences(0).getString("theme", "auto");
        boolean isDark = "dark".equals(prefTheme) || (!"light".equals(prefTheme)
            && (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(isDark ? 0xFF171615 : 0xFFFBF8F3);

        LinearLayout centerBrand = new LinearLayout(this);
        centerBrand.setOrientation(LinearLayout.VERTICAL);
        centerBrand.setGravity(Gravity.CENTER_HORIZONTAL);
        ImageView appIcon = new ImageView(this);
        appIcon.setImageResource(R.drawable.arena_dolar);
        appIcon.setAdjustViewBounds(true);
        LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams(dp(64), dp(64));
        iconLp.bottomMargin = dp(10);
        centerBrand.addView(appIcon, iconLp);

        TextView appLabel = new TextView(this);
        appLabel.setText("Mis préstamos");
        appLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        appLabel.setTypeface(Typeface.DEFAULT_BOLD);
        appLabel.setTextColor(isDark ? 0xFFF1EEEB : 0xFF2A2520);
        centerBrand.addView(appLabel);

        FrameLayout.LayoutParams centerLp = new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER_HORIZONTAL | Gravity.TOP);
        centerLp.topMargin = dp(88);
        root.addView(centerBrand, centerLp);

        LinearLayout devBlock = new LinearLayout(this);
        devBlock.setOrientation(LinearLayout.VERTICAL);
        devBlock.setGravity(Gravity.CENTER_HORIZONTAL);

        TextView devCaption = new TextView(this);
        devCaption.setText("Desarrollado por:");
        devCaption.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        devCaption.setTextColor(isDark ? 0xFFB8AEA2 : 0xFF675E54);
        LinearLayout.LayoutParams capLp = new LinearLayout.LayoutParams(-2, -2);
        capLp.bottomMargin = dp(6);
        devBlock.addView(devCaption, capLp);

        ImageView devLogo = new ImageView(this);
        devLogo.setImageResource(isDark ? R.drawable.helptech_lp_dark : R.drawable.helptech_lp);
        devLogo.setAdjustViewBounds(true);
        devLogo.setContentDescription("HelpTech_LP");
        devBlock.addView(devLogo, new FrameLayout.LayoutParams(-2, dp(44)));

        FrameLayout.LayoutParams devLp = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        devLp.bottomMargin = dp(28);
        root.addView(devBlock, devLp);
        return root;
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
        }
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBackAction();
    }

    private void handleBackAction() {
        if (!unlocked || web == null) {
            finish();
            return;
        }
        web.evaluateJavascript("typeof handleBack==='function' && handleBack()", result -> {
            if (!"true".equals(result)) {
                new AlertDialog.Builder(Main.this)
                    .setTitle("Salir de Mis préstamos")
                    .setMessage("¿Deseas cerrar la aplicación?")
                    .setNegativeButton("Cancelar", null)
                    .setPositiveButton("Salir", (d, w) -> finish())
                    .show();
            }
        });
    }

    @Override
    protected void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        b.putString("loan", loan);
        b.putString("event", event);
        if (camera != null) b.putString("camera", camera.getPath());
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (unlocked) {
            web.setVisibility(View.VISIBLE);
            deliver();
            return;
        }
        if (prompting) return;
        boolean withinGrace = lastStoppedAt > 0 && (SystemClock.elapsedRealtime() - lastStoppedAt) < GRACE_MS;
        if (awaitingActivityResult || withinGrace) {
            awaitingActivityResult = false;
            if (web.getUrl() != null) {
                open();
                return;
            }
        }
        access.openWithAppPin();
    }

    @Override
    protected void onStop() {
        super.onStop();
        boolean wasUnlocked = unlocked;
        access.dismiss();
        if (!awaitingActivityResult) {
            unlocked = false;
        }
        lastStoppedAt = wasUnlocked ? SystemClock.elapsedRealtime() : 0;
        web.setVisibility(View.INVISIBLE);
    }

    void open() {
        unlocked = true;
        lastStoppedAt = 0;
        web.setVisibility(View.VISIBLE);
        if (web.getUrl() == null) web.loadUrl("file:///android_asset/index.html");
        else if (reloadOnOpen) { reloadOnOpen = false; web.reload(); }
        else deliver();
        portable.confirm();
        ensureNotificationPermission();
        Executors.newSingleThreadExecutor().execute(() -> Reminders.checkNow(this));
    }

    void ensureNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 && !Reminders.hasPermission(this)
            && !getPreferences(0).getBoolean("notifPermAsked", false)) {
            getPreferences(0).edit().putBoolean("notifPermAsked", true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIF_PERM);
        }
    }

    void deliver() {
        String pending = getPreferences(0).getString("pending", null);
        if (!unlocked || pending == null) return;
        web.evaluateJavascript("typeof attached==='function' && (attached(" + pending + "),true)", result -> {
            if ("true".equals(result)) getPreferences(0).edit().remove("pending").commit();
        });
    }

    void msg(String s) {
        runOnUiThread(() -> Toast.makeText(this, s, Toast.LENGTH_LONG).show());
    }

    public class Bridge {
        @JavascriptInterface public void exportCopy() { runOnUiThread(() -> portable.pick(true)); }
        @JavascriptInterface public void importCopy() { runOnUiThread(() -> portable.pick(false)); }

        @JavascriptInterface public void printReport() {
            runOnUiThread(() -> {
                if (!unlocked) return;
                android.print.PrintManager manager = getSystemService(android.print.PrintManager.class);
                manager.print("Reporte de préstamos", web.createPrintDocumentAdapter("Reporte de préstamos"), null);
            });
        }

        @JavascriptInterface public void shareText(String title, String text) {
            runOnUiThread(() -> {
                if (!unlocked || text == null || text.isEmpty()) return;
                Intent send = new Intent(Intent.ACTION_SEND)
                    .setType("text/plain")
                    .putExtra(Intent.EXTRA_SUBJECT, title == null ? "Mis préstamos" : title)
                    .putExtra(Intent.EXTRA_TEXT, text);
                try {
                    awaitingActivityResult = true;
                    startActivity(Intent.createChooser(send, title == null ? "Compartir" : title));
                } catch (Exception ex) {
                    awaitingActivityResult = false;
                    msg("No se pudo abrir el menú para compartir.");
                }
            });
        }

        @JavascriptInterface public boolean initialSetupDone() { return getPreferences(0).getBoolean("initialSetupDone", false); }
        @JavascriptInterface public void setTheme(String theme) {
            if ("light".equals(theme) || "dark".equals(theme) || "auto".equals(theme)) {
                getPreferences(0).edit().putString("theme", theme).apply();
            }
        }
        @JavascriptInterface public void setAllowScreenshots(boolean allow) {
            getPreferences(0).edit().putBoolean("allowScreenshots", allow).apply();
            runOnUiThread(() -> {
                if (allow) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            });
        }
        @JavascriptInterface public String signingSha1() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                Signature[] sigs = info.signingInfo != null ? info.signingInfo.getApkContentsSigners() : null;
                if (sigs == null || sigs.length == 0) return "";
                byte[] digest = MessageDigest.getInstance("SHA-1").digest(sigs[0].toByteArray());
                StringBuilder sb = new StringBuilder();
                for (int i = 0; i < digest.length; i++) {
                    if (i > 0) sb.append(':');
                    sb.append(String.format(Locale.ROOT, "%02X", digest[i]));
                }
                return sb.toString();
            } catch (Exception e) {
                return "";
            }
        }
        @JavascriptInterface public String appId() { return getPackageName(); }
        @JavascriptInterface public void copyText(String label, String text) {
            runOnUiThread(() -> {
                ClipboardManager cm = getSystemService(ClipboardManager.class);
                if (cm != null && text != null) {
                    cm.setPrimaryClip(ClipData.newPlainText(label == null ? "Texto" : label, text));
                    msg("Copiado al portapapeles.");
                }
            });
        }
        @JavascriptInterface public boolean hasAccessPin() { return access.hasPin(); }
        @JavascriptInterface public boolean finishInitialSetup() { return unlocked && getPreferences(0).edit().putBoolean("initialSetupDone", true).commit(); }
        @JavascriptInterface public void configurePin() { runOnUiThread(() -> { if (unlocked) access.configure(); }); }
        @JavascriptInterface public void checkReminders() {
            Executors.newSingleThreadExecutor().execute(() -> Reminders.checkNow(Main.this));
        }
        @JavascriptInterface public void setReminderConfig(boolean enabled, int hour) {
            Reminders.setConfig(Main.this, enabled, hour);
            if (enabled) Executors.newSingleThreadExecutor().execute(() -> Reminders.checkNow(Main.this));
        }
        @JavascriptInterface public void testReminder() {
            runOnUiThread(() -> {
                if (!Reminders.hasPermission(Main.this) && Build.VERSION.SDK_INT >= 33) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIF_PERM);
                    msg("Permite las notificaciones para recibir los avisos de cobro.");
                    return;
                }
                Executors.newSingleThreadExecutor().execute(() -> {
                    boolean sent = Reminders.sendTest(Main.this);
                    msg(sent ? "Notificación de recordatorio enviada." : "No se pudo mostrar la notificación.");
                });
            });
        }

        @JavascriptInterface public String read() {
            if (!unlocked) throw new IllegalStateException();
            try { return readLedger(Main.this); } catch (Exception e) { throw new IllegalStateException(e); }
        }

        @JavascriptInterface public boolean save(String data) {
            if (!unlocked) return false;
            try { writeLedger(Main.this, data); return true; } catch (Exception e) { return false; }
        }

        @JavascriptInterface public void attach(String l, String e) {
            loan = l;
            event = e;
            runOnUiThread(() -> new AlertDialog.Builder(Main.this)
                .setTitle("Adjuntar comprobante")
                .setItems(new String[]{"Tomar foto", "Elegir imagen"}, (d, i) -> {
                    try {
                        awaitingActivityResult = true;
                        if (i == 0) {
                            camera = File.createTempFile("foto", ".jpg", getCacheDir());
                            Uri uri = FileProvider.getUriForFile(Main.this, getPackageName() + ".files", camera);
                            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri);
                            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                            startActivityForResult(intent, CAMERA);
                        } else {
                            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*"), PICK);
                        }
                    } catch (Exception ex) {
                        awaitingActivityResult = false;
                        msg("No se pudo abrir la cámara o galería.");
                    }
                }).show());
        }

        @JavascriptInterface public void photo(String name) {
            if (name == null || !name.matches("[a-f0-9-]+[.]jpg")) return;
            runOnUiThread(() -> {
                File f = new File(getFilesDir(), name);
                if (!f.exists()) { msg("El archivo del comprobante no se encuentra en este dispositivo."); return; }
                ImageView image = new ImageView(Main.this);
                image.setAdjustViewBounds(true);
                image.setImageBitmap(BitmapFactory.decodeFile(f.getPath()));
                new AlertDialog.Builder(Main.this).setView(image).setPositiveButton("Cerrar", null).show();
            });
        }

        @JavascriptInterface public void connect() {
            runOnUiThread(() -> {
                awaitingActivityResult = true;
                GoogleSignInOptions options = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                    .requestEmail()
                    .requestScopes(new Scope(Cloud.SCOPE))
                    .build();
                startActivityForResult(GoogleSignIn.getClient(Main.this, options).getSignInIntent(), LOGIN);
            });
        }

        @JavascriptInterface public void backup() { Cloud.now(Main.this); msg("Respaldo solicitado. Consulte su estado en Respaldo."); }
        @JavascriptInterface public String status() { return Cloud.status(Main.this); }
        @JavascriptInterface public void restore() {
            Executors.newSingleThreadExecutor().execute(() -> {
                try { new Cloud(Main.this).choose(Main.this); } catch (Exception e) { msg(e.getMessage()); }
            });
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == NOTIF_PERM && results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            Reminders.schedule(this);
            Executors.newSingleThreadExecutor().execute(() -> Reminders.checkNow(this));
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        awaitingActivityResult = false;
        if (code == PortableCopy.EXPORT || code == PortableCopy.IMPORT) {
            if (result == RESULT_OK && data != null && data.getData() != null) portable.chosen(code, data.getData());
            return;
        }
        if (code == LOGIN) {
            try {
                GoogleSignIn.getSignedInAccountFromIntent(data).getResult(ApiException.class);
                msg("Cuenta conectada.");
            } catch (ApiException ex) {
                int sc = ex.getStatusCode();
                if (sc == 10) msg("Error OAuth (10): registra el paquete y SHA-1 en Google Cloud.");
                else if (sc == 12501) msg("Inicio de sesión cancelado.");
                else if (sc == 7) msg("Sin conexión a internet para conectar Google Drive.");
                else if (sc == 12500) msg("Error OAuth (12500): revisa la pantalla de consentimiento y usuarios de prueba.");
                else msg("Google Drive no conectado (código " + sc + ").");
            } catch (Exception ex) {
                msg("Google Drive no conectado. Revise la cuenta y la configuración OAuth.");
            }
            return;
        }
        if (result != RESULT_OK || (code != PICK && code != CAMERA)) return;
        try {
            Uri uri = code == PICK ? data.getData() : Uri.fromFile(camera);
            Bitmap bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContentResolver(), uri), (dec, info, src) -> {
                int w = info.getSize().getWidth(), h = info.getSize().getHeight();
                double ratio = Math.min(1, 1920.0 / Math.max(w, h));
                dec.setTargetSize(Math.max(1, (int) (w * ratio)), Math.max(1, (int) (h * ratio)));
            });
            String name = UUID.randomUUID() + ".jpg";
            try (FileOutputStream out = openFileOutput(name, MODE_PRIVATE)) {
                if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 85, out)) throw new IOException();
            }
            getPreferences(0).edit().putString("pending", JSONObject.quote(loan) + "," + JSONObject.quote(event) + "," + JSONObject.quote(name)).commit();
            if (code == CAMERA && camera != null) camera.delete();
            deliver();
        } catch (Exception ex) {
            msg("No se pudo guardar la imagen.");
        }
    }
}
