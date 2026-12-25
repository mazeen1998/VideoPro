/* The window: shows the editor (the pages in web/) with the browser engine of Windows and gives it what a web page can't have:
   real file dialogs, files that stay where they are, exports written straight to the disk, the taskbar, full screen. */
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace VideoPro {
    /* a run without anybody watching: the window stays off the screen, a script drives the page, results go to files */
    sealed class TestRun { public string Script, Out; public string[] Pick = new string[0]; public int Seconds = 170, Code = 3; }

    sealed class MainWindow : Form {
        const string Switches = "--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --disable-features=CalculateNativeWinOcclusion --enable-features=PlatformHEVCEncoderSupport";
        public static readonly Color Back = Color.FromArgb(0x14, 0x14, 0x14);
        const string Videos = "*.mp4;*.mov;*.m4v;*.webm;*.mkv;*.3gp;*.3g2", Photos = "*.jpg;*.jpeg;*.jfif;*.png;*.webp;*.gif;*.avif;*.bmp;*.svg;*.heic;*.heif", Sounds = "*.mp3;*.m4a;*.m4b;*.aac;*.wav;*.flac;*.ogg;*.oga;*.opus;*.weba;*.mka";

        readonly TestRun test; readonly bool dev; readonly List<string> waiting = new List<string>(); readonly HashSet<string> made = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 64 };
        IWvEnvironment env; IWvController2 ctl; IWebView web; bool ready, leaving, left, full; FormWindowState before; Rectangle place; int fails; Label hint;

        public MainWindow(IEnumerable<string> files, TestRun test, bool dev) {
            this.test = test; this.dev = dev; waiting.AddRange(files); Text = "VideoPro"; BackColor = Back; StartPosition = FormStartPosition.Manual; AutoScaleMode = AutoScaleMode.None; KeyPreview = false;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { /* the plain icon will do */ }
            if (test != null) { FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; Bounds = new Rectangle(-30000, -30000, 1440, 900); System.Windows.Forms.Timer end = new System.Windows.Forms.Timer { Interval = test.Seconds * 1000 }; end.Tick += delegate { end.Stop(); File.AppendAllText(Path.Combine(test.Out, "report.txt"), "\r\nTIME IS UP after " + test.Seconds + " s\r\n"); test.Code = 2; left = true; Close(); }; end.Start(); }
            else Remembered();
            hint = new Label { Text = "", ForeColor = Color.FromArgb(0x9a, 0x97, 0x90), BackColor = Back, Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 10f) }; Controls.Add(hint);
        }
        protected override bool ShowWithoutActivation { get { return test != null; } }
        protected override CreateParams CreateParams { get { CreateParams p = base.CreateParams; if (test != null) p.ExStyle |= 0x08000080; return p; } }        // no activation, no taskbar button

        /* the place it had last time, if that is still on a screen */
        void Remembered() {
            Rectangle area = Screen.PrimaryScreen.WorkingArea; float k = 1; using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) k = g.DpiX / 96f;
            int w = (int)(1440 * k), h = (int)(900 * k); bool max = w >= area.Width * 0.92 || h >= area.Height * 0.98; if (max) { w = area.Width * 84 / 100; h = area.Height * 84 / 100; } Rectangle r = new Rectangle(area.X + (area.Width - w) / 2, area.Y + (area.Height - h) / 2, w, h);
            string[] s = (Settings.Get("place") ?? "").Split(','); int[] v = new int[5]; bool good = s.Length == 5; for (int i = 0; good && i < 5; i++) good = int.TryParse(s[i], out v[i]);
            if (good && v[2] > 300 && v[3] > 200) { Rectangle q = new Rectangle(v[0], v[1], v[2], v[3]); foreach (Screen sc in Screen.AllScreens) { Rectangle o = Rectangle.Intersect(sc.WorkingArea, q); if (o.Width > 200 && o.Height > 100) { r = q; max = v[4] == 1; break; } } }
            Bounds = r; MinimumSize = new Size((int)(400 * k), (int)(480 * k)); if (max) WindowState = FormWindowState.Maximized;
        }
        void Remember() { if (test != null || full) return; Rectangle r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds; Settings.Set("place", r.X + "," + r.Y + "," + r.Width + "," + r.Height + "," + (WindowState == FormWindowState.Maximized ? 1 : 0)); }

        /* ---------- starting the engine ---------- */
        protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); if (test == null) Native.Dark(Handle, Back); }
        protected override void OnShown(EventArgs e) { base.OnShown(e); if (test != null) { float k = Native.Scale(this); Bounds = new Rectangle(-30000, -30000, (int)(1440 * k), (int)(900 * k)); } StartEngine(); }
        void StartEngine() {
            string dll = Engine.Find(); if (dll == null) { NoEngine(); return; } string data = Path.Combine(test != null ? test.Out : Log.Folder, "Data"); Directory.CreateDirectory(data);
            try { Engine.Start(dll, data, Switches, delegate(int code, IWvEnvironment e) { if (code != 0 || e == null) { Broken("The browser engine did not start (0x" + code.ToString("x8") + ")."); return; } env = e; env.CreateController(Handle, new Call.Ctl(HaveController)); }); } catch (Exception e) { Log.Write(e.ToString()); Broken(e.Message); }
        }
        void NoEngine() {
            if (test != null) { Broken("no engine"); return; }
            if (MessageBox.Show(this, "VideoPro needs the Microsoft Edge WebView2 Runtime, a free part of Windows that is missing on this PC.\n\nOpen Microsoft’s download page?", "VideoPro", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes) Open("https://developer.microsoft.com/microsoft-edge/webview2/#download-section"); left = true; Close();
        }
        void Broken(string why) { Log.Write(why); if (test != null) { File.AppendAllText(Path.Combine(test.Out, "report.txt"), "BROKEN: " + why + "\r\n"); test.Code = 4; } else MessageBox.Show(this, "VideoPro could not start.\n\n" + why, "VideoPro", MessageBoxButtons.OK, MessageBoxIcon.Error); left = true; Close(); }

        void HaveController(int code, IWvController c) {
            if (code != 0 || c == null) { Broken("The browser window could not be made (0x" + code.ToString("x8") + ")."); return; }
            if (IsDisposed) return; ctl = (IWvController2)c; ctl.SetBackground(new Argb { A = 255, R = Back.R, G = Back.G, B = Back.B }); web = ctl.GetWebView(); Fit(); EvToken t;
            IWvSettings6 s = web.GetSettings(); s.SetStatusBar(0); s.SetContextMenus(0); s.SetZoomControl(0); s.SetErrorPage(0); s.SetHostObjects(0); s.SetDevTools(dev ? 1 : 0); s.SetBrowserKeys(dev ? 1 : 0); s.SetPasswords(0); s.SetAutofill(0); s.SetPinchZoom(0); s.SetSwipe(0);
            web.AddResourceRequested(new Call.Resource(Requested), out t); web.AddResourceFilter("*", 0);
            web.AddMessageReceived(new Call.Message(Message), out t); web.AddTitleChanged(new Call.Title(delegate(string v) { Text = string.IsNullOrEmpty(v) ? "VideoPro" : v; }), out t);
            web.AddPermissionRequested(new Call.Permission(delegate(IWvPermissionArgs a) { int k = a.GetKind(); a.SetState(a.GetUri().StartsWith(Content.Origin) && (k == 1 || k == 6 || k == 9 || k == 10) ? 1 : 2); }), out t);      // microphone, pasting, playing sound, fonts; nothing else
            web.AddNewWindowRequested(new Call.NewWindow(delegate(IWvNewWindowArgs a) { a.SetHandled(1); string u = a.GetUri(); if (u.StartsWith("https://") && !u.StartsWith(Content.Origin)) Open(u); }), out t);
            web.AddProcessFailed(new Call.Failed(Failed), out t);
            hint.Visible = false; web.Navigate(Content.Origin + "/" + (test != null && Content.Tests != null ? "tests/app.html?real=1" : "")); if (test == null) ctl.MoveFocus(0);
        }
        void Failed(int kind) {
            Log.Write("Engine process ended, kind " + kind); if (test != null) File.AppendAllText(Path.Combine(test.Out, "report.txt"), "PROCESS FAILED, kind " + kind + "\r\n"); if (kind > 1) return;      // graphics and helper processes come back by themselves
            Content.Abandon(); Native.Awake(false); TaskbarBar.Set(Handle, -1); ready = false; if (++fails > 3) { Broken("The browser engine keeps stopping."); return; }
            BeginInvoke((MethodInvoker)delegate { if (kind == 1) web.Reload(); else { web = null; ctl = null; StartEngine(); } });
        }

        /* ---------- requests ---------- */
        void Requested(IWvResourceArgs a) {
            IWvRequest r = a.GetRequest(); string uri = r.GetUri(), method = r.GetMethod(), range = null; if (uri.StartsWith("blob:") || uri.StartsWith("data:")) return;
            IWvRequestHeaders h = r.GetHeaders(); if (h.Contains("Range") != 0) range = h.Get("Range"); byte[] body = new byte[0]; if (method == "POST" && uri.StartsWith(Content.Origin)) { IStream s = r.GetContent(); if (s != null) { body = Streams.ReadAll(s); Marshal.ReleaseComObject(s); } }
            IWvDeferral d = a.GetDeferral();
            ThreadPool.QueueUserWorkItem(delegate {
                Reply y; try { y = Content.Answer(method, uri, range, body); } catch (Exception e) { Log.Write(e.ToString()); y = Reply.Text(500, "Error", e.Message); }
                try { BeginInvoke((MethodInvoker)delegate { Call.Safe(delegate { IWvResponse q = env.CreateResponse(y.Body, y.Code, y.Reason, y.Headers); a.SetResponse(q); d.Complete(); Marshal.ReleaseComObject(q); Marshal.ReleaseComObject(d); if (!(y.Body is FilePart)) Marshal.ReleaseComObject(y.Body); Marshal.ReleaseComObject(h); Marshal.ReleaseComObject(r); Marshal.ReleaseComObject(a); }); }); } catch (InvalidOperationException) { /* the window has just been closed */ }
            });
        }

        /* ---------- messages: { id, name, args }, answered with { id, result } or { id, error } ---------- */
        void Message(IWvMessageArgs a) {
            string text = a.GetText(); Dictionary<string, object> m = json.Deserialize<Dictionary<string, object>>(text); int id = Convert.ToInt32(m["id"]); string name = (string)m["name"]; Dictionary<string, object> v = m.ContainsKey("args") ? m["args"] as Dictionary<string, object> : null; if (v == null) v = new Dictionary<string, object>();
            List<string> dropped = null; if (name == "dropped") { dropped = new List<string>(); IWvObjects o = ((IWvMessageArgs2)a).GetObjects(); for (uint i = 0; o != null && i < o.GetCount(); i++) { IWvFile f = o.GetAt(i) as IWvFile; if (f != null) dropped.Add(f.GetPath()); } }
            // a dialog must not be opened from inside the engine's own call, so everything is answered right after it
            if (name == "voices") { Speaker.Run(Speaker.Voices, delegate(object r, Exception e) { Later(id, name, r, e); }); return; }
            if (name == "say") {
                string words = Str(v, "text"), voice = Str(v, "voice"); double speed = Convert.ToDouble(v["speed"]); int mine = hushes;
                Speaker.Run(delegate { byte[] wav = mine != hushes ? null : Speaker.Say(words, voice, speed, delegate { return mine != hushes || left; }); return wav == null ? null : Content.Lend("Voice.wav", wav); }, delegate(object r, Exception e) { Later(id, name, r, e); }); return;
            }
            BeginInvoke((MethodInvoker)delegate { object r = null; Exception bad = null; try { r = Do(name, v, dropped); } catch (Exception e) { bad = e; } Answer(id, name, r, bad); });
        }
        volatile int hushes;
        void Answer(int id, string name, object r, Exception bad) { if (bad != null) Log.Write(name + ": " + bad); if (id > 0) Send(bad == null ? new Dictionary<string, object> { { "id", id }, { "result", r } } : new Dictionary<string, object> { { "id", id }, { "error", Plain(bad) } }); }
        /* the same from another thread */
        void Later(int id, string name, object r, Exception bad) { try { BeginInvoke((MethodInvoker)delegate { Answer(id, name, r, bad); }); } catch (InvalidOperationException) { /* the window has just been closed */ } }
        void Send(object o) { if (web != null && !left) web.PostJson(json.Serialize(o)); }
        void Event(string name, object data) { Send(new Dictionary<string, object> { { "event", name }, { "data", data } }); }
        static string Plain(Exception e) { if (e is UnauthorizedAccessException) return "Windows does not let VideoPro write there. Choose another folder. If it happens everywhere, look at “Controlled folder access” in Windows Security."; int c = Marshal.GetHRForException(e) & 0xffff; return e is IOException && (c == 112 || c == 39) ? "The disk is full." : e.Message; }
        static string Str(Dictionary<string, object> v, string k) { object o; return v.TryGetValue(k, out o) && o != null ? o.ToString() : ""; }
        static bool Yes(Dictionary<string, object> v, string k) { object o; return v.TryGetValue(k, out o) && o is bool && (bool)o; }

        object Do(string name, Dictionary<string, object> v, List<string> dropped) {
            switch (name) {
                case "ready": ready = true; if (test != null && test.Script != null) { string js = test.Script; test.Script = null; web.ExecuteScript(js, new Call.Script(delegate { })); } if (waiting.Count > 0) { List<string> l = new List<string>(waiting); waiting.Clear(); OpenFiles(l); } return true;
                case "pick": return Pick(Yes(v, "multiple"), Str(v, "what"));
                case "dropped": return List(dropped);
                case "saveAs": return SaveAs(Str(v, "name"), Str(v, "ext"), Str(v, "label"));
                case "saveEnd": { bool good = Yes(v, "ok"); string p = Content.End(Convert.ToInt32(v["id"]), good); TaskbarBar.Set(Handle, -1); if (p != null) { made.Add(p); if (test == null) Native.Finished(this); } return p; }
                case "progress": TaskbarBar.Set(Handle, Convert.ToDouble(v["k"])); return true;
                case "awake": Native.Awake(Yes(v, "on")); return true;
                case "hush": hushes++; return true;
                case "moreVoices": if (test == null) Process.Start("ms-settings:speech"); return true;
                case "full": FullScreen(Yes(v, "on")); return true;
                case "reveal": { string p = Mine(v); Process.Start("explorer.exe", "/select,\"" + p + "\""); return true; }
                case "open": Process.Start(Mine(v)); return true;
                case "closed": left = true; Close(); return true;
                case "report": if (test == null) break; File.AppendAllText(Path.Combine(test.Out, "report.txt"), Str(v, "text") + "\r\n"); return true;
                case "shot": if (test == null) break; Shot(Path.Combine(test.Out, Path.GetFileName(Str(v, "name")))); return true;
                case "size": if (test == null) break; { float k = Native.Scale(this); Bounds = new Rectangle(-30000, -30000, (int)(Convert.ToInt32(v["w"]) * k), (int)(Convert.ToInt32(v["h"]) * k)); } return true;
                case "tools": if (test == null) break; web.Tool(Str(v, "method"), json.Serialize(v["args"]), null); return true;      // real mouse and key presses, for the checks
                case "quit": if (test == null) break; test.Code = Convert.ToInt32(v["code"]); left = !Yes(v, "soft"); Close(); return true;
            }
            throw new InvalidOperationException("Unknown request: " + name);
        }
        /* only files made here can be opened from the page */
        string Mine(Dictionary<string, object> v) { string p = Str(v, "path"); if (!made.Contains(p)) throw new InvalidOperationException("This file was not made in this session"); if (!File.Exists(p)) throw new FileNotFoundException("The file is not there any more"); return p; }
        object List(IEnumerable<string> files) {
            ArrayList l = new ArrayList(); string why = null;
            foreach (string f in files) if (File.Exists(f)) l.Add(Content.Describe(f)); else why = f.Length >= 260 ? "A file lies too deep in folders for Windows to open it. Move it to a folder with a shorter path, then try again." : Directory.Exists(f) ? "A folder can’t be opened. Choose the files inside it." : "“" + Path.GetFileName(f) + "” could not be found.";
            if (why != null) Event("wait", new Dictionary<string, object> { { "text", why }, { "bad", true } }); return l;
        }
        void OpenFiles(List<string> files) { object l = List(files); if (((ArrayList)l).Count > 0) Event("files", l); }
        static void Open(string url) { try { Process.Start(url); } catch (Exception e) { Log.Write(e.Message); } }

        object Pick(bool many, string what) {
            if (test != null) return List(test.Pick);
            string all = "All files|*.*", v = "Videos|" + Videos, p = "Photos|" + Photos, s = "Music and sound|" + Sounds + ";*.mp4;*.mov;*.webm";
            string f = what == "video" ? v : what == "image" ? p : what == "audio" ? s : what == "visual" ? "Videos and photos|" + Videos + ";" + Photos + "|" + v + "|" + p : "Videos, photos and music|" + Videos + ";" + Photos + ";" + Sounds + "|" + v + "|" + p + "|" + s;
            using (OpenFileDialog d = new OpenFileDialog { Multiselect = many, Filter = f + "|" + all, Title = what == "audio" ? "Choose music or sound" : "Choose files", RestoreDirectory = true, CheckFileExists = true }) return d.ShowDialog(this) == DialogResult.OK ? List(d.FileNames) : new ArrayList();
        }
        object SaveAs(string name, string ext, string label) {
            string path; if (test != null) path = Path.Combine(test.Out, name);
            else {
                Environment.SpecialFolder home = ext == "png" || ext == "jpg" ? Environment.SpecialFolder.MyPictures : ext == "m4a" || ext == "wav" ? Environment.SpecialFolder.MyMusic : ext == "mp4" || ext == "gif" ? Environment.SpecialFolder.MyVideos : Environment.SpecialFolder.MyDocuments; string last = Settings.Get("save." + home), dir = last != null && Directory.Exists(last) ? last : Environment.GetFolderPath(home);
                using (SaveFileDialog d = new SaveFileDialog { FileName = name, Filter = label + "|*." + ext, DefaultExt = ext, AddExtension = true, OverwritePrompt = true, InitialDirectory = dir, RestoreDirectory = true, Title = "Save " + label }) { if (d.ShowDialog(this) != DialogResult.OK) return null; path = d.FileName; }
                Settings.Set("save." + home, Path.GetDirectoryName(path));
            }
            return new Dictionary<string, object> { { "id", Content.Begin(path) }, { "path", path } };
        }
        void Shot(string file) { IStream s = Streams.Empty(); web.CapturePreview(0, s, new Call.Capture(delegate(int code) { if (code == 0) { s.Seek(0, 0, IntPtr.Zero); File.WriteAllBytes(file, Streams.ReadAll(s)); } else Log.Write("shot failed 0x" + code.ToString("x8")); Event("shot", code == 0); })); }

        /* files from a second start of the app, or from "Open with" */
        public void Take(List<string> files) { if (WindowState == FormWindowState.Minimized) Native.ShowWindow(Handle, 9); Activate(); Native.SetForegroundWindow(Handle); if (ready) OpenFiles(files); else waiting.AddRange(files); }

        /* ---------- the window ---------- */
        void Fit() { if (ctl != null && WindowState != FormWindowState.Minimized) ctl.SetBounds(new Rect4 { Left = 0, Top = 0, Right = ClientSize.Width, Bottom = ClientSize.Height }); }
        protected override void OnResize(EventArgs e) { base.OnResize(e); Fit(); }
        protected override void OnMove(EventArgs e) { base.OnMove(e); if (ctl != null) ctl.NotifyMoved(); }
        protected override void OnActivated(EventArgs e) { base.OnActivated(e); if (ctl != null && test == null) try { ctl.MoveFocus(0); } catch (COMException) { /* not visible yet */ } }
        void FullScreen(bool on) {
            if (on == full) return;
            if (on) { before = WindowState; place = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds; Rectangle screen = Screen.FromControl(this).Bounds; if (test != null) screen.Location = place.Location; full = true; if (WindowState != FormWindowState.Normal) WindowState = FormWindowState.Normal; FormBorderStyle = FormBorderStyle.None; Bounds = screen; }
            else { FormBorderStyle = test != null ? FormBorderStyle.None : FormBorderStyle.Sizable; Bounds = place; WindowState = before; full = false; if (test == null) Native.Dark(Handle, Back); }
        }
        protected override void WndProc(ref System.Windows.Forms.Message m) {
            if (m.Msg == 0x02E0 && test == null && !full) { float k = (m.WParam.ToInt64() & 0xffff) / 96f; MinimumSize = new Size((int)(400 * k), (int)(480 * k)); Rect4 r = (Rect4)Marshal.PtrToStructure(m.LParam, typeof(Rect4)); Bounds = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom); }       // moved to a screen with another scale
            base.WndProc(ref m);
        }
        protected override void OnFormClosing(FormClosingEventArgs e) {
            base.OnFormClosing(e); if (e.Cancel) return; Remember();
            if (left || web == null || !ready || e.CloseReason == CloseReason.WindowsShutDown) { Content.Abandon(); return; }
            e.Cancel = true; if (leaving) return;
            if (Content.Busy && MessageBox.Show(this, "A file is still being exported. Close VideoPro and throw the unfinished file away?", "VideoPro", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
            leaving = true; Event("closing", null); System.Windows.Forms.Timer t = new System.Windows.Forms.Timer { Interval = 5000 }; t.Tick += delegate { t.Stop(); left = true; Close(); }; t.Start();      // the page saves the project and then answers "closed"
        }
        protected override void OnFormClosed(FormClosedEventArgs e) { Native.Awake(false); if (ctl != null) Call.Safe(delegate { ctl.Close(); }); base.OnFormClosed(e); }
    }
}
