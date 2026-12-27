package com.influnexus.jarvis;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.Intent;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Reads the notifications that are on the phone now, only when the owner asks, and answers one of them. Nothing is kept. */
public class NoteService extends NotificationListenerService {
    static volatile NoteService running;
    private static final Pattern SECRET = Pattern.compile("(?i)\\b(otp|one.time|code|password|pin|cvv|verification)\\b|ओटीपी|पासवर्ड");

    @Override public void onListenerConnected() { running = this; MainActivity.tell("permissions", ""); }
    @Override public void onListenerDisconnected() { running = null; }

    String all() {
        JSONArray found = new JSONArray();
        StatusBarNotification[] notes = getActiveNotifications();
        if (notes == null) return "[]";
        for (StatusBarNotification note : notes) {
            Notification what = note.getNotification();
            if (note.getPackageName().equals(getPackageName()) || note.isOngoing() || (what.flags & Notification.FLAG_GROUP_SUMMARY) != 0) continue;
            Bundle extras = what.extras;
            CharSequence title = extras.getCharSequence(Notification.EXTRA_TITLE), text = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
            CharSequence[] lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
            if (lines != null && lines.length > 0) text = String.join("\n", lines);
            if (text == null) text = extras.getCharSequence(Notification.EXTRA_TEXT);
            if (title == null && text == null) continue;
            String words = text == null ? "" : text.toString();
            // One-time codes and passwords go nowhere.
            if (SECRET.matcher(title + " " + words).find()) words = words.replaceAll("\\p{Nd}[\\p{Nd} -]{2,}\\p{Nd}", "[hidden]");
            String app = note.getPackageName();
            try { app = getPackageManager().getApplicationLabel(getPackageManager().getApplicationInfo(app, 0)).toString(); } catch (Exception ignored) { }
            try {
                found.put(new JSONObject().put("id", note.getKey()).put("app", app).put("title", title == null ? "" : title.toString())
                    .put("text", words.length() > 600 ? words.substring(0, 600) : words).put("at", note.getPostTime()).put("canReply", answer(what) != null));
            } catch (JSONException ignored) { }
            if (found.length() >= 30) break;
        }
        return found.toString();
    }

    private static Notification.Action answer(Notification what) {
        if (what.actions != null) for (Notification.Action action : what.actions) {
            if (action.getRemoteInputs() != null) for (RemoteInput input : action.getRemoteInputs()) if (input.getAllowFreeFormInput()) return action;
        }
        return null;
    }

    boolean reply(String id, String text) {
        StatusBarNotification[] notes = getActiveNotifications(new String[]{id});
        if (notes == null || notes.length == 0) return false;
        Notification.Action action = answer(notes[0].getNotification());
        if (action == null) return false;
        Bundle words = new Bundle();
        for (RemoteInput input : action.getRemoteInputs()) words.putCharSequence(input.getResultKey(), text);
        Intent carrier = new Intent().addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
        RemoteInput.addResultsToIntent(action.getRemoteInputs(), carrier, words);
        try {
            action.actionIntent.send(this, 0, carrier);
            return true;
        } catch (PendingIntent.CanceledException error) {
            return false;
        }
    }
}
