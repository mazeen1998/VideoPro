package app.videopro.editor;

import android.content.Context;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Reads text aloud into a sound file, with the voices of the phone. Only voices that work without the internet are offered, so the words stay on the phone. */
final class Speaker extends UtteranceProgressListener {
    /** f is the finished file. Without a file, bad says why; both are null when it was stopped */
    interface Heard { void done(File f, String bad); }
    private static final class Job { final File file; final Heard heard; Job(File file, Heard heard) { this.file = file; this.heard = heard; } }
    private static final int NONE = 0, STARTING = 1, READY = 2;
    private static final String MISSING = "This phone can’t read text aloud. Install “Speech Recognition & Synthesis” by Google from the Play Store.";

    private final Context app; private final Handler ui = new Handler(Looper.getMainLooper());
    private final List<Runnable> waiting = new ArrayList<>();           // what to do once the engine has answered; only touched on the main thread
    private final Map<String, Job> jobs = new HashMap<>(); private final Map<String, Voice> known = new HashMap<>();
    private volatile TextToSpeech engine; private volatile int state = NONE; private int next;

    Speaker(Context c) { app = c; }

    /** starts the phone's speech engine if need be, then runs r on the main thread. Call it from there */
    void ready(Runnable r) {
        if (state == READY) { r.run(); return; } waiting.add(r); if (state == STARTING) return; state = STARTING;
        engine = new TextToSpeech(app, code -> ui.post(() -> {
            TextToSpeech e = engine; if (state != STARTING || e == null) return; if (code == TextToSpeech.SUCCESS) { e.setOnUtteranceProgressListener(this); state = READY; } else { e.shutdown(); engine = null; state = NONE; }
            List<Runnable> l = new ArrayList<>(waiting); waiting.clear(); for (Runnable q : l) q.run();
        }));
    }
    /** the voices that are on the phone: the best of each language first */
    JSONArray voices() throws JSONException {
        JSONArray out = new JSONArray(); TextToSpeech e = engine; if (state != READY || e == null) return out; Set<Voice> all = null; try { all = e.getVoices(); } catch (RuntimeException x) { /* some engines have none to show */ } if (all == null) return out;
        List<Voice> l = new ArrayList<>(); for (Voice v : all) if (v != null && v.getLocale() != null && !v.isNetworkConnectionRequired() && (v.getFeatures() == null || !v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED))) l.add(v);
        l.sort((a, b) -> a.getQuality() != b.getQuality() ? b.getQuality() - a.getQuality() : a.getName().compareTo(b.getName())); synchronized (jobs) { known.clear(); for (Voice v : l) known.put(v.getName(), v); }
        for (Voice v : l) out.put(new JSONObject().put("id", v.getName()).put("name", "").put("lang", v.getLocale().toLanguageTag())); return out;
    }
    /** speed: 1 is normal. heard is called on the main thread */
    void say(String text, String voice, float speed, File to, Heard heard) {
        TextToSpeech e = engine; if (state != READY || e == null) { ui.post(() -> heard.done(null, MISSING)); return; }
        String id, bad = null; Voice v; synchronized (jobs) { v = known.get(voice); id = "say" + ++next; jobs.put(id, new Job(to, heard)); }
        // the engine keeps one voice at a time, and the page asks for one text after the other
        if (v == null || e.setVoice(v) != TextToSpeech.SUCCESS) bad = "This voice is not on the phone any more. Choose another one."; else if (text.length() > TextToSpeech.getMaxSpeechInputLength()) bad = "This text is too long to read in one go."; else { e.setSpeechRate(speed); if (e.synthesizeToFile(text, new Bundle(), to, id) != TextToSpeech.SUCCESS) bad = "The voice could not start."; }
        if (bad != null) end(id, bad);
    }
    void hush() { TextToSpeech e = engine; if (e != null && state == READY) e.stop(); List<String> l; synchronized (jobs) { l = new ArrayList<>(jobs.keySet()); } for (String id : l) end(id, ""); }
    void close() { hush(); TextToSpeech e = engine; engine = null; state = NONE; if (e != null) e.shutdown(); }

    /* bad: null when it worked, empty when it was stopped */
    private void end(String id, String bad) {
        Job j; synchronized (jobs) { j = jobs.remove(id); } if (j == null) return;
        if (bad == null && j.file.length() < 100) bad = "This voice can’t say that. Try another one."; String why = bad; if (why != null && j.file.exists() && !j.file.delete()) j.file.deleteOnExit(); ui.post(() -> j.heard.done(why == null ? j.file : null, why == null || why.isEmpty() ? null : why));
    }
    @Override public void onStart(String id) { }
    @Override public void onDone(String id) { end(id, null); }
    @Override public void onStop(String id, boolean interrupted) { end(id, ""); }
    @SuppressWarnings("deprecation") @Override public void onError(String id) { end(id, "The voice stopped before it was done. Try another one."); }
    @Override public void onError(String id, int code) { end(id, code == TextToSpeech.ERROR_NOT_INSTALLED_YET ? "This voice is still being downloaded by the phone." : "The voice stopped before it was done. Try another one."); }
}
