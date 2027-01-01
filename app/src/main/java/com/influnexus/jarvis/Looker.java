package com.influnexus.jarvis;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Dialog;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Shows a web page unseen and takes a picture of it from top to bottom. Also shows a finished page. Nothing of Jarvis is in there. */
final class Looker {
    private static final int WIDE = 390, HIGH = 844, MOST = 16;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private final WebView page;
    private final ViewGroup behind;
    private final String script;
    private final float density;
    private final Consumer<JSONObject> done;
    private boolean hasBegun, isOver;
    private String facts = "", trouble = "";
    private Bitmap picture, more;

    static boolean isPublic(Uri uri) {
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(java.util.Locale.ROOT);
        return ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme())) && host.contains(".") && !host.matches("[\\d.:\\[\\]]+|.*\\.local|.*\\.internal");
    }

    /** The source of a public page. It sends no cookies, and every address on the way is looked at again. */
    static String source(String address, String until) throws java.io.IOException {
        java.net.URL url = new java.net.URL(address);
        for (int n = 0; n < 6; n++) {
            if (!isPublic(Uri.parse(url.toString())) || !"https".equals(url.getProtocol())) return "";
            java.net.HttpURLConnection line = (java.net.HttpURLConnection) url.openConnection();
            line.setInstanceFollowRedirects(false);
            line.setConnectTimeout(8000);
            line.setReadTimeout(8000);
            line.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36");
            line.setRequestProperty("Accept", "text/html");
            line.setRequestProperty("Accept-Language", "en-IN,en;q=0.9");
            try {
                int code = line.getResponseCode();
                String to = line.getHeaderField("Location");
                if (code >= 300 && code < 400 && to != null) { url = new java.net.URL(url, to); continue; }
                if (code != 200) return "";
                StringBuilder text = new StringBuilder();
                try (java.io.Reader in = new java.io.InputStreamReader(line.getInputStream(), StandardCharsets.UTF_8)) {
                    char[] part = new char[16384];
                    for (int got; text.length() < 3_000_000 && (got = in.read(part)) >= 0; ) {
                        int from = Math.max(0, text.length() - until.length());
                        text.append(part, 0, got);
                        int at = until.isEmpty() ? -1 : text.indexOf(until, from);
                        if (at >= 0 && text.length() > at + until.length() + 40) return text.substring(at, at + until.length() + 40);
                    }
                }
                return text.toString();
            } finally { line.disconnect(); }
        }
        return "";
    }

    @SuppressLint("SetJavaScriptEnabled")
    private static WebView empty(Activity app) {
        WebView page = new WebView(app);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUserAgentString(settings.getUserAgentString().replace("; wv", ""));
        page.setBackgroundColor(Color.WHITE);
        return page;
    }

    Looker(Activity app, ViewGroup behind, String address, String html, String script, Consumer<JSONObject> done) {
        this.behind = behind;
        this.script = script;
        this.done = done;
        density = app.getResources().getDisplayMetrics().density;
        page = empty(app);
        page.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
        page.setVerticalScrollBarEnabled(false);
        page.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) { MAIN.postDelayed(Looker.this::begin, url == null || url.startsWith("about") || url.startsWith("data") ? 1000 : 4000); }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) end(error.getDescription().toString());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return !isPublic(request.getUrl()); }
        });
        behind.addView(page, 0, new FrameLayout.LayoutParams(Math.round(WIDE * density), Math.round(HIGH * density)));
        if (!html.isEmpty()) page.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
        else if (isPublic(Uri.parse(address))) page.loadUrl(address);
        else { end("not a public address"); return; }
        MAIN.postDelayed(this::begin, 16000);
    }

    private void begin() {
        if (hasBegun || isOver) return;
        hasBegun = true;
        // Once down and up again, so that pictures which come late are there
        page.evaluateJavascript("(() => { let y = 0; const h = Math.min(document.documentElement.scrollHeight, 14000), t = setInterval(() => { y += 700; scrollTo(0, y); if (y > h) { clearInterval(t); scrollTo(0, 0); } }, 80); })()", null);
        MAIN.postDelayed(() -> { if (!isOver) page.evaluateJavascript("(() => { let f = ''; try { f = " + script + "; } catch (e) { f = String(e); } return [document.documentElement.scrollHeight, f]; })()", got -> {
            int height = HIGH;
            try {
                JSONArray both = new JSONArray(got);
                height = both.getInt(0);
                facts = both.getString(1);
            } catch (JSONException error) { trouble = String.valueOf(error.getMessage()); }
            int count = Math.max(1, Math.min(MOST, (height + HIGH - 1) / HIGH));
            picture = sheet(Math.min(count, 8));
            if (count > 8) more = sheet(count - 8);
            next(0, count);
        }); }, 2000);
    }

    private static Bitmap sheet(int count) {
        Bitmap sheet = Bitmap.createBitmap((count + 1) / 2 * WIDE, count > 1 ? 2 * HIGH : HIGH, Bitmap.Config.ARGB_8888);
        sheet.eraseColor(Color.GRAY);
        return sheet;
    }

    private static String packed(Bitmap sheet) {
        if (sheet == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        sheet.compress(Bitmap.CompressFormat.JPEG, 80, out);
        return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }

    private void next(int n, int count) {
        if (isOver) return;
        if (n >= count) { finish(); return; }
        // From the second screen on, what stays fixed on the screen would only cover the page.
        String hide = n == 1 ? "for (const e of document.body.querySelectorAll('*')) if (['fixed', 'sticky'].includes(getComputedStyle(e).position)) e.style.setProperty('visibility', 'hidden', 'important');" : "";
        page.evaluateJavascript(hide + "scrollTo(0, " + n * HIGH + "); 0", got -> MAIN.postDelayed(() -> {
            if (isOver) return;
            int at = n % 8;
            Canvas canvas = new Canvas(n < 8 ? picture : more);
            canvas.clipRect(at / 2 * WIDE, at % 2 * HIGH, (at / 2 + 1) * WIDE, (at % 2 + 1) * HIGH);
            canvas.translate(at / 2 * WIDE, at % 2 * HIGH);
            canvas.scale(1 / density, 1 / density);
            canvas.translate(-page.getScrollX(), -page.getScrollY());
            page.draw(canvas);
            next(n + 1, count);
        }, 400));
    }

    private void finish() {
        close();
        try {
            done.accept(new JSONObject().put("picture", packed(picture)).put("more", packed(more)).put("trouble", trouble)
                .put("facts", "The pictures show the page in screens of " + WIDE + " by " + HIGH + ": two below one another, then the next two to the right. What is fixed on the screen, such as the menu, is only on the first.\n" + facts));
        } catch (JSONException ignored) { }
    }

    private void end(String why) {
        if (isOver) return;
        close();
        try { done.accept(new JSONObject().put("error", why)); } catch (JSONException ignored) { }
    }

    private void close() {
        isOver = true;
        page.stopLoading();
        behind.removeView(page);
        MAIN.post(page::destroy);
    }

    static void show(Activity app, String name, String html) {
        Dialog box = new Dialog(app, android.R.style.Theme_Material_NoActionBar);
        WebView page = empty(app);
        page.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                try { app.startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl())); } catch (ActivityNotFoundException ignored) { }
                return true;
            }
        });
        page.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
        Button back = new Button(app), share = new Button(app);
        back.setText("Done");
        back.setOnClickListener(v -> box.dismiss());
        share.setText("Share");
        share.setOnClickListener(v -> share(app, name, html));
        LinearLayout row = new LinearLayout(app), all = new LinearLayout(app);
        row.addView(back, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        row.addView(share, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        all.setOrientation(LinearLayout.VERTICAL);
        all.setFitsSystemWindows(true);
        all.addView(row);
        all.addView(page, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        box.setContentView(all);
        box.setOnDismissListener(d -> page.destroy());
        box.show();
    }

    static boolean give(Activity app, String name, String type, java.io.File from) {
        if (Build.VERSION.SDK_INT < 29) return false;
        ContentValues about = new ContentValues();
        about.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        about.put(MediaStore.MediaColumns.MIME_TYPE, type);
        Uri file = app.getContentResolver().insert(type.startsWith("video/") ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI, about);
        if (file == null) return false;
        try (OutputStream out = app.getContentResolver().openOutputStream(file)) { java.nio.file.Files.copy(from.toPath(), out); }
        catch (java.io.IOException | NullPointerException error) { return false; }
        app.startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, file).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Saved. Share it?"));
        return true;
    }

    static boolean share(Activity app, String name, String html) {
        // It goes to the downloads, and from there to the app the owner chooses.
        if (Build.VERSION.SDK_INT < 29) return false;
        String safe = name.replaceAll("[^A-Za-z0-9._-]+", "-");
        ContentValues about = new ContentValues();
        about.put(MediaStore.MediaColumns.DISPLAY_NAME, safe.endsWith(".html") ? safe : safe + ".html");
        about.put(MediaStore.MediaColumns.MIME_TYPE, "text/html");
        Uri file = app.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, about);
        if (file == null) return false;
        try (OutputStream out = app.getContentResolver().openOutputStream(file)) {
            out.write(html.getBytes(StandardCharsets.UTF_8));
        } catch (java.io.IOException | NullPointerException error) { return false; }
        app.startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/html").putExtra(Intent.EXTRA_STREAM, file)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Share the website"));
        return true;
    }
}
