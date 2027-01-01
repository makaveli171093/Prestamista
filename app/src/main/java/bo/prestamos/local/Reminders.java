package bo.prestamos.local;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.work.*;
import org.json.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.TimeUnit;

public final class Reminders {
    static final String CHANNEL_ID = "cobros_recordatorios";
    static final String WORK_DAILY = "cobros-recordatorio-diario";
    static final String WORK_PERIODIC = "cobros-recordatorio-periodico";
    static final ZoneId ZONE = ZoneId.of("America/La_Paz");

    static final class Alert {
        final String key;
        final String title;
        final String message;

        Alert(String key, String title, String message) {
            this.key = key;
            this.title = title;
            this.message = message;
        }
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("reminders", Context.MODE_PRIVATE);
    }

    static boolean isEnabled(Context c) {
        return prefs(c).getBoolean("enabled", true);
    }

    static int getHour(Context c) {
        int h = prefs(c).getInt("hour", 8);
        return h >= 0 && h <= 23 ? h : 8;
    }

    static void setConfig(Context c, boolean enabled, int hour) {
        int safeHour = Math.max(0, Math.min(23, hour));
        prefs(c).edit().putBoolean("enabled", enabled).putInt("hour", safeHour).apply();
        if (enabled) schedule(c);
        else {
            WorkManager wm = WorkManager.getInstance(c);
            wm.cancelUniqueWork(WORK_DAILY);
            wm.cancelUniqueWork(WORK_PERIODIC);
        }
    }

    static boolean hasPermission(Context c) {
        if (Build.VERSION.SDK_INT < 33) return true;
        return c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    static void ensureChannel(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID,
            "Recordatorios de cobro",
            NotificationManager.IMPORTANCE_HIGH
        );
        ch.setDescription("Avisos el día del vencimiento y un día antes para préstamos y alquileres.");
        ch.enableVibration(true);
        nm.createNotificationChannel(ch);
    }

    static String formatBs(long cents) {
        return String.format(Locale.US, "Bs %.2f", cents / 100.0);
    }

    static List<Alert> collectAlerts(JSONObject ledger, LocalDate today) {
        List<Alert> alerts = new ArrayList<>();
        if (ledger == null) return alerts;

        JSONObject profile = ledger.optJSONObject("profile");
        if (profile != null && profile.has("remindersEnabled") && !profile.optBoolean("remindersEnabled", true)) {
            return alerts;
        }

        String todayStr = today.toString();
        String tomorrowStr = today.plusDays(1).toString();

        Map<String, String> clientNames = new HashMap<>();
        JSONArray clients = ledger.optJSONArray("clients");
        if (clients != null) {
            for (int i = 0; i < clients.length(); i++) {
                JSONObject client = clients.optJSONObject(i);
                if (client != null) clientNames.put(client.optString("id"), client.optString("name", "Cliente"));
            }
        }

        JSONArray loans = ledger.optJSONArray("loans");
        if (loans != null) {
            for (int i = 0; i < loans.length(); i++) {
                JSONObject loan = loans.optJSONObject(i);
                if (loan == null) continue;
                String loanId = loan.optString("id", String.valueOf(i));
                String person = clientNames.getOrDefault(loan.optString("client"), "Cliente");
                String concept = loan.optString("concept", "");
                JSONArray rows = loan.optJSONArray("rows");
                if (rows == null) continue;
                for (int idx = 0; idx < rows.length(); idx++) {
                    JSONObject row = rows.optJSONObject(idx);
                    if (row == null) continue;
                    long amount = row.optLong("capital", 0) + row.optLong("interest", 0);
                    String date = row.optString("date", "");
                    if (amount <= 0 || (!todayStr.equals(date) && !tomorrowStr.equals(date))) continue;
                    boolean isToday = todayStr.equals(date);
                    String detail = "Cuota " + (idx + 1) + " de " + rows.length() + (concept.isEmpty() ? "" : " · " + concept);
                    String title = isToday ? "Cobro para hoy · Préstamo" : "Recordatorio para mañana · Préstamo";
                    String msg = isToday
                        ? person + " debe pagar " + formatBs(amount) + " hoy (" + detail + ")."
                        : "Mañana toca cobrar " + formatBs(amount) + " a " + person + " (" + detail + ").";
                    String key = "loan|" + loanId + "|" + idx + "|" + date + "|" + amount + "|" + (isToday ? "today" : "tomorrow");
                    alerts.add(new Alert(key, title, msg));
                }
            }
        }

        JSONArray rentals = ledger.optJSONArray("rentals");
        if (rentals != null) {
            for (int i = 0; i < rentals.length(); i++) {
                JSONObject r = rentals.optJSONObject(i);
                if (r == null || (r.has("active") && !r.optBoolean("active", true))) continue;
                long amount = r.optLong("pendingAmount", 0);
                String dueDate = r.optString("nextDueDate", "");
                if (amount <= 0 || (!todayStr.equals(dueDate) && !tomorrowStr.equals(dueDate))) continue;
                boolean isToday = todayStr.equals(dueDate);
                JSONObject tenant = r.optJSONObject("tenant");
                String person = tenant != null ? tenant.optString("name", "Inquilino") : "Inquilino";
                String unit = tenant != null ? tenant.optString("unit", "") : "";
                String unitLabel = unit.isEmpty() ? "Alquiler mensual" : unit;
                String title = isToday ? "Cobro para hoy · Alquiler" : "Recordatorio para mañana · Alquiler";
                String msg = isToday
                    ? person + " debe pagar " + formatBs(amount) + " hoy por alquiler (" + unitLabel + ")."
                    : "Mañana toca cobrar " + formatBs(amount) + " de alquiler a " + person + " (" + unitLabel + ").";
                String key = "rental|" + r.optString("id", String.valueOf(i)) + "|" + dueDate + "|" + amount + "|" + (isToday ? "today" : "tomorrow");
                alerts.add(new Alert(key, title, msg));
            }
        }

        return alerts;
    }

    static void schedule(Context c) {
        if (!isEnabled(c)) return;
        int hour = getHour(c);
        ZonedDateTime now = ZonedDateTime.now(ZONE);
        ZonedDateTime target = now.toLocalDate().atTime(hour, 0).atZone(ZONE);
        if (!target.isAfter(now)) target = target.plusDays(1);
        long delayMs = Math.max(0, target.toInstant().toEpochMilli() - System.currentTimeMillis());

        WorkManager wm = WorkManager.getInstance(c);
        OneTimeWorkRequest daily = new OneTimeWorkRequest.Builder(Job.class)
            .setInitialDelay(delayMs, TimeUnit.MILLISECONDS)
            .build();
        wm.enqueueUniqueWork(WORK_DAILY, ExistingWorkPolicy.REPLACE, daily);

        PeriodicWorkRequest periodic = new PeriodicWorkRequest.Builder(Job.class, 12, TimeUnit.HOURS)
            .build();
        wm.enqueueUniquePeriodicWork(WORK_PERIODIC, ExistingPeriodicWorkPolicy.KEEP, periodic);
    }

    static void checkNow(Context c) {
        if (!isEnabled(c) || !hasPermission(c)) return;
        try {
            String raw = Main.readLedger(c);
            JSONObject ledger = new JSONObject(raw);
            LocalDate today = LocalDate.now(ZONE);
            List<Alert> alerts = collectAlerts(ledger, today);
            if (alerts.isEmpty()) return;

            String stampKey = "sent_" + today;
            Set<String> sent = new HashSet<>(prefs(c).getStringSet(stampKey, Collections.emptySet()));
            List<Alert> fresh = new ArrayList<>();
            for (Alert a : alerts) {
                if (!sent.contains(a.key)) fresh.add(a);
            }
            if (fresh.isEmpty()) return;

            ensureChannel(c);
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm == null) return;

            for (Alert a : fresh) {
                notifyOne(c, nm, a.key.hashCode(), a.title, a.message);
                sent.add(a.key);
            }

            SharedPreferences.Editor ed = prefs(c).edit();
            for (String k : prefs(c).getAll().keySet()) {
                if (k.startsWith("sent_") && !k.equals(stampKey)) ed.remove(k);
            }
            ed.putStringSet(stampKey, sent).apply();
        } catch (Exception ignored) {
        }
    }

    static boolean sendTest(Context c) {
        if (!hasPermission(c)) return false;
        ensureChannel(c);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return false;
        try {
            JSONObject ledger = new JSONObject(Main.readLedger(c));
            List<Alert> alerts = collectAlerts(ledger, LocalDate.now(ZONE));
            if (!alerts.isEmpty()) {
                for (Alert a : alerts) notifyOne(c, nm, a.key.hashCode(), a.title, a.message);
                return true;
            }
        } catch (Exception ignored) {
        }
        notifyOne(c, nm, 9001, "Recordatorio de prueba · Mis préstamos",
            "Aquí se notificarán los cobros de préstamos y alquileres el mismo día y un día antes, indicando quién debe pagar y cuánto.");
        return true;
    }

    private static void notifyOne(Context c, NotificationManager nm, int notifId, String title, String message) {
        Intent open = new Intent(c, Main.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, notifId, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new Notification.Builder(c, CHANNEL_ID)
            .setSmallIcon(R.drawable.arena_dolar)
            .setContentTitle(title)
            .setContentText(message)
            .setStyle(new Notification.BigTextStyle().bigText(message))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .build();
        nm.notify(notifId, notification);
    }

    public static final class Job extends Worker {
        public Job(Context c, WorkerParameters p) { super(c, p); }

        @Override
        public Result doWork() {
            Context c = getApplicationContext();
            checkNow(c);
            schedule(c);
            return Result.success();
        }
    }
}
