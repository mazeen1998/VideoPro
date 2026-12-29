/* VideoPro for Windows: where it starts.
     VideoPro.exe [files]              opens the editor, with these files
     VideoPro.exe --install            the installer (also when the file name contains "setup")
     VideoPro.exe --uninstall          removes it
       --quiet                         without a window, for both
       --sandbox <folder>              both, but only inside that folder (for tests)
     VideoPro.exe --data <folder>      keeps projects and settings in that folder, for example on a USB stick
     VideoPro.exe --dev                with the browser's developer tools (F12)
     VideoPro.exe --test <script.js> --out <folder> [--tests <folder>] [--pick a|b] [--seconds n]     runs a script off the screen */
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("VideoPro")]
[assembly: AssemblyDescription("VideoPro video editor")]
[assembly: AssemblyProduct("VideoPro")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyFileVersion("1.1.0.0")]

namespace VideoPro {
    static class Program {
        const string One = @"Local\VideoPro.app"; static readonly string Pipe = "VideoPro.open." + Process.GetCurrentProcess().SessionId;
        public static bool AppIsOpen() { try { Mutex m; if (!Mutex.TryOpenExisting(One, out m)) return false; m.Dispose(); return true; } catch (UnauthorizedAccessException) { return true; } }

        [STAThread] static int Main(string[] args) {
            Dictionary<string, string> o = new Dictionary<string, string>(); List<string> files = new List<string>(); string[] withValue = { "--data", "--sandbox", "--test", "--out", "--tests", "--pick", "--seconds" };
            for (int i = 0; i < args.Length; i++) { string a = args[i]; if (a.StartsWith("--")) o[a] = Array.IndexOf(withValue, a) >= 0 && i + 1 < args.Length ? args[++i] : ""; else if (File.Exists(a)) files.Add(Path.GetFullPath(a)); }
            Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
            Application.ThreadException += delegate(object s, ThreadExceptionEventArgs e) { Log.Write(e.Exception.ToString()); }; AppDomain.CurrentDomain.UnhandledException += delegate(object s, UnhandledExceptionEventArgs e) { Log.Write("STOPPED: " + e.ExceptionObject); };

            if (o.ContainsKey("--data")) Log.Folder = Path.GetFullPath(o["--data"]); if (o.ContainsKey("--sandbox")) Installer.Sandbox(Path.GetFullPath(o["--sandbox"]));
            bool remove = o.ContainsKey("--uninstall"), setup = o.ContainsKey("--install") || (!o.ContainsKey("--test") && files.Count == 0 && Path.GetFileName(Application.ExecutablePath).IndexOf("setup", StringComparison.OrdinalIgnoreCase) >= 0);
            if (remove || setup) {
                if (o.ContainsKey("--quiet")) { try { if (AppIsOpen() && !o.ContainsKey("--sandbox")) return 5; if (remove) { Installer.Remove(false); Installer.Leave(); } else Installer.Install(true, true, delegate { }); return 0; } catch (Exception e) { Log.Write(e.ToString()); return 1; } }
                SetupWindow w = new SetupWindow(remove); Application.Run(w); Installer.Leave(); if (w.OpenInstalled) Process.Start(Installer.Exe); if (!w.RunApp) return 0;
            }

            if (o.ContainsKey("--test")) {
                TestRun t = new TestRun { Script = File.ReadAllText(o["--test"]), Out = Path.GetFullPath(o["--out"]) }; Directory.CreateDirectory(t.Out); Log.Folder = t.Out; if (o.ContainsKey("--seconds")) t.Seconds = int.Parse(o["--seconds"]); if (o.ContainsKey("--pick")) t.Pick = o["--pick"].Split('|'); if (o.ContainsKey("--tests")) Content.Tests = o["--tests"];
                Application.Run(new MainWindow(files, t, false)); return t.Code;
            }

            // one window for everything: a second start hands its files to the first one
            bool first; Mutex own; try { own = new Mutex(true, One, out first); } catch (UnauthorizedAccessException) { return Above(); }
            using (Mutex m = own) {
                if (!first && Hand(files)) return 0;
                MainWindow w = new MainWindow(files, null, o.ContainsKey("--dev")); Thread l = new Thread(delegate() { Listen(w); }) { IsBackground = true }; l.Start(); Application.Run(w); if (first) m.ReleaseMutex(); return 0;
            }
        }
        static bool Hand(List<string> files) {
            try { using (NamedPipeClientStream c = new NamedPipeClientStream(".", Pipe, PipeDirection.Out)) { c.Connect(4000); int pid; if (Native.GetNamedPipeServerProcessId(c.SafePipeHandle.DangerousGetHandle(), out pid)) Native.AllowSetForegroundWindow(pid); byte[] b = Encoding.UTF8.GetBytes(string.Join("\n", files.ToArray())); c.Write(b, 0, b.Length); } return true; } catch (TimeoutException) { return false; } catch (IOException) { return false; } catch (UnauthorizedAccessException) { Above(); return true; }
        }
        /* the open window belongs to the administrator, for example when setup was started that way, and takes nothing from here */
        static int Above() { MessageBox.Show("VideoPro is already open with administrator rights. Close that window, then try again.", "VideoPro", MessageBoxButtons.OK, MessageBoxIcon.Information); return 0; }
        static void Listen(MainWindow w) {
            for (;;) try { using (NamedPipeServerStream s = new NamedPipeServerStream(Pipe, PipeDirection.In, 1)) { s.WaitForConnection(); string t; using (StreamReader r = new StreamReader(s, Encoding.UTF8)) t = r.ReadToEnd(); List<string> l = new List<string>(); foreach (string f in t.Split('\n')) if (f != "" && File.Exists(f)) l.Add(f); if (w.IsHandleCreated) w.BeginInvoke((MethodInvoker)delegate { w.Take(l); }); } }
                catch (IOException e) { Log.Write(e.Message); Thread.Sleep(1000); } catch (InvalidOperationException) { return; }
        }
    }
}
