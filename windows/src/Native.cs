/* Small things asked of Windows itself */
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

namespace VideoPro {
    static class Native {
        [DllImport("dwmapi")] static extern int DwmSetWindowAttribute(IntPtr w, int what, ref int v, int size);
        [DllImport("kernel32")] static extern uint SetThreadExecutionState(uint f);
        [DllImport("user32")] public static extern bool SetForegroundWindow(IntPtr w);
        [DllImport("user32")] public static extern bool AllowSetForegroundWindow(int pid);
        [DllImport("user32")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32")] static extern bool FlashWindowEx(ref FlashInfo f);
        [DllImport("user32")] public static extern bool ShowWindow(IntPtr w, int how);
        [DllImport("user32")] public static extern uint GetDpiForWindow(IntPtr w);
        [DllImport("user32")] public static extern bool ReleaseCapture();
        [DllImport("user32")] public static extern IntPtr SendMessage(IntPtr w, int m, IntPtr a, IntPtr b);
        [DllImport("shell32")] public static extern void SHChangeNotify(int what, uint flags, IntPtr a, IntPtr b);
        [DllImport("kernel32", SetLastError = true)] public static extern bool GetNamedPipeServerProcessId(IntPtr pipe, out int pid);
        [StructLayout(LayoutKind.Sequential)] struct FlashInfo { public int Size; public IntPtr Window; public int Flags, Count, Time; }

        /* a title bar in the colours of the app. Older versions of Windows ignore what they don't know. */
        public static void Dark(IntPtr w, Color bar) { int on = 1, c = ColorTranslator.ToWin32(bar), t = ColorTranslator.ToWin32(Color.FromArgb(0xd8, 0xd6, 0xd0)); try { if (DwmSetWindowAttribute(w, 20, ref on, 4) != 0) DwmSetWindowAttribute(w, 19, ref on, 4); DwmSetWindowAttribute(w, 35, ref c, 4); DwmSetWindowAttribute(w, 36, ref t, 4); } catch (DllNotFoundException) { } }
        /* keeps the computer from going to sleep during an export; the screen may still switch off */
        public static void Awake(bool on) { SetThreadExecutionState(on ? 0x80000001u : 0x80000000u); }
        /* the taskbar button blinks when something is finished and another window is in front */
        public static void Finished(Form f) { if (GetForegroundWindow() == f.Handle) return; FlashInfo i = new FlashInfo { Window = f.Handle, Flags = 14, Count = 3 }; i.Size = Marshal.SizeOf(i); FlashWindowEx(ref i); }
        public static float Scale(Control c) { try { uint d = GetDpiForWindow(c.Handle); if (d > 0) return d / 96f; } catch (EntryPointNotFoundException) { } using (Graphics g = c.CreateGraphics()) return g.DpiX / 96f; }
    }

    /* the green bar in the taskbar button */
    static class TaskbarBar {
        [ComImport, Guid("ea1afb91-9e28-4b86-90e9-9e9f8a5eefaf"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface ITaskbarList3 { void HrInit(); void s1(); void s2(); void s3(); void s4(); void s5(); void SetValue(IntPtr w, ulong done, ulong all); void SetState(IntPtr w, int state); }
        [ComImport, Guid("56FDF344-FD6D-11d0-958A-006097C9A090"), ClassInterface(ClassInterfaceType.None)] class TaskbarList { }
        static ITaskbarList3 bar; static bool tried;
        public static void Set(IntPtr w, double k) { try { if (!tried) { tried = true; bar = (ITaskbarList3)new TaskbarList(); bar.HrInit(); } if (bar == null) return; if (k < 0 || k > 1) bar.SetState(w, 0); else { bar.SetState(w, 2); bar.SetValue(w, (ulong)(k * 1000), 1000); } } catch (Exception) { bar = null; } }
    }

    /* shortcuts */
    static class Shortcut {
        [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IShellLink {
            void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder f, int n, IntPtr d, uint flags); void GetIDList(out IntPtr p); void SetIDList(IntPtr p); void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
            void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s); void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
            void GetHotkey(out short k); void SetHotkey(short k); void GetShowCmd(out int c); void SetShowCmd(int c); void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n, out int i); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i);
            void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, uint r); void Resolve(IntPtr w, uint flags); void SetPath([MarshalAs(UnmanagedType.LPWStr)] string f);
        }
        [ComImport, Guid("00021401-0000-0000-C000-000000000046"), ClassInterface(ClassInterfaceType.None)] class ShellLink { }
        public static void Make(string file, string target, string about) { IShellLink l = (IShellLink)new ShellLink(); l.SetPath(target); l.SetWorkingDirectory(Path.GetDirectoryName(target)); l.SetDescription(about); l.SetIconLocation(target, 0); Directory.CreateDirectory(Path.GetDirectoryName(file)); ((System.Runtime.InteropServices.ComTypes.IPersistFile)l).Save(file, true); Marshal.ReleaseComObject(l); }
    }

    /* a few remembered things, one "name=value" to a line */
    static class Settings {
        static Dictionary<string, string> d; static string File { get { return Path.Combine(Log.Folder, "window.txt"); } }
        static void Load() { if (d != null) return; d = new Dictionary<string, string>(); try { foreach (string l in System.IO.File.ReadAllLines(File)) { int i = l.IndexOf('='); if (i > 0) d[l.Substring(0, i)] = l.Substring(i + 1); } } catch (IOException) { } catch (UnauthorizedAccessException) { } }
        public static string Get(string k) { Load(); string v; return d.TryGetValue(k, out v) ? v : null; }
        public static void Set(string k, string v) { Load(); d[k] = v; try { Directory.CreateDirectory(Log.Folder); List<string> l = new List<string>(); foreach (KeyValuePair<string, string> p in d) l.Add(p.Key + "=" + p.Value); System.IO.File.WriteAllLines(File, l.ToArray()); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
    }
}
