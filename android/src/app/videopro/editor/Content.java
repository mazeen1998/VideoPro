package app.videopro.editor;

import java.io.ByteArrayInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Answers the page's requests without any network: the app's own files, the photos and videos from where they lie on the phone,
 * and the file that is being exported. Everything else is refused, so nothing can leave the phone.
 * Nothing in here depends on Android; tests/android runs this same class on a computer.
 */
final class Content {
    static final String ORIGIN = "https://videopro.example";       // .example never belongs to anyone, so this can't be a real site
    static final String POLICY = "default-src 'self' blob: data:; script-src 'self' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline' blob:; connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'none'";

    /** where the files are */
    interface Places {
        InputStream asset(String name) throws IOException;         // one of the app's own files
        FileChannel open(String ref) throws IOException;           // a photo, video or sound
        String type(String ref);                                   // what it is, such as video/mp4
    }

    static final class Reply {
        final int code; final String reason, type; final InputStream body;
        Reply(int code, String reason, String type, InputStream body) { this.code = code; this.reason = reason; this.type = type; this.body = body; }
        static Reply text(int code, String reason, String text) { return new Reply(code, reason, "text/plain", new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8))); }
    }

    private static final Map<String, String> TYPES = new HashMap<>();
    static {
        String[] t = { "html text/html", "js text/javascript", "mjs text/javascript", "css text/css", "txt text/plain", "json application/json", "wasm application/wasm", "svg image/svg+xml",
            "mp4 video/mp4", "m4v video/mp4", "mov video/quicktime", "3gp video/3gpp", "3g2 video/3gpp2", "webm video/webm", "mkv video/x-matroska", "avi video/x-msvideo", "wmv video/x-ms-wmv", "mpg video/mpeg", "mpeg video/mpeg", "ts video/mp2t", "mts video/mp2t", "m2ts video/mp2t", "flv video/x-flv",
            "jpg image/jpeg", "jpeg image/jpeg", "png image/png", "gif image/gif", "webp image/webp", "avif image/avif", "bmp image/bmp", "heic image/heic", "heif image/heif",
            "mp3 audio/mpeg", "m4a audio/mp4", "m4b audio/mp4", "aac audio/aac", "wav audio/wav", "flac audio/flac", "ogg audio/ogg", "oga audio/ogg", "opus audio/ogg", "weba audio/webm", "mka audio/x-matroska" };
        for (String s : t) { int i = s.indexOf(' '); TYPES.put(s.substring(0, i), s.substring(i + 1)); }
    }
    static String typeOf(String name) { String t = TYPES.get(name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT)); return t == null ? "application/octet-stream" : t; }

    private final Places places;
    Content(Places places) { this.places = places; }

    /** the page's address for a file. It holds the place itself, so projects find their files again after a restart */
    static String address(String ref) { return "/__media/" + Base64.getUrlEncoder().withoutPadding().encodeToString(ref.getBytes(StandardCharsets.UTF_8)); }
    static String refOf(String address) { return address.startsWith("/__media/") ? new String(Base64.getUrlDecoder().decode(address.substring(9)), StandardCharsets.UTF_8) : ""; }

    /** path: "/js/main.js"; query: "0-1048575" for a part of a photo or video, or null */
    Reply answer(String path, String query) {
        try {
            if (path != null && path.startsWith("/__media/")) return media(refOf(path), query);
            String name = path == null || path.length() < 2 ? "index.html" : path.substring(1);
            if (name.contains("..") || name.startsWith("/")) return Reply.text(404, "Not Found", "");
            return new Reply(200, "OK", typeOf(name), places.asset(name));
        } catch (FileNotFoundException e) { return Reply.text(404, "Not Found", "The file is not there any more");
        } catch (SecurityException e) { return Reply.text(403, "Forbidden", "The phone no longer lets VideoPro open this file");
        } catch (IOException | IllegalArgumentException e) { return Reply.text(500, "Error", String.valueOf(e.getMessage())); }
    }

    private Reply media(String ref, String query) throws IOException {
        Open o = take(ref); long size; try { size = o.c.size(); } finally { give(o); }
        long a = 0, z = size - 1;
        if (query != null && !query.isEmpty()) { int d = query.indexOf('-'); if (d < 1) return Reply.text(400, "Bad Request", ""); a = Long.parseLong(query.substring(0, d)); z = Math.min(Long.parseLong(query.substring(d + 1)), size - 1); if (a > z) return Reply.text(416, "Range Not Satisfiable", ""); }
        return new Reply(200, "OK", places.type(ref), new Part(ref, a, z + 1));
    }

    /** a stretch of a file, read when it is asked for */
    private final class Part extends InputStream {
        private final String ref; private long at; private final long end;
        Part(String ref, long at, long end) { this.ref = ref; this.at = at; this.end = end; }
        @Override public int available() { return (int) Math.min(Integer.MAX_VALUE, end - at); }
        @Override public int read(byte[] b, int off, int len) throws IOException {
            if (len == 0) return 0; if (at >= end) return -1;
            Open o = take(ref); int n; try { n = o.c.read(ByteBuffer.wrap(b, off, (int) Math.min(len, end - at)), at); } catch (IOException e) { drop(ref, o); throw e; } finally { give(o); }
            if (n > 0) at += n; return n;
        }
        @Override public int read() throws IOException { byte[] one = new byte[1]; return read(one, 0, 1) < 1 ? -1 : one[0] & 255; }
        @Override public long skip(long n) { long k = Math.max(0, Math.min(n, end - at)); at += k; return k; }
    }

    /* files stay open for a while: a video is read in many small parts */
    private static final int KEEP = 10;
    private static final class Open { final FileChannel c; int users; Open(FileChannel c) { this.c = c; } }
    private final LinkedHashMap<String, Open> open = new LinkedHashMap<>(16, 0.75f, true);
    private Open take(String ref) throws IOException {
        synchronized (open) {
            Open o = open.get(ref); if (o == null || !o.c.isOpen()) { o = new Open(places.open(ref)); open.put(ref, o); } o.users++;
            for (Iterator<Open> i = open.values().iterator(); open.size() > KEEP && i.hasNext(); ) { Open q = i.next(); if (q.users == 0) { i.remove(); close(q.c); } }
            return o;
        }
    }
    private void give(Open o) { synchronized (open) { o.users--; } }
    private void drop(String ref, Open o) { synchronized (open) { if (open.get(ref) == o) open.remove(ref); } close(o.c); }
    private static void close(FileChannel c) { try { c.close(); } catch (IOException e) { /* it was only read */ } }
    void closeFiles() { synchronized (open) { for (Open o : open.values()) close(o.c); open.clear(); } }

    /* ---------- the file that is being exported ---------- */
    private static final class Output { final FileChannel c; final Object about; Output(FileChannel c, Object about) { this.c = c; this.about = about; } }
    private final Map<Integer, Output> outs = new HashMap<>(); private int next;
    /** about: whatever the caller wants back at the end */
    int begin(FileChannel c, Object about) { synchronized (outs) { outs.put(++next, new Output(c, about)); return next; } }
    /** empty when all went well, otherwise what to tell the person */
    String write(int id, long pos, byte[] data) {
        Output o; synchronized (outs) { o = outs.get(id); } if (o == null) return "This file is not open any more";
        try { ByteBuffer b = ByteBuffer.wrap(data); while (b.hasRemaining()) pos += o.c.write(b, pos); return ""; } catch (IOException e) { return why(e); }
    }
    static String why(IOException e) { String m = String.valueOf(e.getMessage()); return m.contains("ENOSPC") || m.contains("No space") ? "There is no room left on this phone. Delete something, or choose a smaller size." : "The file could not be written: " + m; }
    Object end(int id) throws IOException { Output o; synchronized (outs) { o = outs.remove(id); } if (o == null) return null; o.c.close(); return o.about; }
    /** gives up everything that is half written, and says what it was */
    List<Object> abandon() { List<Output> l; synchronized (outs) { l = new ArrayList<>(outs.values()); outs.clear(); } List<Object> r = new ArrayList<>(); for (Output o : l) { close(o.c); r.add(o.about); } return r; }
}
