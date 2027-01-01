package com.influnexus.jarvis;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.KeyguardManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.content.ContentUris;
import android.provider.AlarmClock;
import android.provider.CalendarContract;
import android.provider.ContactsContract;
import android.provider.ContactsContract.CommonDataKinds.Email;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import android.provider.MediaStore;
import android.provider.Settings;
import android.app.SearchManager;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.WebViewAssetLoader;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The window: the web app from the folder "web", and what a web page can't do by itself. */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net", HOME = "https://" + HOST + "/web/index.html";
    private static final int FILES = 7;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    static volatile boolean isSeen, isCalled;
    private static MainActivity now;

    WebView page;
    private android.widget.FrameLayout room;
    private volatile List<String> hints = new ArrayList<>();
    private boolean isReady;
    private final ArrayDeque<String> waiting = new ArrayDeque<>();
    private SpeechRecognizer ears;
    private TextToSpeech voice;
    private boolean canSpeak;
    private volatile int lastEarError;
    private ValueCallback<Uri[]> files;
    private PermissionRequest film;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        now = this;
        page = new WebView(this);
        page.setBackgroundColor(0xff02040a);
        room = new android.widget.FrameLayout(this);
        room.addView(page);
        setContentView(room);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setTextZoom(100);
        WebViewAssetLoader loader = new WebViewAssetLoader.Builder().setDomain(HOST)
            .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        page.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }
            @Override public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                // Android has ended the page to save memory. Without this the whole app would end.
                if (view != page) return true;
                isReady = false;
                MAIN.post(MainActivity.this::recreate);
                return true;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Only the app itself is ever shown in here, because the page has the bridge to the phone.
                if (HOST.equals(request.getUrl().getHost())) return false;
                open(request.getUrl().toString());
                return true;
            }
        });
        page.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                boolean isOurs = HOST.equals(request.getOrigin().getHost());
                boolean isSound = request.getResources().length == 1 && PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(request.getResources()[0]);
                boolean isFilm = java.util.Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
                if (isOurs && isFilm && !has(Manifest.permission.CAMERA)) { film = request; requestPermissions(new String[]{Manifest.permission.CAMERA}, 4); return; }
                if (isOurs && (isSound || isFilm) && has(Manifest.permission.RECORD_AUDIO)) request.grant(request.getResources());
                else request.deny();
            }
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (!has(Manifest.permission.ACCESS_COARSE_LOCATION)) requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION}, 2);
                callback.invoke(origin, has(Manifest.permission.ACCESS_COARSE_LOCATION), false);
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams wanted) {
                if (files != null) files.onReceiveValue(null);
                files = callback;
                try {
                    startActivityForResult(wanted.createIntent(), FILES);
                } catch (ActivityNotFoundException error) {
                    files = null;
                    return false;
                }
                return true;
            }
        });
        page.addJavascriptInterface(new Bridge(), "JarvisPhone");
        voice = new TextToSpeech(this, status -> { canSpeak = status == TextToSpeech.SUCCESS; tell("voices", ""); });
        voice.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { }
            @Override public void onDone(String id) { tell("spoken", id); }
            @Override public void onError(String id) { tell("spoken", id); }
        });
        page.loadUrl(HOME);
        if (state == null) takeShared(getIntent());
        if (!has(Manifest.permission.RECORD_AUDIO) || !has(Manifest.permission.READ_CONTACTS)) askForBasics();
    }

    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); takeShared(intent); }

    /** A picture that was shared to Jarvis from another app, such as a QR code from WhatsApp. */
    private void takeShared(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        Uri from = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (from == null || !"content".equals(from.getScheme())) return;
        new Thread(() -> {
            try {
                android.graphics.BitmapFactory.Options size = new android.graphics.BitmapFactory.Options();
                size.inJustDecodeBounds = true;
                try (java.io.InputStream in = getContentResolver().openInputStream(from)) { android.graphics.BitmapFactory.decodeStream(in, null, size); }
                android.graphics.BitmapFactory.Options smaller = new android.graphics.BitmapFactory.Options();
                smaller.inSampleSize = Math.max(1, Integer.highestOneBit(Math.max(1, Math.max(size.outWidth, size.outHeight) / 1600)));
                android.graphics.Bitmap picture;
                try (java.io.InputStream in = getContentResolver().openInputStream(from)) { picture = android.graphics.BitmapFactory.decodeStream(in, null, smaller); }
                if (picture == null) return;
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                picture.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, out);
                tell("photo", android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP));
            } catch (java.io.IOException | RuntimeException error) {
                android.util.Log.w("Jarvis", "The shared picture could not be read", error);
            }
        }).start();
    }

    private void askForBasics() {
        List<String> wanted = new ArrayList<>(List.of(Manifest.permission.RECORD_AUDIO, Manifest.permission.READ_CONTACTS, Manifest.permission.CALL_PHONE,
            Manifest.permission.CAMERA, Manifest.permission.READ_CALENDAR));
        if (Build.VERSION.SDK_INT >= 33) wanted.add(Manifest.permission.POST_NOTIFICATIONS);
        wanted.removeIf(this::has);
        if (wanted.isEmpty()) return;
        boolean isRefused = WakeService.prefs(this).getBoolean("asked", false) && wanted.stream().noneMatch(this::shouldShowRequestPermissionRationale);
        WakeService.prefs(this).edit().putBoolean("asked", true).apply();
        // After two refusals Android doesn't ask any more, and only its own page helps.
        if (isRefused) start(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        else requestPermissions(wanted.toArray(new String[0]), 1);
    }

    @Override protected void onResume() {
        super.onResume();
        isSeen = true;
        getSystemService(android.app.NotificationManager.class).cancel(2);
        getSystemService(android.app.NotificationManager.class).cancel(3);
        if (WakeService.isWanted(this) && WakeService.running == null) WakeService.begin(this);
        tell("permissions", "");
        if (isCalled) answerCall();
    }

    @Override protected void onStop() {
        super.onStop();
        isSeen = false;
        stopEars();
        // While other apps are open, the service listens for the name.
        WakeService.paused = false;
    }

    @Override protected void onDestroy() {
        if (now == this) now = null;
        isSeen = false;
        WakeService.paused = false;
        if (ears != null) ears.destroy();
        voice.shutdown();
        page.destroy();
        super.onDestroy();
    }

    @Override public void onBackPressed() { moveTaskToBack(true); }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != FILES || files == null) return;
        files.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        files = null;
    }

    @Override public void onRequestPermissionsResult(int request, String[] names, int[] given) {
        super.onRequestPermissionsResult(request, names, given);
        if (request == 4 && film != null) {
            if (has(Manifest.permission.CAMERA) && has(Manifest.permission.RECORD_AUDIO)) film.grant(film.getResources()); else film.deny();
            film = null;
        }
        if (WakeService.isWanted(this) && WakeService.running == null) WakeService.begin(this);
        tell("permissions", "");
    }

    static boolean isSpeaking() { MainActivity app = now; return app != null && app.canSpeak && app.voice.isSpeaking(); }

    static void answerCall() {
        MainActivity app = now;
        if (app == null) return;
        KeyguardManager guard = app.getSystemService(KeyguardManager.class);
        if (guard.isKeyguardLocked()) {
            // Nobody but the owner may give orders, so the phone is unlocked first.
            if (Build.VERSION.SDK_INT >= 27) app.setTurnScreenOn(true);
            guard.requestDismissKeyguard(app, new KeyguardManager.KeyguardDismissCallback() {
                @Override public void onDismissSucceeded() { heard(); }
                @Override public void onDismissCancelled() { isCalled = false; WakeService.paused = false; }
                @Override public void onDismissError() { isCalled = false; WakeService.paused = false; }
            });
        } else heard();
    }

    private static void heard() {
        if (!isCalled) return;
        isCalled = false;
        MAIN.postDelayed(() -> tell("name", ""), 200);
    }

    static void tell(String what, String value) {
        MAIN.post(() -> {
            MainActivity app = now;
            if (app == null) return;
            String line = "window.fromPhone(" + JSONObject.quote(what) + "," + JSONObject.quote(value) + ")";
            if (app.isReady) app.page.evaluateJavascript(line, null);
            else app.waiting.add(line);
        });
    }

    private boolean has(String permission) { return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED; }

    private boolean start(Intent intent) {
        try {
            startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (ActivityNotFoundException | SecurityException error) {
            return false;
        }
    }

    private boolean open(String address) {
        Uri uri = Uri.parse(address);
        String kind = uri.getScheme() == null ? "" : uri.getScheme();
        switch (kind) {
            case "tel": return start(new Intent(Intent.ACTION_DIAL, uri));
            case "gmail":
                // The draft opens in Gmail, and without Gmail in the mail app.
                Uri mail = Uri.parse("mailto:" + address.substring(6));
                return start(new Intent(Intent.ACTION_SENDTO, mail).setPackage("com.google.android.gm")) || start(new Intent(Intent.ACTION_SENDTO, mail));
            case "sms": case "mailto": return start(new Intent(Intent.ACTION_SENDTO, uri));
            case "upi": case "phonepe": case "tez": case "paytmmp": {
                // The app the owner named, or else the list of all UPI apps
                String app = kind.equals("phonepe") ? "com.phonepe.app" : kind.equals("tez") ? "com.google.android.apps.nbu.paisa.user" : kind.equals("paytmmp") ? "net.one97.paytm" : null;
                Intent pay = new Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay?" + uri.getEncodedQuery()));
                if (app != null && start(new Intent(pay).setPackage(app))) return true;
                return start(Intent.createChooser(pay, "Pay with"));
            }
            case "https": case "http": case "geo": return start(new Intent(Intent.ACTION_VIEW, uri));
            default: return false;
        }
    }

    /** The hearing that is wanted now. Another try after a fault may only go on for this one. */
    private String wantedEar = "";
    private static final String GOOGLE = "com.google.android.googlequicksearchbox";

    private boolean hasGoogle() {
        for (ResolveInfo one : getPackageManager().queryIntentServices(new Intent("android.speech.RecognitionService"), 0)) {
            if (GOOGLE.equals(one.serviceInfo.packageName)) return true;
        }
        return false;
    }

    /** Which recognition a try uses: the phone's own first, then Google's, then the one that works without a connection. */
    private SpeechRecognizer newEars(int attempt) {
        if (attempt > 0 && hasGoogle()) {
            for (ResolveInfo one : getPackageManager().queryIntentServices(new Intent("android.speech.RecognitionService"), 0)) {
                if (GOOGLE.equals(one.serviceInfo.packageName)) return SpeechRecognizer.createSpeechRecognizer(this, new ComponentName(GOOGLE, one.serviceInfo.name));
            }
        }
        if (Build.VERSION.SDK_INT >= 31 && !SpeechRecognizer.isRecognitionAvailable(this) && SpeechRecognizer.isOnDeviceRecognitionAvailable(this))
            return SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
        return SpeechRecognizer.createSpeechRecognizer(this);
    }

    private boolean canHear() {
        return SpeechRecognizer.isRecognitionAvailable(this) || Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(this);
    }

    private void stopEars() {
        wantedEar = "";
        if (ears != null) { ears.destroy(); ears = null; }
    }

    private void listen(String id, String language, int attempt) {
        stopEars();
        wantedEar = id;
        if (!canHear()) { tell("ear", say(id, "error", "service-not-allowed")); return; }
        ears = newEars(attempt);
        boolean[] hasHeard = {false};
        ears.setRecognitionListener(new RecognitionListener() {
            private void end(String error) {
                if (error != null) tell("ear", say(id, "error", error));
                tell("ear", say(id, "end", ""));
            }
            private void words(Bundle found, String kind) {
                ArrayList<String> all = found.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (all != null && all.size() > 1 && kind.equals("final")) tell("ear", say(id, "others", new JSONArray(all.subList(1, Math.min(6, all.size()))).toString()));
                if (all != null && !all.isEmpty() && !all.get(0).trim().isEmpty()) { hasHeard[0] = true; tell("ear", say(id, kind, all.get(0))); }
            }
            @Override public void onReadyForSpeech(Bundle params) { tell("ear", say(id, "open", "")); }
            @Override public void onBeginningOfSpeech() { tell("ear", say(id, "speech", "")); }
            @Override public void onRmsChanged(float loud) { tell("level", String.valueOf(Math.max(0, Math.min(20, Math.round((loud + 2) * 1.7f))))); }
            @Override public void onBufferReceived(byte[] buffer) { }
            @Override public void onEndOfSpeech() { }
            @Override public void onPartialResults(Bundle found) { words(found, "words"); }
            @Override public void onResults(Bundle found) { words(found, "final"); end(null); }
            @Override public void onEvent(int type, Bundle params) { }
            @Override public void onError(int code) {
                lastEarError = code;
                boolean isLanguage = code == 12 || code == 13;
                boolean isFault = code == SpeechRecognizer.ERROR_CLIENT || code == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || code == SpeechRecognizer.ERROR_SERVER
                    || code == SpeechRecognizer.ERROR_AUDIO || code == 10 || code == 11;
                // A busy or broken recognition mostly works at the next try, and a missing language in another one.
                if ((isLanguage || isFault) && !hasHeard[0] && attempt < 2 && id.equals(wantedEar)) {
                    String other = isLanguage && attempt == 1 && language.startsWith("en") ? "en-US" : language;
                    MAIN.postDelayed(() -> { if (id.equals(wantedEar)) MainActivity.this.listen(id, other, attempt + 1); }, 350);
                    return;
                }
                end(code == SpeechRecognizer.ERROR_NO_MATCH || code == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ? "no-speech"
                    : code == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ? "not-allowed"
                    : code == SpeechRecognizer.ERROR_NETWORK || code == SpeechRecognizer.ERROR_NETWORK_TIMEOUT ? "network"
                    : code == 12 || code == 13 ? "language-not-supported" : isFault && !hasHeard[0] ? "service-busy" : "aborted");
            }
        });
        Intent wanted = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        // So that it writes the names as they stand in the contacts
        if (Build.VERSION.SDK_INT >= 33) wanted.putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, new ArrayList<>(hints));
        ears.startListening(wanted
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true).putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 6)
            .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName())
            .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1300L)
            .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1300L));
    }

    private static String say(String id, String kind, String text) {
        try {
            return new JSONObject().put("id", id).put("kind", kind).put("text", text).toString();
        } catch (JSONException error) {
            return "{}";
        }
    }

    private Map<String, List<String>> people() {
        Map<String, List<String>> found = new LinkedHashMap<>();
        if (!has(Manifest.permission.READ_CONTACTS)) return found;
        try (Cursor rows = getContentResolver().query(Phone.CONTENT_URI, new String[]{Phone.DISPLAY_NAME, Phone.NUMBER}, null, null, Phone.DISPLAY_NAME)) {
            while (rows != null && rows.moveToNext()) {
                String name = rows.getString(0), number = rows.getString(1);
                if (name != null && number != null) found.computeIfAbsent(name, n -> new ArrayList<>()).add(number);
            }
        }
        return found;
    }

    private Map<String, List<String>> emails() {
        Map<String, List<String>> found = new LinkedHashMap<>();
        if (!has(Manifest.permission.READ_CONTACTS)) return found;
        try (Cursor rows = getContentResolver().query(Email.CONTENT_URI, new String[]{Email.DISPLAY_NAME_PRIMARY, Email.ADDRESS}, null, null, null)) {
            while (rows != null && rows.moveToNext()) {
                String name = rows.getString(0), address = rows.getString(1);
                if (name != null && address != null) found.computeIfAbsent(name, n -> new ArrayList<>()).add(address);
            }
        }
        return found;
    }

    private boolean knows(String number) {
        // Only people from the contacts can be written to or called without another touch.
        String wanted = number.replaceAll("\\D", "");
        if (wanted.length() < 8) return false;
        String end = wanted.substring(Math.max(0, wanted.length() - 10));
        for (List<String> numbers : people().values()) {
            for (String one : numbers) {
                String had = one.replaceAll("\\D", "");
                if (had.length() >= 8 && (had.endsWith(end) || wanted.endsWith(had))) return true;
            }
        }
        return false;
    }

    /** What the page may ask for. All of it comes on another thread. */
    final class Bridge {
        private boolean here(java.util.concurrent.Callable<Boolean> work) {
            java.util.concurrent.FutureTask<Boolean> task = new java.util.concurrent.FutureTask<>(work);
            MAIN.post(task);
            try {
                return task.get(5, java.util.concurrent.TimeUnit.SECONDS);
            } catch (Exception error) {
                return false;
            }
        }

        @JavascriptInterface public void ready() {
            MAIN.post(() -> {
                isReady = true;
                while (!waiting.isEmpty()) page.evaluateJavascript(waiting.poll(), null);
            });
        }

        @JavascriptInterface public void wake(boolean isOn) { WakeService.paused = !isOn; }

        @JavascriptInterface public void wakeWanted(boolean isWanted) {
            if (isWanted == WakeService.isWanted(MainActivity.this) && isWanted == (WakeService.running != null)) return;
            WakeService.prefs(MainActivity.this).edit().putBoolean("wake", isWanted).apply();
            MAIN.post(() -> {
                if (isWanted) WakeService.begin(MainActivity.this);
                else stopService(new Intent(MainActivity.this, WakeService.class));
            });
        }

        @JavascriptInterface public boolean isListening() { return WakeService.running != null; }

        @JavascriptInterface public void listen(String id, String language) {
            WakeService.paused = true;
            if (!has(Manifest.permission.RECORD_AUDIO)) {
                MAIN.post(() -> requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 1));
                tell("ear", say(id, "error", "not-allowed"));
                tell("ear", say(id, "end", ""));
                return;
            }
            MAIN.post(() -> wantedEar = id);
            MAIN.postDelayed(() -> { if (id.equals(wantedEar)) MainActivity.this.listen(id, language, 0); }, 100);
        }
        @JavascriptInterface public void stopListening() { MAIN.post(() -> { if (ears != null) ears.stopListening(); }); }
        @JavascriptInterface public void abortListening() { MAIN.post(MainActivity.this::stopEars); }

        @JavascriptInterface public String voices() {
            JSONArray all = new JSONArray();
            try {
                if (canSpeak) for (Voice one : voice.getVoices()) {
                    String language = one.getLocale().toLanguageTag();
                    if (!language.startsWith("en") && !language.startsWith("hi")) continue;
                    if (one.getFeatures() != null && one.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                    all.put(new JSONObject().put("name", one.getName()).put("lang", language).put("local", !one.isNetworkConnectionRequired()));
                }
            } catch (JSONException | NullPointerException ignored) { }
            return all.toString();
        }
        @JavascriptInterface public boolean speak(String id, String text, String name, String language) {
            if (!canSpeak) return false;
            return here(() -> {
                Voice chosen = null;
                for (Voice one : voice.getVoices()) if (one.getName().equals(name)) chosen = one;
                if (chosen != null) voice.setVoice(chosen);
                else voice.setLanguage(Locale.forLanguageTag(language));
                return voice.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) == TextToSpeech.SUCCESS;
            });
        }
        @JavascriptInterface public void hints(String given) {
            List<String> all = new ArrayList<>();
            try { JSONArray list = new JSONArray(given); for (int n = 0; n < list.length(); n++) all.add(list.getString(n)); } catch (JSONException ignored) { }
            hints = all;
        }
        @JavascriptInterface public void source(String id, String address, String until) {
            new Thread(() -> {
                String text = "";
                try { text = Looker.source(address, until); } catch (Exception error) { android.util.Log.w("Jarvis", "source", error); }
                try { tell("source", new JSONObject().put("id", id).put("text", text).toString()); } catch (JSONException ignored) { }
            }).start();
        }

        @JavascriptInterface public void look(String id, String address, String html, String script) {
            MAIN.post(() -> new Looker(MainActivity.this, room, address, html, script, found -> {
                try { tell("look", found.put("id", id).toString()); } catch (JSONException ignored) { }
            }));
        }
        @JavascriptInterface public boolean showPage(String name, String html) { return here(() -> { Looker.show(MainActivity.this, name, html); return true; }); }
        @JavascriptInterface public boolean shareFile(String name, String html) { return here(() -> Looker.share(MainActivity.this, name, html)); }
        private java.io.File incoming() { return new java.io.File(getCacheDir(), "incoming"); }
        @JavascriptInterface public boolean saveChunk(String part, boolean isFirst) {
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(incoming(), !isFirst)) {
                out.write(android.util.Base64.decode(part, android.util.Base64.DEFAULT));
                return true;
            } catch (java.io.IOException | RuntimeException error) { return false; }
        }
        @JavascriptInterface public boolean saveDone(String name, String type) {
            return Looker.give(MainActivity.this, name.replaceAll("[^A-Za-z0-9._-]+", "-"), type, incoming());
        }
        @JavascriptInterface public void hush() { MAIN.post(() -> voice.stop()); }

        @JavascriptInterface public String contacts() {
            JSONArray all = new JSONArray();
            try {
                Map<String, List<String>> people = people(), emails = emails();
                for (String name : emails.keySet()) people.putIfAbsent(name, new ArrayList<>());
                for (Map.Entry<String, List<String>> person : people.entrySet()) {
                    all.put(new JSONObject().put("name", person.getKey()).put("numbers", new JSONArray(person.getValue()))
                        .put("emails", new JSONArray(emails.getOrDefault(person.getKey(), new ArrayList<>()))));
                }
            } catch (JSONException ignored) { }
            return all.toString();
        }

        @JavascriptInterface public String permissions() {
            try {
                return new JSONObject().put("microphone", has(Manifest.permission.RECORD_AUDIO)).put("contacts", has(Manifest.permission.READ_CONTACTS))
                    .put("calls", has(Manifest.permission.CALL_PHONE)).put("notes", Build.VERSION.SDK_INT < 33 || has(Manifest.permission.POST_NOTIFICATIONS))
                    .put("front", Settings.canDrawOverlays(MainActivity.this)).put("send", false)
                    .put("sms", false).put("canNotify", false).put("unlimited", getSystemService(android.os.PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())).put("calendar", has(Manifest.permission.READ_CALENDAR)).put("notifications", false)
                    .put("maker", Build.MANUFACTURER).toString();
            } catch (JSONException error) {
                return "{}";
            }
        }
        @JavascriptInterface public void allow(String what) {
            Uri self = Uri.parse("package:" + getPackageName());
            MAIN.post(() -> {
                switch (what) {
                    case "basics": askForBasics(); break;
                    case "battery": start(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, self)); break;
                    case "front": start(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, self)); break;
                    case "app": start(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, self)); break;
                }
            });
        }

        @JavascriptInterface public boolean open(String address) { return here(() -> MainActivity.this.open(address)); }

        @JavascriptInterface public boolean isKnown(String number) { return knows(number); }

        @JavascriptInterface public boolean call(String number) {
            if (!has(Manifest.permission.CALL_PHONE) || !knows(number) || !number.matches("\\+?\\d{8,15}")) return false;
            return here(() -> start(new Intent(Intent.ACTION_CALL, Uri.parse("tel:" + number))));
        }

        /** WhatsApp keeps a row of its own for everybody it can call, and opening that row begins the call. */
        @JavascriptInterface public boolean callOnWhatsApp(String number, boolean isVideo) {
            if (!has(Manifest.permission.CALL_PHONE) || !knows(number)) return false;
            String digits = number.replaceAll("\\D", "");
            if (digits.length() < 8) return false;
            String end = digits.substring(Math.max(0, digits.length() - 10));
            for (String app : new String[] {"com.whatsapp", "com.whatsapp.w4b"}) {
                String kind = "vnd.android.cursor.item/vnd." + app + (isVideo ? ".video.call" : ".voip.call");
                try (android.database.Cursor row = getContentResolver().query(ContactsContract.Data.CONTENT_URI,
                        new String[] {ContactsContract.Data._ID}, ContactsContract.Data.MIMETYPE + " = ? AND " + ContactsContract.Data.DATA1 + " LIKE ?",
                        new String[] {kind, "%" + end + "@%"}, null)) {
                    if (row == null || !row.moveToFirst()) continue;
                    Uri which = ContentUris.withAppendedId(ContactsContract.Data.CONTENT_URI, row.getLong(0));
                    if (here(() -> start(new Intent(Intent.ACTION_VIEW).setDataAndType(which, kind).setPackage(app)))) return true;
                } catch (RuntimeException ignored) { }
            }
            return false;
        }

        @JavascriptInterface public boolean sendSms(String number, String text) { return false; }

        @JavascriptInterface public String notifications() { return ""; }
        @JavascriptInterface public boolean answer(String id, String text) { return false; }

        @JavascriptInterface public String calendar(double from, double to) {
            JSONArray all = new JSONArray();
            if (!has(Manifest.permission.READ_CALENDAR)) return "";
            Uri.Builder where = CalendarContract.Instances.CONTENT_URI.buildUpon();
            ContentUris.appendId(where, (long) from);
            ContentUris.appendId(where, (long) to);
            try (Cursor rows = getContentResolver().query(where.build(), new String[]{"title", "begin", "end", "allDay", "eventLocation"}, null, null, "begin ASC")) {
                while (rows != null && rows.moveToNext() && all.length() < 60) {
                    all.put(new JSONObject().put("title", rows.getString(0)).put("begin", rows.getLong(1)).put("end", rows.getLong(2))
                        .put("allDay", rows.getInt(3) == 1).put("place", rows.getString(4)));
                }
            } catch (JSONException ignored) { }
            return all.toString();
        }

        /** What the page "Check Jarvis" looks at. */
        @JavascriptInterface public String health() {
            try {
                return new JSONObject().put("hears", canHear()).put("google", hasGoogle()).put("earError", lastEarError).put("voice", canSpeak)
                    .put("running", WakeService.running != null).put("wanted", WakeService.isWanted(MainActivity.this)).put("silent", WakeService.isSilent)
                    .put("trouble", WakeService.trouble).put("people", people().size()).toString();
            } catch (JSONException error) {
                return "{}";
            }
        }

        /** For the owner to pass on when something doesn't work. Nothing private is in it. */
        @JavascriptInterface public String report() {
            return "Jarvis 2.10, " + Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE + "\nAllowed: " + permissions()
                + "\nContacts: " + people().size() + "\nListening: " + (WakeService.running != null) + (WakeService.paused ? " (paused)" : "") + ", loudness " + Math.round(WakeService.lastLoud)
                + ", last score " + WakeService.lastScore + ", of Jarvis alone " + WakeService.lastAlone + ", heard its name " + WakeService.timesCalled + " times" + (WakeService.trouble.isEmpty() ? "" : ", trouble: " + WakeService.trouble)
                + "\nSpeech recognition: " + SpeechRecognizer.isRecognitionAvailable(MainActivity.this) + ", last error " + lastEarError + "\nVoice: " + canSpeak;
        }

        @JavascriptInterface public boolean sendWhatsApp(String number, String text) { return false; }

        /** Opens an app by its name. Gives back its whole name, or "?" and those that come close. */
        @JavascriptInterface public String openApp(String wanted) {
            PackageManager all = getPackageManager();
            String plain = plain(wanted);
            List<String> close = new ArrayList<>();
            ResolveInfo best = null;
            int bestScore = 0;
            for (ResolveInfo app : all.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) {
                String label = app.loadLabel(all).toString(), name = plain(label);
                if (name.isEmpty() || plain.isEmpty()) continue;
                int score = name.equals(plain) ? 100 : name.startsWith(plain) || plain.startsWith(name) && name.length() > 3 ? 60 : name.contains(plain) ? 40 : 0;
                if (score > 0) close.add(label);
                if (score > bestScore) { bestScore = score; best = app; }
            }
            if (best == null) return "?";
            if (bestScore < 100 && close.size() > 1) return "?" + String.join(", ", close.subList(0, Math.min(6, close.size())));
            Intent start = all.getLaunchIntentForPackage(best.activityInfo.packageName);
            String label = best.loadLabel(all).toString();
            return start != null && here(() -> start(start)) ? label : "?" + label;
        }
        private String plain(String text) { return text.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{M}\\p{N}]", ""); }

        @JavascriptInterface public boolean alarm(int hour, int minute, String label) {
            return here(() -> start(new Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, hour).putExtra(AlarmClock.EXTRA_MINUTES, minute)
                .putExtra(AlarmClock.EXTRA_MESSAGE, label).putExtra(AlarmClock.EXTRA_SKIP_UI, true)));
        }
        @JavascriptInterface public boolean timer(int seconds, String label) {
            return here(() -> start(new Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, seconds)
                .putExtra(AlarmClock.EXTRA_MESSAGE, label).putExtra(AlarmClock.EXTRA_SKIP_UI, true)));
        }
        @JavascriptInterface public boolean play(String words) {
            return here(() -> start(new Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
                .putExtra(SearchManager.QUERY, words)));
        }
        @JavascriptInterface public boolean torch(boolean isOn) {
            try {
                CameraManager cameras = getSystemService(CameraManager.class);
                for (String id : cameras.getCameraIdList()) {
                    if (Boolean.TRUE.equals(cameras.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE))) {
                        cameras.setTorchMode(id, isOn);
                        return true;
                    }
                }
            } catch (Exception ignored) { }
            return false;
        }
        @JavascriptInterface public boolean volume(int percent) {
            try {
                AudioManager sound = getSystemService(AudioManager.class);
                int most = sound.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                sound.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(most * Math.max(0, Math.min(100, percent)) / 100f), AudioManager.FLAG_SHOW_UI);
                return true;
            } catch (SecurityException error) {
                return false;
            }
        }
        @JavascriptInterface public boolean settingsPage(String which) {
            String action = switch (which) {
                case "wifi" -> Settings.ACTION_WIFI_SETTINGS;
                case "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS;
                case "sound" -> Settings.ACTION_SOUND_SETTINGS;
                case "display" -> Settings.ACTION_DISPLAY_SETTINGS;
                case "battery" -> Intent.ACTION_POWER_USAGE_SUMMARY;
                default -> Settings.ACTION_SETTINGS;
            };
            return here(() -> start(new Intent(action)));
        }
        @JavascriptInterface public String battery() {
            BatteryManager power = getSystemService(BatteryManager.class);
            return power.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) + "," + power.isCharging();
        }
    }
}
