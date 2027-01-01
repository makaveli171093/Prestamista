package bo.prestamos.local;

import android.content.*;

public final class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null) return;
        Reminders.schedule(context);
        Cloud.schedule(context);
    }
}
