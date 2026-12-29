package com.influnexus.jarvis;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** After the phone was switched off, Android lets no app use the microphone until it is opened once. This makes it one touch. */
public class StartReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        ask(context);
    }

    static void ask(Context context) {
        if (!WakeService.isWanted(context)) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("start", "After switching the phone on", NotificationManager.IMPORTANCE_HIGH));
        PendingIntent open = PendingIntent.getActivity(context, 3, new Intent(context, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        manager.notify(3, new Notification.Builder(context, "start").setSmallIcon(R.drawable.ic_ear).setContentTitle("Touch to wake Jarvis")
            .setContentText("Then it listens for its name again, also while other apps are open.").setContentIntent(open).setAutoCancel(true).build());
    }
}
