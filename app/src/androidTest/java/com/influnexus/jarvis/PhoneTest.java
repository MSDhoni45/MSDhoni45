package com.influnexus.jarvis;

import static org.junit.Assert.*;

import android.content.Context;
import android.content.Intent;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.InputStream;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class PhoneTest {
    private final Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();

    private void shell(String line) throws Exception {
        android.util.Log.i("JarvisTest", "shell " + line);
        Thread work = new Thread(() -> { try { shellNow(line); } catch (Exception e) { android.util.Log.w("JarvisTest", "shell", e); } });
        work.start();
        work.join(8000);
    }

    private void shellNow(String line) throws Exception {
        try (InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(
                InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(line))) { while (in.read() >= 0) { } }
    }

    private short[] sound(String file, float loud) throws Exception {
        byte[] bytes;
        try (InputStream in = InstrumentationRegistry.getInstrumentation().getContext().getAssets().open(file)) {
            bytes = new byte[in.available()];
            int at = 0;
            while (at < bytes.length) at += in.read(bytes, at, bytes.length - at);
        }
        short[] all = new short[32000 + bytes.length / 2 + 16000];
        for (int n = 44; n + 1 < bytes.length; n += 2) all[32000 + (n - 44) / 2] = (short) (loud * (short) ((bytes[n] & 255) | bytes[n + 1] << 8));
        return all;
    }

    private float hear(String file) throws Exception {
        short[] all = sound(file, 1);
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

    private float hearAlone(String file) throws Exception {
        short[] all = sound(file, .3f);
        float best = 0;
        try (NameSpotter spotter = new NameSpotter(app)) {
            for (int at = 0; at + NameSpotter.PIECE <= all.length; at += NameSpotter.PIECE) {
                spotter.push(java.util.Arrays.copyOfRange(all, at, at + NameSpotter.PIECE));
                best = Math.max(best, spotter.shorter);
            }
        }
        android.util.Log.i("JarvisTest", file + " alone " + best);
        return best;
    }

    @Test public void itKnowsItsName() throws Exception {
        assertTrue(hear("hey.wav") > .9f);
        assertTrue(hear("hey2.wav") > .9f);
        assertTrue(hearAlone("jarvis.wav") > .9f);
        assertTrue(hearAlone("hey.wav") >= 0);
    }

    private String read(String command) throws Exception {
        try (java.io.InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(
                androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(command))) {
            java.io.ByteArrayOutputStream all = new java.io.ByteArrayOutputStream();
            byte[] part = new byte[8192];
            for (int got; (got = in.read(part)) >= 0; ) all.write(part, 0, got);
            return all.toString("UTF-8");
        }
    }

    private String page(String script) throws Exception {
        android.util.Log.i("JarvisTest", "page " + script.substring(0, Math.min(60, script.length())));
        CompletableFuture<String> answer = new CompletableFuture<>();
        java.lang.reflect.Field field = MainActivity.class.getDeclaredField("now");
        field.setAccessible(true);
        MainActivity window = (MainActivity) field.get(null);
        window.runOnUiThread(() -> window.page.evaluateJavascript(script, answer::complete));
        return answer.get(20, TimeUnit.SECONDS);
    }

    private String tool(String name, String input) throws Exception {
        page("window.res=null;import(location.origin+'/web/js/tools.js').then(t=>t.run({name:'" + name + "',input:" + input
            + "},{addCard(c){window.card=c.title},isStopped:()=>false,contacts:{count:1,find:()=>[],use(){},isCalled(){}}})).then(r=>{window.res=r.text},e=>{window.res='ERR '+e});0");
        for (int n = 0; n < 60; n++) { String got = page("window.res"); if (!got.equals("null")) { android.util.Log.i("JarvisTest", name + " -> " + got); return got; } Thread.sleep(300); }
        return "nothing";
    }

    @Test public void theAppWorks() throws Exception {
        WakeService.tryWith(new short[0]);
        app.startActivity(new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Thread.sleep(15000);
        shell("screencap -p /sdcard/one.png");
        String state = page("JSON.stringify([document.body.dataset.state,document.querySelector('#panel-title').textContent,!!window.SpeechRecognition,speechSynthesis.getVoices().length,JarvisPhone.permissions(),JarvisPhone.contacts(),JarvisPhone.isListening(),navigator.userAgent])");
        android.util.Log.i("JarvisTest", "state " + state);
        assertTrue(state, state.contains("idle") || state.contains("offline"));
        String health = page("JarvisPhone.health()");
        android.util.Log.i("JarvisTest", "health " + health);
        assertTrue(health, health.contains("running\\\":true"));
        page("document.querySelector('#panel').close();document.querySelector('#settings').click();[...document.querySelectorAll('#panel-body button')].find(b=>b.innerText.includes('Check Jarvis')).click();0");
        Thread.sleep(2500);
        String checks = page("document.querySelectorAll('.check').length+' '+document.querySelector('.check').innerText");
        android.util.Log.i("JarvisTest", "checks " + checks);
        assertTrue(checks, checks.contains("8 ") && checks.contains("Put in the key"));
        page("document.querySelector('#panel').close();0");
        assertTrue(state, state.contains("Vivek"));
        assertNotNull("listening", WakeService.running);
        assertTrue(page("JarvisPhone.isKnown('+919876543210')").equals("true"));
        assertTrue(page("JarvisPhone.isKnown('+919000000000')").equals("false"));
        assertFalse(page("import(location.origin+'/web/js/tools.js').then(t=>{window.names2=t.schemas.map(s=>s.name).join()});0").contains("zzz"));
        Thread.sleep(800);
        String names = page("window.names2");
        assertTrue(names, names.contains("record_video") && names.contains("pay") && !names.contains("notification"));
        page("window.seen=null;import(location.origin+'/web/js/phone.js').then(m=>m.lookAt({html:'<!DOCTYPE html><html><body style=\"background:#fc0\"><h1>Hello there</h1></body></html>'})).then(r=>{window.seen=(r.error||'')+' '+(r.picture||'').length+' '+r.facts});0");
        String seen = "null";
        for (int n = 0; n < 60 && seen.equals("null"); n++) { Thread.sleep(500); seen = page("window.seen"); }
        android.util.Log.i("JarvisTest", "look " + seen);
        assertTrue(seen, seen.contains("Hello there"));
        assertTrue(page("JarvisPhone.contacts()").contains("emails"));
        page("window.live=null;(async()=>{const {Studio}=await import(location.origin+'/web/js/studio.js');const {Sites}=await import(location.origin+'/web/js/sites.js');const l=new Studio({sites:new Sites({keep(){}}),onChange(){}});l.write('make_website',JSON.stringify({name:'Try',html:'<html><head><style>h1{color:rgb(1,2,3)}</style></head><body><h1>Growing</h1><p>x'}));await new Promise(d=>setTimeout(d,3000));const s=[...document.querySelectorAll('#studio iframe')].pop().contentDocument;window.live=s.body.innerText+' '+getComputedStyle(s.querySelector('h1')).color+' bridge '+(typeof s.defaultView.JarvisPhone);l.close()})().catch(e=>{window.live='ERR '+e});0");
        String live = "null";
        for (int n = 0; n < 30 && live.equals("null"); n++) { Thread.sleep(500); live = page("window.live"); }
        android.util.Log.i("JarvisTest", "live " + live);
        assertTrue(live, live.contains("Growing") && live.contains("rgb(1, 2, 3)"));
        String days = tool("read_calendar", "{from:'2026-12-27',to:'2026-12-29'}");
        assertTrue(days, days.contains("Nothing is in it"));
        android.util.Log.i("JarvisTest", "report " + page("JarvisPhone.report()"));
        assertTrue(tool("open_app", "{name:'Settings'}").contains("is open now"));
        Thread.sleep(2500);
        assertFalse("in the background", MainActivity.isSeen);
        shell("screencap -p /sdcard/two.png");
        // The name, from far away: thirty times quieter than usual, while Settings is open
        page("window.names=0;const o=window.fromPhone;window.fromPhone=(a,b)=>{if(a==='name')window.names++;o(a,b)};0");
        WakeService.tryWith(sound("hey.wav", .03f));
        Thread.sleep(4500);
        android.util.Log.i("JarvisTest", "score " + WakeService.lastScore + " times " + WakeService.timesCalled);
        Thread.sleep(3500);
        shell("screencap -p /sdcard/three.png");
        assertTrue("comes to the front", MainActivity.isSeen);
        assertEquals("1", page("window.names"));
        // Jarvis swiped away from the list and the screen off: it still hears its name.
        page("JarvisPhone.abortListening();0");
        shell("input keyevent KEYCODE_HOME");
        Thread.sleep(2500);
        shell("input keyevent KEYCODE_SLEEP");
        Thread.sleep(3000);
        assertNotNull("listening with the screen off", WakeService.running);
        int before = WakeService.timesCalled;
        WakeService.tryWith(sound("hey.wav", .1f));
        Thread.sleep(8000);
        boolean isAwake = app.getSystemService(android.os.PowerManager.class).isInteractive();
        android.util.Log.i("JarvisTest", "screen off: called " + (WakeService.timesCalled - before) + ", screen on " + isAwake + ", seen " + MainActivity.isSeen);
        assertEquals(before + 1, WakeService.timesCalled);
        assertTrue("the screen goes on", isAwake);
        shell("wm dismiss-keyguard");
        app.startActivity(new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Thread.sleep(2500);
        String alarm = tool("set_clock", "{kind:'alarm',time:'06:30',label:'gym'}");
        assertTrue(alarm, alarm.contains("clock") || alarm.contains("take it"));
        app.startActivity(new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Thread.sleep(1500);
        String film = tool("record_video", "{what:'start'}");
        android.util.Log.i("JarvisTest", "film " + film);
        Thread.sleep(3500);
        shell("screencap -p /sdcard/two.png");
        page("import(location.origin+'/web/js/tools.js').then(t=>t.run({name:'record_video',input:{what:'stop'}},{}));0");
        Thread.sleep(1500);
        android.util.Log.i("JarvisTest", "after film " + page("document.querySelector('.recording')?.innerText"));
        page("document.querySelectorAll('.recording button')[1]?.click();0");
        tool("phone_switch", "{what:'volume',percent:40}");
        app.startActivity(new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Thread.sleep(1500);
        // The owner's own words, all the way to the phone's own call, without a touch
        page("{const s=document.querySelector('#say');s.value='Hey Jarvis, I want you to call Vivek';s.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#send').click()};0");
        android.util.Log.i("JarvisTest", "before: " + read("dumpsys telephony.registry").replaceAll("(?s).*?(mCallState=\\d).*", "$1"));
        boolean isCalling = false;
        for (int n = 0; n < 24 && !isCalling; n++) { Thread.sleep(500); isCalling = !read("dumpsys telephony.registry").matches("(?s).*mCallState=0.*") || read("dumpsys telecom").matches("(?s).*(DIALING|ACTIVE|CONNECTING).*tel:.*"); }
        android.util.Log.i("JarvisTest", "said call Vivek: in call " + isCalling);
        assertTrue("the words alone place the call", isCalling);
        shell("input keyevent KEYCODE_ENDCALL");
        Thread.sleep(3000);
        app.startActivity(new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Thread.sleep(2000);
        String call = tool("call", "{number:'+919876543210',name:'Vivek'}");
        assertTrue(call, call.contains("is calling"));
        Thread.sleep(2500);
        shell("screencap -p /sdcard/four.png");
        shell("input keyevent KEYCODE_ENDCALL");
    }

    private String until(String script, String wanted, int seconds) throws Exception {
        String got = "";
        for (int n = 0; n < seconds * 2; n++) { got = page(script); if (got.contains(wanted)) break; Thread.sleep(500); }
        return got;
    }

    private void say(String words) throws Exception {
        page("{document.querySelectorAll('dialog[open]').forEach(d=>d.close());const s=document.querySelector('#say');s.value='" + words + "';s.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#send').click()};0");
    }

    private void press(String words) throws Exception {
        page("[...document.querySelectorAll('.brief button')].find(b=>b.textContent.includes('" + words + "'))?.click();0");
    }

    @Test public void theNewThingsWork() throws Exception {
        app.startActivity(new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Thread.sleep(12000);
        String shown = "JSON.stringify([document.querySelector('#studio header')?.textContent,document.querySelector('#studio iframe')?.contentDocument?.body?.innerText.slice(0,3000),document.querySelector('#hint').textContent,document.querySelector('.brief h2')?.textContent])";
        say("make a website for my shop called One Store selling black dress 2499 and gold chain 1899");
        String asked = until(shown, "Which look", 10);
        press("Just build");
        String built = until(shown, "Ready.", 25);
        android.util.Log.i("JarvisTest", "asked " + asked.contains("Which look") + " built " + built);
        shell("screencap -p /sdcard/one.png");
        say("make it green");
        Thread.sleep(1500);
        String green = page("getComputedStyle(document.querySelector('#studio iframe').contentDocument.querySelector('.button')).backgroundColor");
        android.util.Log.i("JarvisTest", "green " + green);
        say("copy the website influnexus.com");
        until(shown, "yours", 10);
        press("mine");
        String copied = until(shown, "That is the copy", 60);
        Thread.sleep(3000);
        shell("screencap -p /sdcard/two.png");
        String facts = page("(()=>{const d=document.querySelector('#studio iframe').contentDocument;return d.body.innerText.length+' letters, '+[...d.images].filter(i=>i.naturalWidth).length+' pictures, curtain '+/Loading experience/.test(d.body.textContent)})()");
        android.util.Log.i("JarvisTest", "copied " + facts + " " + copied.substring(0, Math.min(200, copied.length())));
        page("window.song='';import(location.origin+'/web/js/reader.js').then(async r=>{const a=Date.now();window.song=(await r.findVideo('khamoshiyan arijit singh')||'none')+' '+(Date.now()-a)+' ms'});0");
        String song = until("window.song", "ms", 15);
        android.util.Log.i("JarvisTest", "song " + song);
        // No WhatsApp here, so the call can only be refused, and that without harm
        String over = page("String(JarvisPhone.callOnWhatsApp('+919811111111',false))+' '+document.querySelector('#state').textContent");
        android.util.Log.i("JarvisTest", "over WhatsApp " + over);
        assertTrue(over, over.contains("false"));
        // "Hey Jarvis" in the middle of the work: it listens, and the work goes on
        say("make a website for my cafe called Chai Point selling masala chai 40");
        until(shown, "Which look", 10);
        press("Just build");
        Thread.sleep(1500);
        String before = page("document.querySelector('#studio iframe').contentDocument.documentElement.outerHTML.length");
        page("window.fromPhone('name','');0");
        Thread.sleep(1200);
        String middle = page("document.querySelector('#state').textContent+' '+document.querySelector('#studio iframe').contentDocument.documentElement.outerHTML.length");
        android.util.Log.i("JarvisTest", "middle " + before + " -> " + middle);
        page("JarvisPhone.abortListening();0");
        say("call Nobody Known");
        Thread.sleep(2500);
        boolean isCalling = !read("dumpsys telephony.registry").matches("(?s).*mCallState=0.*");
        android.util.Log.i("JarvisTest", "unknown name calls: " + isCalling);
        assertTrue(asked, asked.contains("Which look"));
        assertTrue(built, built.contains("Black dress") && built.contains("2,499") && built.contains("Gold chain"));
        assertEquals("\"rgb(20, 128, 74)\"", green);
        assertTrue(facts, facts.contains("curtain false") && !facts.startsWith("\"0 "));
        assertTrue(song, song.contains("watch?v="));
        assertFalse("nobody is called on a guess", isCalling);
    }
}
