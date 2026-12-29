package bo.prestamos.local;

import android.app.AlertDialog;
import android.app.KeyguardManager;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricPrompt;
import android.os.CancellationSignal;
import android.text.InputFilter;
import android.text.InputType;
import android.util.Base64;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.LinearLayout;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.function.Consumer;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

final class PinAccess {
    private final Main activity;
    private final SharedPreferences prefs;
    private AlertDialog dialog;

    PinAccess(Main activity) {
        this.activity = activity;
        prefs = activity.getSharedPreferences("access", 0);
    }

    void dismiss() {
        if (dialog != null) dialog.dismiss();
        dialog = null;
    }

    private static byte[] derive(String pin, byte[] salt) {
        PBEKeySpec spec = new PBEKeySpec(pin.toCharArray(), salt, 120000, 256);
        try {
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        } finally {
            spec.clearPassword();
        }
    }

    private boolean check(String pin) {
        byte[] salt = Base64.decode(prefs.getString("salt", ""), Base64.DEFAULT);
        byte[] expected = Base64.decode(prefs.getString("hash", ""), Base64.DEFAULT);
        return MessageDigest.isEqual(expected, derive(pin, salt));
    }

    private void prompt(String title, String message, boolean recovery, Consumer<String> action) {
        dismiss();
        EditText input = new EditText(activity);
        input.setSingleLine();
        input.setHint("4 dígitos");
        input.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(4)});
        LinearLayout box = new LinearLayout(activity);
        int gap = (int) (24 * activity.getResources().getDisplayMetrics().density);
        box.setPadding(gap, gap / 2, gap, 0);
        box.addView(input, new LinearLayout.LayoutParams(-1, -2));
        AlertDialog.Builder builder = new AlertDialog.Builder(activity)
            .setTitle(title)
            .setView(box)
            .setPositiveButton("Continuar", null)
            .setNegativeButton("Cancelar", (d, w) -> cancel());
        if (message != null && !message.isEmpty()) builder.setMessage(message);
        if (recovery) builder.setNeutralButton("Olvidé mi PIN", (d, w) -> recover());
        dialog = builder.create();
        dialog.setOnCancelListener(d -> cancel());
        if (dialog.getWindow() != null) {
            dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE);
        }
        dialog.show();
        input.requestFocus();
        dialog.getButton(-1).setOnClickListener(v -> {
            String value = input.getText().toString();
            if (!value.matches("[0-9]{4}")) {
                input.setError("Ingrese cuatro dígitos.");
                return;
            }
            action.accept(value);
        });
    }

    private void cancel() {
        if (!activity.unlocked) activity.finish();
    }

    private void authenticate(String title, boolean recovery, Runnable next) {
        prompt(title, null, recovery, pin -> {
            long now = System.currentTimeMillis();
            if (now < prefs.getLong("wait", 0)) {
                activity.msg("Espere un minuto antes de volver a intentar.");
                return;
            }
            if (!check(pin)) {
                int count = prefs.getInt("tries", 0) + 1;
                prefs.edit().putInt("tries", count % 5).putLong("wait", count % 5 == 0 ? now + 60000 : 0).commit();
                activity.msg("PIN incorrecto.");
                return;
            }
            prefs.edit().remove("tries").remove("wait").commit();
            dismiss();
            next.run();
        });
    }

    void openWithAppPin() {
        if (!hasPin()) {
            newPin("Configurar PIN de acceso", "Primer inicio: crea un PIN de 4 dígitos para abrir Mis préstamos.");
            return;
        }
        authenticate("PIN de Mis préstamos", true, activity::open);
    }

    boolean hasPin() { return prefs.contains("hash"); }

    void configure() {
        if (hasPin()) authenticate("PIN actual", false, () -> newPin("Nuevo PIN de acceso", null));
        else newPin("Nuevo PIN de acceso", null);
    }

    private void recover() {
        if (!activity.getSystemService(KeyguardManager.class).isDeviceSecure()) {
            activity.msg("Configure el bloqueo de pantalla de Android para restablecer su PIN.");
            cancel();
            return;
        }
        dismiss();
        activity.prompting = true;
        new BiometricPrompt.Builder(activity)
            .setTitle("Restablecer PIN")
            .setSubtitle("Confirma tu identidad del dispositivo para crear un nuevo PIN")
            .setAllowedAuthenticators(32768 | 255)
            .build()
            .authenticate(new CancellationSignal(), activity.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) {
                    activity.prompting = false;
                    newPin("Nuevo PIN de acceso", null);
                }

                @Override
                public void onAuthenticationError(int code, CharSequence s) {
                    activity.prompting = false;
                    openWithAppPin();
                }
            });
    }

    private void newPin(String title, String message) {
        prompt(title, message, false, first -> {
            prompt("Repita el nuevo PIN", null, false, second -> {
                if (!first.equals(second)) {
                    activity.msg("Los PIN no coinciden.");
                    return;
                }
                byte[] salt = new byte[16];
                new SecureRandom().nextBytes(salt);
                if (!prefs.edit()
                    .putString("salt", Base64.encodeToString(salt, Base64.NO_WRAP))
                    .putString("hash", Base64.encodeToString(derive(first, salt), Base64.NO_WRAP))
                    .remove("tries").remove("wait").commit()) {
                    activity.msg("No se pudo guardar el PIN.");
                    return;
                }
                dismiss();
                activity.msg("PIN guardado.");
                if (!activity.unlocked) activity.open();
                else activity.web.evaluateJavascript("window.pinSetupSaved && window.pinSetupSaved()", null);
            });
        });
    }
}
