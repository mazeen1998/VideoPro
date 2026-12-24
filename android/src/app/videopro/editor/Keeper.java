package app.videopro.editor;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

/** Keeps an export going while another app is in front, and shows how far it is. */
public final class Keeper extends Service {
    private static final int BUSY = 1, DONE = 2;
    private static boolean wanted; private static Keeper running;

    /* a service that was started must show itself before it may stop, so stopping waits for that */
    static void start(Context c) { if (wanted) return; wanted = true; try { c.startForegroundService(new Intent(c, Keeper.class)); } catch (RuntimeException e) { wanted = false; Log.w("VideoPro", e); } }
    static void stop() { wanted = false; if (running != null) running.leave(); }
    static void progress(double k) { if (running != null) running.getSystemService(NotificationManager.class).notify(BUSY, note(running, k)); }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        try { startForeground(BUSY, note(this, -1), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC); running = this; } catch (RuntimeException e) { Log.w("VideoPro", e); stopSelf(); return START_NOT_STICKY; }
        if (!wanted) leave(); return START_NOT_STICKY;
    }
    private void leave() { running = null; stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }
    @Override public void onDestroy() { if (running == this) { running = null; wanted = false; } super.onDestroy(); }
    @Override public IBinder onBind(Intent i) { return null; }

    private static Notification.Builder card(Context c, String channel, String name, int weight) {
        c.getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(channel, name, weight));
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(c, channel).setSmallIcon(R.drawable.note).setColor(0xffffb454).setContentIntent(open);
    }
    private static Notification note(Context c, double k) {
        Notification.Builder b = card(c, "busy", "Work in progress", NotificationManager.IMPORTANCE_LOW).setContentTitle("VideoPro is working").setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_PROGRESS); int n = (int) Math.round(k * 100);
        return (k < 0 ? b.setContentText("You can use other apps meanwhile").setProgress(0, 0, true) : b.setContentText(n + "%").setProgress(100, n, false)).build();
    }
    /** for somebody who is looking at something else when the export is finished */
    static void done(Context c, String where) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        c.getSystemService(NotificationManager.class).notify(DONE, card(c, "done", "Finished exports", NotificationManager.IMPORTANCE_DEFAULT).setContentTitle("Your export is ready").setContentText("Saved in " + where).setAutoCancel(true).build());
    }
}
