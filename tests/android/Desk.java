package app.videopro.editor;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Stands in for a phone. It runs the Android app's own file server (android/src/.../Content.java) on a computer, so the editor
 * can be tried in a browser the way the phone's web engine gets it. What MainActivity.java does is imitated by shim.js and call().
 *   Desk <VideoPro folder> <folder for test files> <port>
 */
public final class Desk {
    static Path root, shelf; static Content content;

    public static void main(String[] a) throws IOException {
        root = Paths.get(a[0]).toAbsolutePath(); shelf = Paths.get(a[1]).toAbsolutePath(); Files.createDirectories(shelf); int port = Integer.parseInt(a[2]);
        content = new Content(new Content.Places() {
            @Override public InputStream asset(String name) throws IOException { Path p = root.resolve("web").resolve(name); if (!Files.isRegularFile(p)) throw new FileNotFoundException(name); return new FileInputStream(p.toFile()); }
            @Override public FileChannel open(String ref) throws IOException { Path p = shelf.resolve(ref.substring("content://desk/".length())); if (!Files.isRegularFile(p)) throw new FileNotFoundException(ref); return FileChannel.open(p); }
            @Override public String type(String ref) { return Content.typeOf(ref); }
        });
        HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0); s.setExecutor(Executors.newFixedThreadPool(16)); s.createContext("/", Desk::serve); s.start(); System.out.println("A stand-in phone on http://localhost:" + port + "/tests/android.html");
    }
    private static void serve(HttpExchange x) throws IOException {
        String path = x.getRequestURI().getPath(), query = x.getRequestURI().getRawQuery();
        try (HttpExchange y = x) {
            if (path.equals("/__host/call")) { say(x, call(read(x.getRequestBody()))); return; }
            if (path.equals("/__host/write")) { Matcher m = Pattern.compile("id=(\\d+)&pos=(\\d+)").matcher(query); if (!m.find()) throw new IOException("write"); say(x, content.write(Integer.parseInt(m.group(1)), (long) Double.parseDouble(m.group(2)), Base64.getDecoder().decode(read(x.getRequestBody())))); return; }
            if (path.equals("/__host/put")) { try (InputStream in = x.getRequestBody()) { Files.copy(in, shelf.resolve(name(query)), java.nio.file.StandardCopyOption.REPLACE_EXISTING); } say(x, ""); return; }
            if (path.equals("/__host/drop")) { Files.deleteIfExists(shelf.resolve(name(query))); content.closeFiles(); say(x, ""); return; }
            Content.Reply r; if (path.startsWith("/tests/")) { Path p = root.resolve(path.substring(1)); r = Files.isRegularFile(p) ? new Content.Reply(200, "OK", Content.typeOf(path), new FileInputStream(p.toFile())) : Content.Reply.text(404, "Not Found", ""); } else r = content.answer(path, query);
            send(x, r);
        } catch (RuntimeException e) { e.printStackTrace(); throw e; }
    }
    private static void send(HttpExchange x, Content.Reply r) throws IOException {
        x.getResponseHeaders().set("Content-Type", r.type + (r.type.startsWith("text/") ? "; charset=utf-8" : "")); x.getResponseHeaders().set("Cache-Control", "no-store"); x.getResponseHeaders().set("X-Content-Type-Options", "nosniff"); if (r.type.equals("text/html")) x.getResponseHeaders().set("Content-Security-Policy", Content.POLICY);
        try (InputStream in = r.body) { int n = in.available(); x.sendResponseHeaders(r.code, n == 0 ? -1 : 0); if (n > 0) try (OutputStream out = x.getResponseBody()) { byte[] b = new byte[1 << 16]; for (int k; (k = in.read(b)) > 0; ) out.write(b, 0, k); } }
    }
    private static void say(HttpExchange x, String text) throws IOException { send(x, Content.Reply.text(200, "OK", text)); }
    private static String read(InputStream in) throws IOException { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[1 << 16]; for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n); return new String(o.toByteArray(), StandardCharsets.UTF_8); }
    private static String name(String query) throws IOException { String n = java.net.URLDecoder.decode(query.substring(5), "UTF-8"); if (n.contains("/") || n.contains("..")) throw new IOException("name"); return n; }

    /* what the phone's voice makes, as far as the editor cares: a moment of silence, sound for as long as the words take
       (0.06 s a letter), and silence again */
    private static int said;
    private static void speech(Path to, int letters, double speed) throws IOException {
        int rate = 24000, a = rate / 10, b = (int) (rate * 0.06 * letters / speed), n = a + b + rate * 6 / 10; java.nio.ByteBuffer w = java.nio.ByteBuffer.allocate(44 + n * 2).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        w.put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(36 + n * 2).put("WAVEfmt ".getBytes(StandardCharsets.US_ASCII)).putInt(16).putShort((short) 1).putShort((short) 1).putInt(rate).putInt(rate * 2).putShort((short) 2).putShort((short) 16).put("data".getBytes(StandardCharsets.US_ASCII)).putInt(n * 2);
        for (int i = 0; i < n; i++) w.putShort((short) (i < a || i >= a + b ? 0 : 12000 * Math.sin(2 * Math.PI * 300 * i / rate))); Files.write(to, w.array());
    }

    /* the few words of the page this stand-in understands */
    private static String part(String json, String key) { Matcher m = Pattern.compile("\"" + key + "\":(?:\"((?:[^\"\\\\]|\\\\.)*)\"|([^,}\\]]+))").matcher(json); return m.find() ? m.group(1) != null ? m.group(1) : m.group(2) : ""; }
    private static String quote(String s) { return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""; }
    private static String about(String name) { try { String ref = "content://desk/" + name; return "{\"name\":" + quote(name) + ",\"size\":" + Files.size(shelf.resolve(name)) + ",\"type\":" + quote(Content.typeOf(name)) + ",\"url\":" + quote(Content.address(ref)) + ",\"path\":" + quote(ref) + "}"; } catch (IOException e) { throw new IllegalStateException(e); } }
    private static String call(String m) {
        int id = Integer.parseInt(m.replaceAll("^\\{\"id\":(\\d+).*", "$1")); String name = part(m, "name"), args = m.substring(m.indexOf("\"args\"") + 6), result = "null";
        try {
            switch (name) {
                case "pick": { Matcher f = Pattern.compile("\"files\":\\[([^\\]]*)\\]").matcher(args); List<String> l = new ArrayList<>(); if (f.find()) for (String n : f.group(1).split(",")) if (n.length() > 2) l.add(about(n.substring(1, n.length() - 1))); result = "[" + String.join(",", l) + "]"; break; }
                case "saveAs": { String n = part(args, "name"); Path p = shelf.resolve(n); FileChannel c = FileChannel.open(p, StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING, StandardOpenOption.WRITE); result = "{\"id\":" + content.begin(c, p) + ",\"uri\":" + quote("content://desk/" + n) + ",\"where\":" + quote("Movies/VideoPro/" + n) + "}"; break; }
                case "saveEnd": { Path p = (Path) content.end(Integer.parseInt(part(args, "id"))); if (p != null && part(args, "ok").equals("false")) Files.delete(p); break; }
                case "voices": result = "[{\"id\":\"en-us-x-aaa-local\",\"name\":\"\",\"lang\":\"en-US\"},{\"id\":\"en-us-x-bbb-local\",\"name\":\"\",\"lang\":\"en-US\"},{\"id\":\"en-gb-x-aaa-local\",\"name\":\"\",\"lang\":\"en-GB\"},{\"id\":\"ta-in-x-aaa-local\",\"name\":\"\",\"lang\":\"ta-IN\"},{\"id\":\"hi-in-x-aaa-local\",\"name\":\"\",\"lang\":\"hi-IN\"}]"; break;
                case "say": { String n = "voice-" + ++said + ".wav"; speech(shelf.resolve(n), part(args, "text").replaceAll("\\\\u....|\\\\.", "x").length(), Double.parseDouble(part(args, "speed"))); result = about(n); break; }
                case "shelf": try (Stream<Path> s = Files.list(shelf)) { result = "[" + s.map(p -> about(p.getFileName().toString())).collect(Collectors.joining(",")) + "]"; } break;
                case "open": if (part(args, "path").contains("broken")) throw new IOException("There is no app for this on the phone."); break;
                default: break;
            }
            return "{\"id\":" + id + ",\"result\":" + result + "}";
        } catch (IOException e) { return "{\"id\":" + id + ",\"error\":" + quote(Content.why(e)) + "}"; }
    }
}
