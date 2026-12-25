/* Answers the page's requests without any network: the app's own files (packed inside this exe), the user's media from where
   it lies on the disk, and the file that is being exported. Everything else is refused, so nothing can leave the computer. */
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;

namespace VideoPro {
    sealed class Reply {
        public int Code = 200; public string Reason = "OK", Type = "text/plain; charset=utf-8", More = ""; public IStream Body; public long Length;
        public static Reply Text(int code, string reason, string text) { byte[] b = Encoding.UTF8.GetBytes(text ?? ""); return new Reply { Code = code, Reason = reason, Body = Streams.Of(b), Length = b.Length }; }
        public string Headers { get { return "Content-Type: " + Type + "\r\nContent-Length: " + Length + "\r\nCache-Control: no-store\r\nCross-Origin-Opener-Policy: same-origin\r\nCross-Origin-Embedder-Policy: require-corp\r\nCross-Origin-Resource-Policy: same-origin\r\nX-Content-Type-Options: nosniff" + (Type.StartsWith("text/html") ? "\r\nContent-Security-Policy: " + Content.Policy : "") + More; } }
    }

    /* a file that is being written. It gets its real name only when it is complete. */
    sealed class Output { public string Path, Part; public FileStream F; }

    static class Content {
        public const string Origin = "https://videopro.example";       // .example never belongs to anyone, so this can't be a real site
        public const string Policy = "default-src 'self' blob: data:; script-src 'self' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline' blob:; connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'none'";
        public static string Tests;                                     // only set by --tests
        static readonly object gate = new object();
        static readonly Dictionary<string, byte[]> small = new Dictionary<string, byte[]>();
        static readonly Dictionary<int, Output> outs = new Dictionary<int, Output>();
        static readonly Dictionary<int, byte[]> lent = new Dictionary<int, byte[]>();
        static ZipArchive pack; static int next;

        static readonly Dictionary<string, string> Types = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
            { ".html", "text/html; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" }, { ".mjs", "text/javascript; charset=utf-8" }, { ".css", "text/css; charset=utf-8" }, { ".json", "application/json" }, { ".wasm", "application/wasm" }, { ".svg", "image/svg+xml" },
            { ".mp4", "video/mp4" }, { ".m4v", "video/mp4" }, { ".mov", "video/quicktime" }, { ".3gp", "video/3gpp" }, { ".3g2", "video/3gpp2" }, { ".webm", "video/webm" }, { ".mkv", "video/x-matroska" }, { ".avi", "video/x-msvideo" }, { ".wmv", "video/x-ms-wmv" }, { ".mpg", "video/mpeg" }, { ".mpeg", "video/mpeg" }, { ".ts", "video/mp2t" }, { ".mts", "video/mp2t" }, { ".m2ts", "video/mp2t" }, { ".flv", "video/x-flv" },
            { ".jpg", "image/jpeg" }, { ".jpeg", "image/jpeg" }, { ".jfif", "image/jpeg" }, { ".png", "image/png" }, { ".gif", "image/gif" }, { ".webp", "image/webp" }, { ".avif", "image/avif" }, { ".bmp", "image/bmp" }, { ".heic", "image/heic" }, { ".heif", "image/heif" },
            { ".mp3", "audio/mpeg" }, { ".m4a", "audio/mp4" }, { ".m4b", "audio/mp4" }, { ".aac", "audio/aac" }, { ".wav", "audio/wav" }, { ".flac", "audio/flac" }, { ".ogg", "audio/ogg" }, { ".oga", "audio/ogg" }, { ".opus", "audio/ogg" }, { ".weba", "audio/webm" }, { ".mka", "audio/x-matroska" }, { ".wma", "audio/x-ms-wma" }
        };
        public static string TypeOf(string name) { string t; return Types.TryGetValue(Path.GetExtension(name), out t) ? t : "application/octet-stream"; }

        /* the address of a file on the disk. It holds the place itself, so projects find their files again after a restart. */
        public static string UrlOf(string path) { return Origin + "/__file/" + Convert.ToBase64String(Encoding.UTF8.GetBytes(path)).TrimEnd('=').Replace('+', '-').Replace('/', '_'); }
        static string PathOf(string code) { string s = code.Replace('-', '+').Replace('_', '/'); return Encoding.UTF8.GetString(Convert.FromBase64String(s + new string('=', (4 - s.Length % 4) % 4))); }
        public static Dictionary<string, object> Describe(string path) { return new Dictionary<string, object> { { "name", Path.GetFileName(path) }, { "size", new FileInfo(path).Length }, { "type", TypeOf(path) }, { "url", UrlOf(path) }, { "path", path } }; }

        /* a file that only exists in memory: the page fetches it once, then it is forgotten */
        public static Dictionary<string, object> Lend(string name, byte[] b) { int id; lock (lent) { if (lent.Count > 8) lent.Clear(); id = ++lentNext; lent[id] = b; } return new Dictionary<string, object> { { "name", name }, { "size", b.Length }, { "type", TypeOf(name) }, { "url", Origin + "/__lent/" + id } }; }
        static int lentNext;
        static Reply Lent(int id) { byte[] b; lock (lent) { if (!lent.TryGetValue(id, out b)) return Reply.Text(404, "Not found", ""); lent.Remove(id); } return new Reply { Type = "application/octet-stream", Body = Streams.Of(b), Length = b.Length }; }

        public static Reply Answer(string method, string uri, string range, byte[] body) {
            if (!uri.StartsWith(Origin + "/", StringComparison.Ordinal)) return Reply.Text(403, "Refused", "VideoPro does not go online");
            string path = uri.Substring(Origin.Length + 1), query = ""; int cut = path.IndexOf('#'); if (cut >= 0) path = path.Substring(0, cut); cut = path.IndexOf('?'); if (cut >= 0) { query = path.Substring(cut + 1); path = path.Substring(0, cut); } path = Uri.UnescapeDataString(path);
            try {
                if (path.StartsWith("__write/")) { string[] p = path.Split('/'); if (method != "POST" || p.Length != 3) return Reply.Text(400, "Bad request", ""); return Write(int.Parse(p[1]), long.Parse(p[2]), body); }
                if (path.StartsWith("__lent/")) return Lent(int.Parse(path.Substring(7)));
                if (path.StartsWith("__file/")) { if (query == "") return FromDisk(PathOf(path.Substring(7)), range); Reply r = FromDisk(PathOf(path.Substring(7)), "bytes=" + query); if (r.Code == 206) { r.Code = 200; r.Reason = "OK"; r.More = ""; } return r; }       // a part named in the address
                if (Tests != null && path.StartsWith("tests/")) { string f = Path.GetFullPath(Path.Combine(Tests, path.Substring(6))); return f.StartsWith(Path.GetFullPath(Tests) + "\\", StringComparison.OrdinalIgnoreCase) ? FromDisk(f, range) : Reply.Text(404, "Not found", ""); }
                return FromPack(path == "" ? "index.html" : path);
            } catch (FileNotFoundException) { return Reply.Text(404, "Not found", "The file is not there any more"); } catch (DirectoryNotFoundException) { return Reply.Text(404, "Not found", "The file is not there any more"); }
            catch (UnauthorizedAccessException) { return Reply.Text(403, "Refused", "Windows does not allow this file to be opened"); }
            catch (IOException e) { int c = Marshal.GetHRForException(e) & 0xffff; return Reply.Text(500, "Error", c == 112 || c == 39 ? "The disk is full." : e.Message); }
        }

        static Reply FromPack(string name) {
            byte[] b;
            lock (gate) {
                if (!small.TryGetValue(name, out b)) {
                    if (pack == null) { Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("web.zip"); if (s == null) return Reply.Text(500, "Error", "This copy of VideoPro is incomplete"); pack = new ZipArchive(s, ZipArchiveMode.Read); }
                    ZipArchiveEntry e = pack.GetEntry(name); if (e == null) return Reply.Text(404, "Not found", "");
                    b = new byte[e.Length]; using (Stream s = e.Open()) { int n = 0; while (n < b.Length) { int k = s.Read(b, n, b.Length - n); if (k <= 0) throw new IOException("This copy of VideoPro is damaged"); n += k; } }
                    if (b.Length < 1 << 20) small[name] = b;
                }
            }
            return new Reply { Type = TypeOf(name), Body = Streams.Of(b), Length = b.Length };
        }

        static Reply FromDisk(string path, string range) {
            long size = new FileInfo(path).Length, a = 0, z = size - 1; bool part = false; string type = TypeOf(path);
            if (range != null && range.StartsWith("bytes=") && range.IndexOf(',') < 0) {
                string[] p = range.Substring(6).Split('-'); long v; part = true;
                if (p[0] == "") { if (long.TryParse(p[1], out v)) a = Math.Max(0, size - v); } else { long.TryParse(p[0], out a); if (p.Length > 1 && long.TryParse(p[1], out v)) z = Math.Min(v, size - 1); }
                if (a >= size || a > z) { Reply no = Reply.Text(416, "Range Not Satisfiable", ""); no.More = "\r\nContent-Range: bytes */" + size; return no; }
            }
            long len = Math.Max(0, z - a + 1); IStream s;
            if (len <= 24 << 20) { byte[] b = new byte[len]; using (FileStream f = Open(path)) { f.Position = a; int n = 0; while (n < b.Length) { int k = f.Read(b, n, b.Length - n); if (k <= 0) break; n += k; } } s = Streams.Of(b); }
            else s = new FilePart(delegate { return Open(path); }, a, len);
            return new Reply { Code = part ? 206 : 200, Reason = part ? "Partial Content" : "OK", Type = type, Body = s, Length = len, More = "\r\nAccept-Ranges: bytes" + (part ? "\r\nContent-Range: bytes " + a + "-" + z + "/" + size : "") };
        }
        static FileStream Open(string path) { return new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16, FileOptions.SequentialScan); }

        /* ---------- writing ---------- */
        public static int Begin(string path) {
            string part = path + ".part"; for (int i = 2; File.Exists(part); i++) part = path + "." + i + ".part";
            Output o = new Output { Path = path, Part = part, F = new FileStream(part, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.Read, 1 << 16) }; lock (outs) { outs[++next] = o; return next; }
        }
        static Reply Write(int id, long pos, byte[] b) { Output o; lock (outs) if (!outs.TryGetValue(id, out o)) return Reply.Text(404, "Not found", "This file is not open any more"); lock (o) { o.F.Position = pos; o.F.Write(b, 0, b.Length); } return Reply.Text(200, "OK", ""); }
        public static string End(int id, bool good) {
            Output o; lock (outs) { if (!outs.TryGetValue(id, out o)) return null; outs.Remove(id); }
            lock (o) try { o.F.Dispose(); } catch (IOException) { try { o.F.Dispose(); } catch (IOException) { } File.Delete(o.Part); if (good) throw; return null; }         // the last bytes no longer fitted on the disk
            if (!good) { File.Delete(o.Part); return null; }
            try { if (File.Exists(o.Path)) { try { File.Replace(o.Part, o.Path, null, true); } catch (IOException) { File.Delete(o.Path); File.Move(o.Part, o.Path); } } else File.Move(o.Part, o.Path); return o.Path; }
            catch (IOException) { return Aside(o); } catch (UnauthorizedAccessException) { return Aside(o); }
        }
        /* the old file is open in a player, or protected: the new one gets a name of its own */
        static string Aside(Output o) {
            string d = Path.GetDirectoryName(o.Path), n = Path.GetFileNameWithoutExtension(o.Path), e = Path.GetExtension(o.Path), q; int i = 2; do q = Path.Combine(d, n + " (" + i++ + ")" + e); while (File.Exists(q)); File.Move(o.Part, q); return q;
        }
        public static bool Busy { get { lock (outs) return outs.Count > 0; } }
        public static void Abandon() { List<int> l; lock (outs) l = new List<int>(outs.Keys); foreach (int id in l) try { End(id, false); } catch (Exception e) { Log.Write(e.Message); } }
    }

    static class Log {
        public static string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VideoPro");
        public static void Write(string s) { try { Directory.CreateDirectory(Folder); string f = Path.Combine(Folder, "log.txt"); if (File.Exists(f) && new FileInfo(f).Length > 500000) File.Delete(f); File.AppendAllText(f, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + s + "\r\n"); } catch (Exception) { /* no place to write to */ } }
    }
}
