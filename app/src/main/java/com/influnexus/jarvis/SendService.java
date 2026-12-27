package com.influnexus.jarvis;

import android.accessibilityservice.AccessibilityService;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.List;

/** Presses send in WhatsApp, once for each message the owner has asked for, and only below exactly these words. */
public class SendService extends AccessibilityService {
    static volatile SendService running;
    private static volatile String words;
    private static volatile long until;

    static void expect(String text) { words = text; until = SystemClock.elapsedRealtime() + 15000; }
    static void forget() { words = null; }

    @Override protected void onServiceConnected() { running = this; MainActivity.tell("permissions", ""); }
    @Override public void onDestroy() { running = null; super.onDestroy(); }
    @Override public void onInterrupt() { }

    @Override public void onAccessibilityEvent(AccessibilityEvent event) {
        String text = words;
        if (text == null) return;
        if (SystemClock.elapsedRealtime() > until) { words = null; return; }
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null || root.getPackageName() == null) return;
        String app = root.getPackageName().toString();
        if (!app.equals("com.whatsapp") && !app.equals("com.whatsapp.w4b")) return;
        AccessibilityNodeInfo entry = first(root, app + ":id/entry"), send = first(root, app + ":id/send");
        if (entry == null || send == null || entry.getText() == null || !plain(entry.getText().toString()).equals(plain(text))) return;
        words = null;
        boolean isSent = send.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        MainActivity.tell("sent", isSent ? "yes" : "no");
    }

    private static String plain(String text) { return text.replaceAll("\\s+", " ").trim(); }

    private static AccessibilityNodeInfo first(AccessibilityNodeInfo root, String id) {
        List<AccessibilityNodeInfo> found = root.findAccessibilityNodeInfosByViewId(id);
        return found == null || found.isEmpty() ? null : found.get(0);
    }
}
