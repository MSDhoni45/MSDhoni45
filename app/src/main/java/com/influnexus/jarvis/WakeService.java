package com.influnexus.jarvis;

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
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.ToneGenerator;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Log;
import java.util.ArrayDeque;

/** Listens for "Hey Jarvis", also while other apps are open. The sound stays in memory for two seconds and goes nowhere. */
public class WakeService extends Service {
    private static final String LISTENING = "listening", CALLED = "called";
    private static final float SURE = .3f, SURE_ALONE = .9f;
    private static final int KEPT = 27, OPEN_FOR = 32, REST = 25, SILENT_FOR = 125;

    static volatile WakeService running;
    /** Something else in Jarvis needs the microphone. */
    static volatile boolean paused;
    static volatile float lastScore, lastAlone, lastLoud;
    static volatile int timesCalled;
    static volatile String trouble = "";
    /** Android gives only silence, as after a call or while another app holds the microphone. */
    static volatile boolean isSilent;

    /** Sound for a trial in place of the microphone. */
    static volatile short[] trial;
    private static int trialAt;

    private volatile boolean isOver;
    private Thread ear;
    private PowerManager.WakeLock lock;

    static boolean isWanted(Context context) { return prefs(context).getBoolean("wake", true); }
    static android.content.SharedPreferences prefs(Context context) { return context.getSharedPreferences("jarvis", MODE_PRIVATE); }

    static void begin(Context context) {
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return;
        try {
            context.startForegroundService(new Intent(context, WakeService.class));
        } catch (RuntimeException error) {
            trouble = "start: " + error;
            Log.w("Jarvis", "The listening could not start", error);   // Android allows it only while the app is seen
        }
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    /** Android began it again by itself after it had ended Jarvis. It may then get no sound until Jarvis is opened once. */
    private volatile boolean isRevived;

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        if (!isWanted(this)) { stopSelf(); return START_NOT_STICKY; }
        isRevived = intent == null;
        if (intent != null && "stop".equals(intent.getAction())) {
            prefs(this).edit().putBoolean("wake", false).apply();
            MainActivity.tell("wakeOff", "");
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            Notification note = note();
            if (Build.VERSION.SDK_INT >= 29) startForeground(1, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            else startForeground(1, note);
        } catch (RuntimeException error) {
            trouble = "foreground: " + error;
            Log.w("Jarvis", "No listening in the foreground", error);
            if (!MainActivity.isSeen) StartReceiver.ask(this);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ear == null) {
            running = this;
            lock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "jarvis:ear");
            lock.acquire();
            ear = new Thread(this::keepListening, "ear");
            ear.start();
        }
        return START_STICKY;
    }

    @Override public void onDestroy() {
        isOver = true;
        running = null;
        if (lock != null && lock.isHeld()) lock.release();
        super.onDestroy();
    }

    private Notification note() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(LISTENING, "Listening for its name", NotificationManager.IMPORTANCE_LOW));
        manager.createNotificationChannel(new NotificationChannel(CALLED, "When you call Jarvis", NotificationManager.IMPORTANCE_HIGH));
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, WakeService.class).setAction("stop"), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, LISTENING).setSmallIcon(R.drawable.ic_ear).setContentTitle("Say \"Jarvis\"")
            .setContentText("The sound stays on this phone until it hears its name.").setContentIntent(open).setOngoing(true)
            .addAction(new Notification.Action.Builder(null, "Stop listening", stop).build()).build();
    }

    private void keepListening() {
        // Whatever ends the listening, it begins again after a moment.
        for (int faults = 0; !isOver; faults = Math.min(faults + 1, 100)) {
            listen();
            if (isOver) return;
            try { Thread.sleep(Math.min(30, 2 + 3 * faults) * 1000L); } catch (InterruptedException error) { return; }
        }
    }

    @SuppressWarnings("MissingPermission")
    private void listen() {
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);
        AudioRecord record = null;
        try (NameSpotter spotter = new NameSpotter(this)) {
            ArrayDeque<short[]> kept = new ArrayDeque<>();
            float room = 200;
            int open = 0, rest = 0, silent = 0;
            while (!isOver) {
                if (paused) {
                    record = release(record);
                    kept.clear();
                    open = 0;
                    Thread.sleep(40);
                    continue;
                }
                if (record == null && trial == null) {
                    record = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, 16000, AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT, 32000);
                    if (record.getState() != AudioRecord.STATE_INITIALIZED) { record = release(record); trouble = "microphone busy"; Thread.sleep(2000); continue; }
                    record.startRecording();
                    if (record.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) { record = release(record); trouble = "microphone busy"; Thread.sleep(2000); continue; }
                    spotter.reset();
                }
                short[] piece = new short[NameSpotter.PIECE];
                int filled = trial == null ? 0 : tried(piece);
                while (filled < piece.length && !paused && !isOver) {
                    int n = record.read(piece, filled, piece.length - filled);
                    if (n <= 0) break;
                    filled += n;
                }
                if (filled < piece.length) { if (!paused && !isOver) { record = release(record); Thread.sleep(500); } continue; }
                if (rest > 0) rest--;
                // In a quiet room only the loudness is looked at, which saves most of the battery.
                double sum = 0;
                for (short value : piece) sum += (double) value * value;
                float loud = (float) Math.sqrt(sum / piece.length);
                silent = sum == 0 ? silent + 1 : 0;
                if (sum > 0) { isSilent = false; if (trouble.startsWith("microphone")) trouble = ""; }
                if (silent >= SILENT_FOR) {
                    // A real room is never wholly silent. A microphone that is opened again mostly hears again.
                    silent = 0;
                    isSilent = true;
                    trouble = "microphone silent";
                    if (isRevived) { isRevived = false; StartReceiver.ask(this); }
                    record = release(record);
                    kept.clear();
                    Thread.sleep(1000);
                    continue;
                }
                room = Math.min(room * 1.01f + .1f, Math.max(loud, 4));
                // Somebody at the other end of the room is hardly louder than the room, and the models hear that well.
                boolean isLoud = loud > Math.max(room * 1.35f, 12);
                lastLoud = loud;
                kept.add(piece);
                if (kept.size() > KEPT) kept.poll();
                float sure = 0, alone = 0;
                if (open > 0) { sure = spotter.push(piece); alone = spotter.shorter; }
                else if (isLoud) {
                    spotter.reset();
                    for (short[] old : kept) { sure = Math.max(sure, spotter.push(old)); alone = Math.max(alone, spotter.shorter); }
                }
                open = isLoud ? OPEN_FOR : Math.max(0, open - 1);
                if (sure > .05f) lastScore = sure;
                if (alone > .3f) lastAlone = alone;
                // Jarvis says its own name now and then. While it speaks, only "Hey Jarvis" counts.
                if (rest == 0 && (sure >= SURE || alone >= SURE_ALONE && !MainActivity.isSpeaking())) {
                    rest = REST;
                    timesCalled++;
                    paused = true;
                    new Handler(Looper.getMainLooper()).post(this::called);
                }
            }
        } catch (Throwable error) {   // a library that doesn't fit this phone is an Error
            trouble = "ear: " + error;
            Log.e("Jarvis", "The ear has failed", error);
        } finally {
            release(record);
        }
    }

    private static int tried(short[] piece) throws InterruptedException {
        Thread.sleep(80);
        short[] all = trial;
        java.util.Random room = new java.util.Random();
        for (int n = 0; n < piece.length; n++, trialAt++) piece[n] = (short) ((trialAt < all.length ? all[trialAt] : 0) + room.nextGaussian() * 6);
        return piece.length;
    }
    static void tryWith(short[] sound) { trialAt = 0; trial = sound; }

    @SuppressWarnings("deprecation")
    private void wakeScreen() {
        PowerManager power = getSystemService(PowerManager.class);
        if (power.isInteractive()) return;
        try {
            power.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP, "jarvis:screen").acquire(8000);
        } catch (RuntimeException ignored) { }
    }

    private static AudioRecord release(AudioRecord record) {
        if (record != null) record.release();
        return null;
    }

    private void called() {
        // If the app doesn't get in front, the listening goes on after a moment.
        new Handler(Looper.getMainLooper()).postDelayed(() -> { if (!MainActivity.isSeen) paused = false; }, 6000);
        try {
            ToneGenerator tone = new ToneGenerator(AudioManager.STREAM_MUSIC, 70);
            tone.startTone(ToneGenerator.TONE_PROP_ACK, 180);
            new Handler(Looper.getMainLooper()).postDelayed(tone::release, 400);
        } catch (RuntimeException ignored) { }
        MainActivity.isCalled = true;
        if (!MainActivity.isSeen) {
            // On a locked phone the screen goes on, so that a finger or a face is enough. An old call isn't answered later.
            wakeScreen();
            new Handler(Looper.getMainLooper()).postDelayed(() -> { if (!MainActivity.isSeen) MainActivity.isCalled = false; }, 20000);
        }
        if (MainActivity.isSeen) { MainActivity.answerCall(); return; }
        Intent front = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        if (Settings.canDrawOverlays(this)) { startActivity(front); return; }
        PendingIntent open = PendingIntent.getActivity(this, 2, front, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        getSystemService(NotificationManager.class).notify(2, new Notification.Builder(this, CALLED).setSmallIcon(R.drawable.ic_ear)
            .setContentTitle("Yes, sir?").setContentText("Touch here and speak. To let me open by myself: Settings, This phone.")
            .setContentIntent(open).setAutoCancel(true).setTimeoutAfter(15000).build());
    }
}
