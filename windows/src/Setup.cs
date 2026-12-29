/* Installing and removing. The installer is the app itself under another file name: it copies itself to the user's own
   programs folder, so no administrator is needed and nothing has to be downloaded. */
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace VideoPro {
    static class Installer {
        public const string Version = "1.1.0";
        const string Uninstall = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoPro", OpenWith = @"Software\Classes\Applications\VideoPro.exe";
        static readonly string[] Kinds = { ".mp4", ".mov", ".m4v", ".webm", ".mkv", ".3gp" };
        static string sandbox;                                          // tests install into a folder of their own and leave the real places alone
        public static void Sandbox(string dir) { sandbox = dir; }
        static string Place(Environment.SpecialFolder f, string test) { return sandbox != null ? Path.Combine(sandbox, test) : Environment.GetFolderPath(f); }
        static string Key(string k) { return sandbox != null ? @"Software\VideoPro-Test\" + k : k; }
        public static string Folder { get { return Path.Combine(Place(Environment.SpecialFolder.LocalApplicationData, "Local"), @"Programs\VideoPro"); } }
        public static string Exe { get { return Path.Combine(Folder, "VideoPro.exe"); } }
        static string MenuLink { get { return Path.Combine(Place(Environment.SpecialFolder.Programs, "Menu"), "VideoPro.lnk"); } }
        static string DeskLink { get { return Path.Combine(Place(Environment.SpecialFolder.DesktopDirectory, "Desktop"), "VideoPro.lnk"); } }
        public static bool Installed { get { return File.Exists(Exe); } }

        public static void Install(bool desk, bool openWith, Action<double> progress) {
            Directory.CreateDirectory(Folder); string me = Application.ExecutablePath, part = Exe + ".new";
            using (FileStream a = new FileStream(me, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) using (FileStream b = new FileStream(part, FileMode.Create, FileAccess.Write)) { byte[] buf = new byte[1 << 20]; long n = 0; int k; while ((k = a.Read(buf, 0, buf.Length)) > 0) { b.Write(buf, 0, k); n += k; progress(0.95 * n / a.Length); } }
            if (File.Exists(Exe)) File.Delete(Exe); File.Move(part, Exe);
            Shortcut.Make(MenuLink, Exe, "Video editor"); if (desk) Shortcut.Make(DeskLink, Exe, "Video editor"); else if (File.Exists(DeskLink)) File.Delete(DeskLink);
            using (RegistryKey r = Registry.CurrentUser.CreateSubKey(Key(Uninstall))) {
                r.SetValue("DisplayName", "VideoPro"); r.SetValue("DisplayVersion", Version); r.SetValue("Publisher", "VideoPro"); r.SetValue("DisplayIcon", Exe); r.SetValue("InstallLocation", Folder); r.SetValue("UninstallString", "\"" + Exe + "\" --uninstall"); r.SetValue("QuietUninstallString", "\"" + Exe + "\" --uninstall --quiet");
                r.SetValue("NoModify", 1, RegistryValueKind.DWord); r.SetValue("NoRepair", 1, RegistryValueKind.DWord); r.SetValue("EstimatedSize", (int)(new FileInfo(Exe).Length / 1024), RegistryValueKind.DWord);
            }
            // VideoPro joins the "Open with" list of videos; which app opens them by default stays as it is
            Registry.CurrentUser.DeleteSubKeyTree(Key(OpenWith), false);
            if (openWith) { using (RegistryKey r = Registry.CurrentUser.CreateSubKey(Key(OpenWith))) r.SetValue("FriendlyAppName", "VideoPro"); using (RegistryKey r = Registry.CurrentUser.CreateSubKey(Key(OpenWith) + @"\shell\open\command")) r.SetValue("", "\"" + Exe + "\" \"%1\""); using (RegistryKey r = Registry.CurrentUser.CreateSubKey(Key(OpenWith) + @"\SupportedTypes")) foreach (string k in Kinds) r.SetValue(k, ""); }
            if (sandbox == null) Native.SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); progress(1);
        }
        public static void Remove(bool projects) {
            foreach (string f in new[] { MenuLink, DeskLink }) if (File.Exists(f)) File.Delete(f);
            Registry.CurrentUser.DeleteSubKeyTree(Key(Uninstall), false); Registry.CurrentUser.DeleteSubKeyTree(Key(OpenWith), false); if (sandbox != null) Registry.CurrentUser.DeleteSubKeyTree(@"Software\VideoPro-Test", false); else Native.SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
            if (projects && sandbox == null) for (int i = 0; i < 12 && Directory.Exists(Log.Folder); i++) try { Directory.Delete(Log.Folder, true); } catch (IOException) { Thread.Sleep(400); } catch (UnauthorizedAccessException) { Thread.Sleep(400); }      // the engine takes a moment to let go of its files
            // a running program can't delete itself: a hidden command does it when the window is closed, see Leave
            if (string.Equals(Application.ExecutablePath, Exe, StringComparison.OrdinalIgnoreCase)) last = true;
            else { if (File.Exists(Exe)) File.Delete(Exe); if (Directory.Exists(Folder) && Directory.GetFileSystemEntries(Folder).Length == 0) Directory.Delete(Folder); }
        }
        static volatile bool last;
        /* the very last thing the program does: tries for half a minute, once a second, until the file is free */
        public static void Leave() { if (last) Process.Start(new ProcessStartInfo("cmd.exe", "/d /c \"for /l %i in (1,1,30) do if exist \"" + Exe + "\" (ping -n 2 127.0.0.1 >nul & del /f /q \"" + Exe + "\" & rd \"" + Folder + "\")\"") { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetTempPath() }); }
    }

    /* ---------- the small window ---------- */
    static class Paint2 {
        public static readonly Color Ink = Color.FromArgb(0xf2, 0xf0, 0xea), Dim = Color.FromArgb(0xa3, 0xa0, 0x98), Panel = Color.FromArgb(0x2a, 0x2a, 0x2a), Amber = Color.FromArgb(0xf0, 0xb4, 0x66), Blue = Color.FromArgb(0x8c, 0xb8, 0xff);
        public static GraphicsPath Round(RectangleF r, float q) { GraphicsPath p = new GraphicsPath(); float d = q * 2; p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90); p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90); p.CloseFigure(); return p; }
        /* the same two slanted panels as in icon.svg */
        public static void Logo(Graphics g, RectangleF r) {
            g.SmoothingMode = SmoothingMode.AntiAlias; float k = r.Width / 32f; Matrix was = g.Transform; g.TranslateTransform(r.X, r.Y); g.ScaleTransform(k, k);
            using (GraphicsPath a = new GraphicsPath()) { a.AddLine(4.5f, 5, 18.8f, 5); a.AddLine(18.8f, 5, 12.2f, 27); a.AddLine(12.2f, 27, 4.5f, 27); a.AddArc(3, 24, 3, 3, 90, 90); a.AddArc(3, 5, 3, 3, 180, 90); a.CloseFigure(); using (Brush b = new SolidBrush(Color.FromArgb(0xff, 0xb4, 0x54))) g.FillPath(b, a); }
            using (GraphicsPath a = new GraphicsPath()) { a.AddLine(21.8f, 5, 27.5f, 5); a.AddArc(26, 5, 3, 3, 270, 90); a.AddArc(26, 24, 3, 3, 0, 90); a.AddLine(27.5f, 27, 15.2f, 27); a.CloseFigure(); using (Brush b = new SolidBrush(Color.FromArgb(0x6c, 0xb2, 0xff))) g.FillPath(b, a); }
            g.Transform = was;
        }
    }
    sealed class FlatButton : Button {
        readonly bool main; bool over; public FlatButton(string text, bool main) { Text = text; this.main = main; SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true); Cursor = Cursors.Hand; }
        protected override void OnMouseEnter(EventArgs e) { over = true; Invalidate(); base.OnMouseEnter(e); } protected override void OnMouseLeave(EventArgs e) { over = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnPaint(PaintEventArgs e) {
            Graphics g = e.Graphics; g.Clear(Parent.BackColor); g.SmoothingMode = SmoothingMode.AntiAlias; float q = Height * 0.18f; Color c = main ? Paint2.Amber : Paint2.Panel; if (over) c = ControlPaint.Light(c, 0.25f); if (!Enabled) c = Color.FromArgb(0x22, 0x22, 0x22);
            using (GraphicsPath p = Paint2.Round(new RectangleF(2, 2, Width - 4, Height - 4), q)) using (Brush b = new SolidBrush(c)) { g.FillPath(b, p); if (Focused && ShowFocusCues) using (Pen n = new Pen(Paint2.Blue, 2)) g.DrawPath(n, p); }
            TextRenderer.DrawText(g, Text, Font, ClientRectangle, !Enabled ? Paint2.Dim : main ? Color.FromArgb(0x1a, 0x15, 0x0c) : Paint2.Ink, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
        }
    }
    sealed class FlatCheck : CheckBox {
        public FlatCheck(string text, bool on) { Text = text; Checked = on; SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true); Cursor = Cursors.Hand; }
        protected override void OnPaint(PaintEventArgs e) {
            Graphics g = e.Graphics; g.Clear(Parent.BackColor); g.SmoothingMode = SmoothingMode.AntiAlias; float s = Height * 0.66f, y = (Height - s) / 2; RectangleF r = new RectangleF(2, y, s, s);
            using (GraphicsPath p = Paint2.Round(r, s * 0.24f)) { using (Brush b = new SolidBrush(Checked ? Paint2.Amber : Paint2.Panel)) g.FillPath(b, p); if (Focused && ShowFocusCues) using (Pen n = new Pen(Paint2.Blue, 2)) g.DrawPath(n, p); else if (!Checked) using (Pen n = new Pen(Color.FromArgb(0x70, 0x70, 0x70), Math.Max(1f, s * 0.05f))) g.DrawPath(n, p); }
            if (Checked) using (Pen n = new Pen(Color.FromArgb(0x1a, 0x15, 0x0c), s * 0.13f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round }) g.DrawLines(n, new[] { new PointF(r.X + s * 0.25f, y + s * 0.52f), new PointF(r.X + s * 0.43f, y + s * 0.7f), new PointF(r.X + s * 0.75f, y + s * 0.32f) });
            TextRenderer.DrawText(g, Text, Font, new Rectangle((int)(s * 1.5f) + 2, 0, Width, Height), Paint2.Ink, TextFormatFlags.VerticalCenter | TextFormatFlags.Left);
        }
    }

    sealed class SetupWindow : Form {
        readonly bool removing; readonly float k; readonly Label head, text; readonly FlatCheck one, two; readonly FlatButton go, other; double done = -1; bool finished, busy;
        public bool RunApp, OpenInstalled;
        public SetupWindow(bool removing) {
            this.removing = removing; using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) k = g.DpiX / 96f; AutoScaleMode = AutoScaleMode.None; BackColor = Color.FromArgb(0x1b, 0x1b, 0x1b); FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = false; MinimizeBox = !removing; StartPosition = FormStartPosition.CenterScreen; ClientSize = S(460, 330); DoubleBuffered = true;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { /* the plain icon will do */ }
            Font body = new Font("Segoe UI", 14 * k, GraphicsUnit.Pixel); Text = removing ? "Remove VideoPro" : "VideoPro Setup";
            head = new Label { Text = removing ? "Remove VideoPro?" : Installer.Installed ? "Update VideoPro" : "Install VideoPro", Font = new Font("Segoe UI Semibold", 25 * k, GraphicsUnit.Pixel), ForeColor = Paint2.Ink, Location = P(30, 92), Size = S(400, 40), UseMnemonic = false };
            text = new Label { Font = body, ForeColor = Paint2.Dim, Location = P(32, 134), Size = S(396, 46), UseMnemonic = false, Text = removing ? "The app and its shortcuts are removed. Your exported videos and your original files are never touched." : "Only for your account, no administrator needed. Takes about " + new FileInfo(Application.ExecutablePath).Length / 1000000 + " MB and works without internet." };
            one = new FlatCheck(removing ? "Also delete my unfinished projects" : "Put an icon on the desktop", !removing) { Font = body, Location = P(32, 188), Size = S(396, 28) }; two = new FlatCheck("Offer VideoPro under “Open with” for videos", true) { Font = body, Location = P(32, 220), Size = S(396, 28), Visible = !removing };
            go = new FlatButton(removing ? "Remove" : Installer.Installed ? "Update" : "Install", true) { Font = body, Location = P(306, 272), Size = S(124, 38) }; other = new FlatButton(removing ? "Cancel" : "Use without installing", false) { Font = body, Location = P(removing ? 172 : 118, 272), Size = S(removing ? 124 : 178, 38) };
            go.Click += delegate { Go(); }; other.Click += delegate { if (finished || removing) Close(); else { RunApp = true; Close(); } }; Controls.AddRange(new Control[] { go, other, one, two, head, text }); AcceptButton = go;
        }
        Size S(float w, float h) { return new Size((int)(w * k), (int)(h * k)); } Point P(float x, float y) { return new Point((int)(x * k), (int)(y * k)); }
        protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); Native.Dark(Handle, BackColor); }
        protected override void OnPaint(PaintEventArgs e) { base.OnPaint(e); Paint2.Logo(e.Graphics, new RectangleF(27 * k, 24 * k, 60 * k, 60 * k)); if (done >= 0) { e.Graphics.SmoothingMode = SmoothingMode.AntiAlias; RectangleF r = new RectangleF(32 * k, 200 * k, 396 * k, 6 * k); using (GraphicsPath p = Paint2.Round(r, 3 * k)) using (Brush b = new SolidBrush(Paint2.Panel)) e.Graphics.FillPath(b, p); r.Width = Math.Max(6 * k, r.Width * (float)done); using (GraphicsPath p = Paint2.Round(r, 3 * k)) using (Brush b = new SolidBrush(Paint2.Amber)) e.Graphics.FillPath(b, p); } }
        protected override void OnFormClosing(FormClosingEventArgs e) { if (busy) e.Cancel = true; base.OnFormClosing(e); }
        void Go() {
            if (finished) { OpenInstalled = !removing; Close(); return; }
            while (Program.AppIsOpen()) if (MessageBox.Show(this, "VideoPro is open. Close it, then press Retry.", Text, MessageBoxButtons.RetryCancel, MessageBoxIcon.Information) != DialogResult.Retry) return;
            bool a = one.Checked, b = two.Checked; busy = true; go.Enabled = other.Enabled = false; one.Visible = two.Visible = false; done = 0; head.Text = removing ? "Removing …" : "Installing …"; Invalidate(); double shown = 0;
            ThreadPool.QueueUserWorkItem(delegate {
                Exception bad = null; try { if (removing) Installer.Remove(a); else Installer.Install(a, b, delegate(double v) { if (v - shown > 0.01 || v >= 1) { shown = v; BeginInvoke((MethodInvoker)delegate { done = v; Invalidate(); }); } }); } catch (Exception e) { bad = e; Log.Write(e.ToString()); }
                BeginInvoke((MethodInvoker)delegate {
                    busy = false; done = -1; go.Enabled = other.Enabled = true; Invalidate();
                    if (bad != null) { head.Text = removing ? "It could not be removed" : "It could not be installed"; text.Text = bad.Message; go.Text = "Try again"; return; }
                    finished = true; head.Text = removing ? "VideoPro was removed" : "VideoPro is ready"; text.Text = removing ? "" : "You find it in the Start menu" + (a ? " and on the desktop" : "") + ". To remove it later, open Settings, Apps, Installed apps."; go.Text = removing ? "Close" : "Open VideoPro"; other.Text = "Close"; other.Visible = !removing; go.Focus();
                });
            });
        }
    }
}
