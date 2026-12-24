package app.videopro.editor;

import android.Manifest;
import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Parcelable;
import android.os.SystemClock;
import android.os.ext.SdkExtensions;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The window around the editor. The editor itself is the web page in assets/web, the same one as in the Windows app. This class
 * gives it what a page can't do alone: choosing and saving files, the microphone, full screen, sharing, and going on with an
 * export while another app is in front. The page's side of all this is web/js/core/host.js.
 */
public final class MainActivity extends Activity {
    private static final String TAG = "VideoPro";
    private static final int PICK = 1, CHOOSE = 2, MIC = 3, NOTES = 4, ENGINE = 108, DARK = 0xff141414;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService work = Executors.newCachedThreadPool();
    private final List<JSONArray> arrived = new ArrayList<>();       // files that came before the editor had started
    private final Map<Integer, Sound> sounds = new HashMap<>();
    private Phone phone; private Speaker speaker; private Content content; private FrameLayout root; private WebView web;
    private String at = "";                                          // the project on screen
    private boolean ready, awake, visible, alone; private int crashes, picking, nextSound; private long crashed;
    private ValueCallback<Uri[]> choosing; private PermissionRequest mic;
    private final Runnable keep = () -> Keeper.start(this);

    @SuppressLint("SourceLockedOrientationActivity")       // a phone on its side leaves no room for the timeline
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state); if (small()) setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT); setVolumeControlStream(AudioManager.STREAM_MUSIC);
        phone = new Phone(getApplicationContext()); speaker = new Speaker(getApplicationContext()); content = new Content(phone); root = new FrameLayout(this); root.setBackgroundColor(DARK); setContentView(root);
        start(state == null ? "" : state.getString("at", "")); if (state == null) took(getIntent());
    }
    private boolean small() { return getResources().getConfiguration().smallestScreenWidthDp < 600; }
    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); out.putString("at", at); }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); took(i); }
    @Override public void onConfigurationChanged(Configuration c) { super.onConfigurationChanged(c); if (!alone) setRequestedOrientation(small() ? ActivityInfo.SCREEN_ORIENTATION_PORTRAIT : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED); }       // a phone that unfolds into a tablet
    @Override protected void onStart() { super.onStart(); visible = true; }
    @Override protected void onStop() { super.onStop(); visible = false; }
    @Override protected void onPause() { if (awake) { ui.removeCallbacks(keep); keep.run(); } super.onPause(); }       // the last moment at which this is allowed
    @Override protected void onDestroy() {
        ui.removeCallbacks(keep); Keeper.stop(); letGo(); speaker.close(); if (web != null) { root.removeAllViews(); web.destroy(); web = null; } content.closeFiles(); work.shutdown(); super.onDestroy();
    }
    /* what was half written is thrown away */
    private void letGo() { for (Object u : content.abandon()) phone.delete(((Phone.Fresh) u).uri); synchronized (sounds) { for (Sound s : sounds.values()) s.close(); sounds.clear(); } }

    /* ---------- the page ---------- */
    @SuppressLint({ "SetJavaScriptEnabled", "AddJavascriptInterface" })
    private void start(String project) {
        try { web = new WebView(this); } catch (RuntimeException e) { Log.e(TAG, "no web engine", e); tell("VideoPro needs “Android System WebView”, which is missing or being updated on this phone.", true); return; }
        WebSettings s = web.getSettings(); Matcher m = Pattern.compile("Chrome/(\\d+)").matcher(String.valueOf(s.getUserAgentString()));
        if (m.find() && Integer.parseInt(m.group(1)) < ENGINE) { web.destroy(); web = null; tell("The web engine of this phone (version " + m.group(1) + ") is too old for VideoPro. Update “Android System WebView” and “Chrome”, then open VideoPro again.", true); return; }
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowFileAccess(false); s.setMediaPlaybackRequiresUserGesture(false); s.setSupportZoom(false); s.setGeolocationEnabled(false); s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setTextZoom(Math.max(90, Math.min(115, Math.round(100 * getResources().getConfiguration().fontScale)))); if (Build.VERSION.SDK_INT < 33) s.setForceDark(WebSettings.FORCE_DARK_OFF);
        web.setBackgroundColor(DARK); web.setOverScrollMode(View.OVER_SCROLL_NEVER); web.setVerticalScrollBarEnabled(false); web.setHorizontalScrollBarEnabled(false); web.setHapticFeedbackEnabled(false);
        web.addJavascriptInterface(new Bridge(), "VideoProAndroid"); web.setWebViewClient(new Client()); web.setWebChromeClient(new Page());
        try { ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() { @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest q) { return answer(q); } }); } catch (RuntimeException e) { Log.w(TAG, e); }       // nothing depends on it, see web/js/core/thread.js
        root.removeAllViews(); root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)); web.loadUrl(Content.ORIGIN + "/" + (project.isEmpty() ? "" : "#" + project));
    }
    private WebResourceResponse answer(WebResourceRequest q) {
        Uri u = q.getUrl(); String s = u.getScheme(); if (!"https".equals(s) && !"http".equals(s)) return null;
        Content.Reply r = Content.ORIGIN.equals(s + "://" + u.getAuthority()) ? content.answer(u.getPath(), u.getEncodedQuery()) : Content.Reply.text(403, "Forbidden", "VideoPro does not go online");
        Map<String, String> h = new HashMap<>(); h.put("Cache-Control", "no-store"); h.put("X-Content-Type-Options", "nosniff"); if (r.type.equals("text/html")) h.put("Content-Security-Policy", Content.POLICY);
        return new WebResourceResponse(r.type, r.type.startsWith("text/") ? "utf-8" : null, r.code, r.reason, h, r.body);
    }
    private final class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest q) { return answer(q); }
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q) { return !q.getUrl().toString().startsWith(Content.ORIGIN + "/"); }
        @Override public void doUpdateVisitedHistory(WebView v, String url, boolean again) { String f = Uri.parse(url).getFragment(); at = f == null ? "" : f; }
        /* phones end the web engine when memory runs out. The project was saved, so it is opened again */
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            Log.e(TAG, "web engine gone, crashed: " + d.didCrash()); long now = SystemClock.elapsedRealtime(); crashes = now - crashed < 60000 ? crashes + 1 : 1; crashed = now;
            root.removeAllViews(); v.destroy(); web = null; ready = false; picking = 0; choosing = null; mic = null; stay(false); letGo();
            if (crashes > 3) { tell("This phone ran out of memory several times. Close other apps, then open VideoPro again. Your project is saved.", false); return true; }
            start(crashes > 1 ? "" : at); Toast.makeText(MainActivity.this, "VideoPro had to start again. Your project was saved.", Toast.LENGTH_LONG).show(); return true;
        }
    }
    private final class Page extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest q) {
            boolean voice = false; for (String r : q.getResources()) voice |= PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r);
            if (!voice) q.deny(); else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) q.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
            else { if (mic != null) mic.deny(); mic = q; requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, MIC); }
        }
        @Override public void onPermissionRequestCanceled(PermissionRequest q) { if (mic == q) mic = null; }
        /* fonts, colour tables and subtitles come through an ordinary file field */
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
            if (choosing != null) choosing.onReceiveValue(null); choosing = done; Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try { startActivityForResult(i, CHOOSE); return true; } catch (ActivityNotFoundException e) { choosing = null; return false; }
        }
        @Override public boolean onConsoleMessage(ConsoleMessage m) { Log.println(m.messageLevel() == ConsoleMessage.MessageLevel.ERROR ? Log.ERROR : Log.INFO, TAG, m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")"); return true; }
    }
    @Override public void onRequestPermissionsResult(int code, String[] names, int[] given) {
        if (code != MIC || mic == null) return; PermissionRequest q = mic; mic = null; if (given.length > 0 && given[0] == PackageManager.PERMISSION_GRANTED) q.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE }); else q.deny();
    }
    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; } if (!ready) { moveTaskToBack(true); return; }
        web.evaluateJavascript("String(window.videoproReceive({event:'back'}))", used -> { if (!"\"true\"".equals(used)) moveTaskToBack(true); });
    }
    /* a message without the editor, for when it can't run at all */
    private void tell(String text, boolean store) {
        LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setGravity(Gravity.CENTER); int d = (int) (28 * getResources().getDisplayMetrics().density); l.setPadding(d, d, d, d);
        TextView t = new TextView(this); t.setText(text); t.setTextSize(16); t.setTextColor(Color.WHITE); t.setGravity(Gravity.CENTER); t.setPadding(0, 0, 0, d); l.addView(t);
        Button b = new Button(this); b.setText(store ? "Open the Play Store" : "Try again"); b.setOnClickListener(v -> { if (!store) { crashes = 0; start(""); return; } try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.webview"))); } catch (ActivityNotFoundException e) { Toast.makeText(this, "The Play Store is not on this phone.", Toast.LENGTH_LONG).show(); } });
        l.addView(b, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT)); root.removeAllViews(); root.addView(l, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    }

    /* ---------- talking with the page ---------- */
    final class Bridge {
        @JavascriptInterface public void call(String text) throws JSONException { JSONObject m = new JSONObject(text), a = m.optJSONObject("args"); int id = m.getInt("id"); String name = m.getString("name"); ui.post(() -> handle(id, name, a == null ? new JSONObject() : a)); }
        /* a piece of the export; answers when it is on the disk, with an empty text if all went well */
        @JavascriptInterface public String write(int id, double pos, String data) { return content.write(id, (long) pos, Base64.decode(data, Base64.NO_WRAP)); }
        @JavascriptInterface public String soundOpen(int rate, int channels, int bitrate) { try { Sound s = new Sound(rate, channels, bitrate); synchronized (sounds) { sounds.put(++nextSound, s); return String.valueOf(nextSound); } } catch (IOException | RuntimeException e) { return "!" + e.getMessage(); } }
        @JavascriptInterface public String sound(int id, String pcm, boolean end) { Sound s; synchronized (sounds) { s = sounds.get(id); } try { return s == null ? "!The sound encoder is closed" : s.feed(Base64.decode(pcm, Base64.NO_WRAP), end); } catch (IOException | RuntimeException e) { return "!" + e.getMessage(); } }
        @JavascriptInterface public void soundClose(int id) { Sound s; synchronized (sounds) { s = sounds.remove(id); } if (s != null) s.close(); }
    }
    private void send(JSONObject m) { ui.post(() -> { if (web != null) web.evaluateJavascript("window.videoproReceive&&window.videoproReceive(" + m + ")", null); }); }
    private void reply(int id, Object result) { try { send(new JSONObject().put("id", id).put("result", result == null ? JSONObject.NULL : result)); } catch (JSONException e) { Log.e(TAG, "reply", e); } }
    private void fail(int id, String why) { try { send(new JSONObject().put("id", id).put("error", why == null || why.isEmpty() ? "That did not work" : why)); } catch (JSONException e) { Log.e(TAG, "reply", e); } }
    private void event(String name, Object data) { try { send(new JSONObject().put("event", name).put("data", data)); } catch (JSONException e) { Log.e(TAG, "event", e); } }
    /* text: what the app is busy with; empty when it is done */
    private void wait(String text, boolean bad) { try { event("wait", new JSONObject().put("text", text).put("bad", bad)); } catch (JSONException e) { Log.e(TAG, "event", e); } }

    private void handle(int id, String name, JSONObject a) {
        try {
            switch (name) {
                case "ready": ready = true; reply(id, null); for (JSONArray l : arrived) event("files", l); arrived.clear(); break;
                case "pick": pick(id, a.optString("what", "any"), a.optBoolean("multiple", true)); break;
                case "saveAs": { String file = a.getString("name"), mime = a.getString("mime"); if (mime.startsWith("video/")) askNotes(); work.execute(() -> saveAs(id, file, mime)); break; }
                case "saveEnd": { int out = a.getInt("id"); boolean good = a.getBoolean("ok"); work.execute(() -> saveEnd(id, out, good)); break; }
                case "progress": Keeper.progress(a.optDouble("k", 0)); reply(id, null); break;
                case "awake": stay(a.optBoolean("on")); reply(id, null); break;
                case "full": full(a.optBoolean("on"), a.optBoolean("wide")); reply(id, null); break;
                case "keep": { Set<String> used = new HashSet<>(); JSONArray l = a.getJSONArray("urls"); for (int i = 0; i < l.length(); i++) used.add(Content.refOf(l.getString(i))); work.execute(() -> { phone.keep(used); reply(id, null); }); break; }
                case "voices": speaker.ready(() -> work.execute(() -> { try { reply(id, speaker.voices()); } catch (JSONException | RuntimeException e) { Log.e(TAG, "voices", e); fail(id, e.getMessage()); } })); break;
                case "say": { String text = a.getString("text"), voice = a.getString("voice"); float speed = (float) a.optDouble("speed", 1); speaker.ready(() -> work.execute(() -> say(id, text, voice, speed))); break; }
                case "hush": speaker.hush(); reply(id, null); break;
                case "moreVoices": startActivity(new Intent("com.android.settings.TTS_SETTINGS")); reply(id, null); break;
                case "share": { Uri u = Uri.parse(a.getString("uri")); Intent i = new Intent(Intent.ACTION_SEND).setType(getContentResolver().getType(u)).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); i.setClipData(ClipData.newRawUri("", u)); startActivity(Intent.createChooser(i, null)); reply(id, null); break; }
                case "open": { Uri u = Uri.parse(a.getString("path")); startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, getContentResolver().getType(u)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); reply(id, null); break; }
                default: fail(id, "This phone can’t do that: " + name);
            }
        } catch (ActivityNotFoundException e) { fail(id, "There is no app for this on the phone."); } catch (JSONException | RuntimeException e) { Log.e(TAG, name, e); fail(id, e.getMessage()); }
    }

    private void say(int id, String text, String voice, float speed) {
        try { speaker.say(text, voice, speed, phone.room("voice.wav"), (f, bad) -> { try { if (bad != null) fail(id, bad); else reply(id, f == null ? null : phone.own(f, "Voice.wav")); } catch (JSONException e) { fail(id, e.getMessage()); } }); }
        catch (IOException | RuntimeException e) { Log.e(TAG, "say", e); fail(id, e instanceof IOException ? Content.why((IOException) e) : e.getMessage()); }
    }

    /* ---------- choosing files ---------- */
    /* what only newer phones have. It is kept apart, so older ones never look at it */
    @TargetApi(33) private static final class Newer {
        static boolean photoPicker() { return Build.VERSION.SDK_INT >= 33 || SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R) >= 2; }
        static Intent photos(boolean many) { Intent i = new Intent(MediaStore.ACTION_PICK_IMAGES); return many ? i.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, Math.min(100, MediaStore.getPickImagesMaxLimit())).putExtra("android.provider.extra.PICK_IMAGES_IN_ORDER", true) : i; }
        static void bars(Window w, boolean show) { WindowInsetsController c = w.getInsetsController(); if (c == null) return; if (show) c.show(WindowInsets.Type.systemBars()); else { c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); c.hide(WindowInsets.Type.systemBars()); } }
    }
    /* what: visual (videos and photos), video, image, audio or any */
    private void pick(int id, String what, boolean many) {
        if (picking != 0) reply(picking, new JSONArray()); picking = id;
        if ((what.equals("visual") || what.equals("video") || what.equals("image")) && Build.VERSION.SDK_INT >= 30 && Newer.photoPicker()) {
            Intent i = Newer.photos(many); if (!what.equals("visual")) i.setType(what + "/*"); try { startActivityForResult(i, PICK); return; } catch (ActivityNotFoundException e) { /* the older way, then */ }
        }
        String[] types = what.equals("visual") ? new String[] { "video/*", "image/*" } : what.equals("audio") ? new String[] { "audio/*", "application/ogg" } : what.equals("any") ? new String[] { "video/*", "image/*", "audio/*", "application/ogg" } : new String[] { what + "/*" };
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(types.length == 1 ? types[0] : "*/*").putExtra(Intent.EXTRA_MIME_TYPES, types).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try { startActivityForResult(i, PICK); } catch (ActivityNotFoundException e) { picking = 0; fail(id, "There is no app on this phone for choosing files."); }
    }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data); List<Uri> l = new ArrayList<>();
        if (result == RESULT_OK && data != null) { ClipData c = data.getClipData(); if (c != null) { for (int i = 0; i < c.getItemCount(); i++) if (c.getItemAt(i).getUri() != null) l.add(c.getItemAt(i).getUri()); } else if (data.getData() != null) l.add(data.getData()); }
        if (code == CHOOSE) { if (choosing != null) choosing.onReceiveValue(l.isEmpty() ? null : l.toArray(new Uri[0])); choosing = null; }
        if (code == PICK) { int id = picking; picking = 0; if (!l.isEmpty()) take(l, id); else if (id != 0) reply(id, new JSONArray()); }
    }
    /* files that another app sent or opened with this one */
    @SuppressWarnings("deprecation")
    private void took(Intent i) {
        if (i == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return; String a = String.valueOf(i.getAction()); List<Object> sent = new ArrayList<>(); List<Uri> l = new ArrayList<>();
        try {
            if (a.equals(Intent.ACTION_SEND)) sent.add(i.<Parcelable>getParcelableExtra(Intent.EXTRA_STREAM)); else if (a.equals(Intent.ACTION_SEND_MULTIPLE)) { List<Parcelable> m = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (m != null) sent.addAll(m); } else if (a.equals(Intent.ACTION_VIEW)) sent.add(i.getData());
        } catch (RuntimeException e) { Log.w(TAG, "sent", e); }
        for (Object o : sent) if (o instanceof Uri) l.add((Uri) o); if (!l.isEmpty()) take(l, 0);       // whatever else other apps may put in there is left alone
    }
    /* id: the question from the page this answers, or 0 */
    private void take(List<Uri> l, int id) {
        work.execute(() -> {
            JSONArray out = new JSONArray(); String bad = null; boolean[] told = { false };
            for (Uri u : l) try { out.put(phone.describe(u, text -> { told[0] = true; wait(text, false); })); } catch (IOException | JSONException | RuntimeException e) { Log.w(TAG, "file", e); bad = e instanceof IOException && e.getMessage() != null ? e.getMessage() : "A file could not be opened."; }
            if (told[0]) wait("", false); if (bad != null) wait(bad, true);
            if (id != 0) reply(id, out); else if (out.length() > 0) ui.post(() -> { if (ready) event("files", out); else arrived.add(out); });
        });
    }

    /* ---------- saving ---------- */
    private void saveAs(int id, String name, String mime) {
        try { Phone.Fresh f = phone.create(name, mime); int out = content.begin(f.out, f); reply(id, new JSONObject().put("id", out).put("uri", f.uri.toString()).put("where", f.folder + "/" + f.name)); }
        catch (IOException e) { fail(id, Content.why(e)); } catch (JSONException | RuntimeException e) { Log.e(TAG, "saveAs", e); fail(id, e.getMessage()); }
    }
    private void saveEnd(int id, int out, boolean good) {
        Phone.Fresh f = null;
        try { f = (Phone.Fresh) content.end(out); if (f != null && good) { phone.show(f.uri); String where = f.folder + "/" + f.name; ui.post(() -> { if (!visible) Keeper.done(this, where); }); } else if (f != null) phone.delete(f.uri); reply(id, null); }
        catch (IOException e) { if (f != null) phone.delete(f.uri); fail(id, Content.why(e)); } catch (RuntimeException e) { Log.e(TAG, "saveEnd", e); fail(id, e.getMessage()); }
    }
    /* long work: the screen stays on, and after a moment a notification keeps it going behind other apps */
    private void stay(boolean on) {
        awake = on; ui.removeCallbacks(keep); if (on) { getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); ui.postDelayed(keep, 2500); } else { getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); Keeper.stop(); }
    }
    /* asked once, at the first export */
    private void askNotes() {
        SharedPreferences p = getPreferences(MODE_PRIVATE); if (Build.VERSION.SDK_INT < 33 || p.getBoolean("notes", false) || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        p.edit().putBoolean("notes", true).apply(); requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, NOTES);
    }

    /* the picture alone. A wide video turns a phone on its side */
    @SuppressWarnings("deprecation")
    private void full(boolean on, boolean wide) {
        alone = on; if (small()) setRequestedOrientation(on && wide ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        if (Build.VERSION.SDK_INT >= 30) Newer.bars(getWindow(), !on); else getWindow().getDecorView().setSystemUiVisibility(on ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION : View.SYSTEM_UI_FLAG_VISIBLE);
    }
}
