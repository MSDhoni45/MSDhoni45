package com.influnexus.jarvis;

import static org.junit.Assert.*;

import android.Manifest;
import android.content.ContentProviderOperation;
import android.content.Context;
import android.content.Intent;
import android.provider.ContactsContract;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class PhoneTest {
    private final Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();

    private void shell(String line) throws Exception {
        try (InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(
                InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(line))) { while (in.read() >= 0) { } }
    }

    private float hear(String file) throws Exception {
        byte[] bytes;
        try (InputStream in = InstrumentationRegistry.getInstrumentation().getContext().getAssets().open(file)) {
            bytes = new byte[in.available()];
            int at = 0;
            while (at < bytes.length) at += in.read(bytes, at, bytes.length - at);
        }
        short[] all = new short[32000 + bytes.length / 2 + 16000];
        for (int n = 44; n + 1 < bytes.length; n += 2) all[32000 + (n - 44) / 2] = (short) ((bytes[n] & 255) | bytes[n + 1] << 8);
        float best = 0;
        long began = System.nanoTime();
        int pieces = 0;
        try (NameSpotter spotter = new NameSpotter(app)) {
            for (int at = 0; at + NameSpotter.PIECE <= all.length; at += NameSpotter.PIECE, pieces++) {
                best = Math.max(best, spotter.push(java.util.Arrays.copyOfRange(all, at, at + NameSpotter.PIECE)));
            }
        }
        android.util.Log.i("JarvisTest", file + " " + best + " ms per piece " + (System.nanoTime() - began) / 1e6 / pieces);
        return best;
    }

    @Test public void itKnowsItsName() throws Exception {
        assertTrue(hear("hey.wav") > .9f);
        assertTrue(hear("hey2.wav") > .9f);
    }

    private String page(String script) throws Exception {
        CompletableFuture<String> answer = new CompletableFuture<>();
        java.lang.reflect.Field field = MainActivity.class.getDeclaredField("now");
        field.setAccessible(true);
        MainActivity window = (MainActivity) field.get(null);
        window.runOnUiThread(() -> window.page.evaluateJavascript(script, answer::complete));
        return answer.get(20, TimeUnit.SECONDS);
    }

    private String tool(String name, String input) throws Exception {
        page("window.res=null;import('/web/js/tools.js').then(t=>t.run({name:'" + name + "',input:" + input
            + "},{addCard(c){window.card=c.title},isStopped:()=>false,contacts:{count:1,find:()=>[]}})).then(r=>{window.res=r.text},e=>{window.res='ERR '+e});0");
        for (int n = 0; n < 60; n++) { String got = page("window.res"); if (!got.equals("null")) { android.util.Log.i("JarvisTest", name + " -> " + got); return got; } Thread.sleep(300); }
        return "nothing";
    }

    @Test public void theAppWorks() throws Exception {
        String me = app.getPackageName();
        for (String one : new String[]{Manifest.permission.RECORD_AUDIO, Manifest.permission.READ_CONTACTS, Manifest.permission.CALL_PHONE, Manifest.permission.POST_NOTIFICATIONS}) shell("pm grant " + me + " " + one);
        shell("appops set " + me + " SYSTEM_ALERT_WINDOW allow");
        shell("content insert --uri content://com.android.contacts/raw_contacts --bind account_type:n: --bind account_name:n:");
        shell("content insert --uri content://com.android.contacts/data --bind raw_contact_id:i:1 --bind mimetype:s:vnd.android.cursor.item/name --bind data1:s:Vivek");
        shell("content insert --uri content://com.android.contacts/data --bind raw_contact_id:i:1 --bind mimetype:s:vnd.android.cursor.item/phone_v2 --bind data1:s:9876543210");
        app.startActivity(new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Thread.sleep(9000);
        shell("screencap -p /sdcard/one.png");
        String state = page("JSON.stringify([document.body.dataset.state,document.querySelector('#panel-title').textContent,!!window.SpeechRecognition,speechSynthesis.getVoices().length,JarvisPhone.permissions(),JarvisPhone.contacts(),JarvisPhone.isListening(),navigator.userAgent])");
        android.util.Log.i("JarvisTest", "state " + state);
        assertTrue(state, state.contains("no_key"));
        assertTrue(state, state.contains("Vivek"));
        assertNotNull("listening", WakeService.running);
        assertTrue(page("JarvisPhone.isKnown('+919876543210')").equals("true"));
        assertTrue(page("JarvisPhone.isKnown('+919000000000')").equals("false"));
        assertTrue(tool("open_app", "{name:'Settings'}").contains("is open now"));
        Thread.sleep(2500);
        assertFalse("in the background", MainActivity.isSeen);
        shell("screencap -p /sdcard/two.png");
        // As if the name had been heard while Settings is open
        java.lang.reflect.Method called = WakeService.class.getDeclaredMethod("called");
        called.setAccessible(true);
        page("window.names=0;const o=window.fromPhone;window.fromPhone=(a,b)=>{if(a==='name')window.names++;o(a,b)};0");
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> { try { called.invoke(WakeService.running); } catch (Exception e) { throw new RuntimeException(e); } });
        Thread.sleep(3500);
        shell("screencap -p /sdcard/three.png");
        assertTrue("comes to the front", MainActivity.isSeen);
        assertEquals("1", page("window.names"));
        String alarm = tool("set_clock", "{kind:'alarm',time:'06:30',label:'gym'}");
        assertTrue(alarm, alarm.contains("clock") || alarm.contains("take it"));
        tool("phone_switch", "{what:'volume',percent:40}");
        app.startActivity(new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Thread.sleep(1500);
        String call = tool("call", "{number:'+919876543210',name:'Vivek'}");
        assertTrue(call, call.contains("is calling"));
        Thread.sleep(2500);
        shell("screencap -p /sdcard/four.png");
        shell("input keyevent KEYCODE_ENDCALL");
    }
}
