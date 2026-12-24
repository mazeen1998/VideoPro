/* The parts of Microsoft's WebView2 interfaces that VideoPro uses, written out here so that no extra DLL has to be shipped.
   COM finds a method by its place in the list, so the order matters. Methods that aren't used are only place holders (s1, s2 ...). */
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using Microsoft.Win32;

namespace VideoPro {
    [StructLayout(LayoutKind.Sequential)] struct EvToken { public long Value; }
    [StructLayout(LayoutKind.Sequential)] struct Rect4 { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Argb { public byte A, R, G, B; }

    [ComImport, Guid("2fde08a8-1e9a-4766-8c05-95a9ceb9d1c5"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvOptions {
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetArguments();
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string v);
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetLanguage();
        void SetLanguage([MarshalAs(UnmanagedType.LPWStr)] string v);
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetTargetVersion();
        void SetTargetVersion([MarshalAs(UnmanagedType.LPWStr)] string v);
        int GetSingleSignOn();
        void SetSingleSignOn(int v);
    }

    [ComImport, Guid("b96d755e-0319-4e92-a296-23436f46a1fc"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvEnvironment {
        void CreateController(IntPtr window, IWvControllerDone done);
        IWvResponse CreateResponse(IStream content, int code, [MarshalAs(UnmanagedType.LPWStr)] string reason, [MarshalAs(UnmanagedType.LPWStr)] string headers);
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetVersion();
        void s3(); void s4();
    }

    /* ICoreWebView2Controller2: the first version's methods, then the background colour */
    [ComImport, Guid("c979903e-d4ca-4228-92eb-47ee3fa96eab"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvController2 {
        int GetVisible(); void SetVisible(int v);
        Rect4 GetBounds(); void SetBounds(Rect4 r);
        double GetZoom(); void SetZoom(double z);
        void s6(); void s7(); void s8();
        void MoveFocus(int reason);
        void s10(); void s11(); void s12(); void s13(); void s14(); void s15(); void s16(); void s17(); void s18(); void s19();
        void NotifyMoved();
        void Close();
        IWebView GetWebView();
        Argb GetBackground(); void SetBackground(Argb c);
    }
    [ComImport, Guid("4d00c0d1-9434-4eb6-8078-8697a560334f"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvController { }

    [ComImport, Guid("76eceacb-0462-4d94-ac83-423a6793775e"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWebView {
        IWvSettings6 GetSettings();
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetSource();
        void Navigate([MarshalAs(UnmanagedType.LPWStr)] string uri);
        void s3(); void s4(); void s5(); void s6(); void s7(); void s8(); void s9(); void s10(); void s11(); void s12(); void s13(); void s14(); void s15(); void s16(); void s17(); void s18(); void s19();
        void AddPermissionRequested(IWvPermissionHandler h, out EvToken t); void s21();
        void AddProcessFailed(IWvFailedHandler h, out EvToken t); void s23();
        void s24(); void s25();
        void ExecuteScript([MarshalAs(UnmanagedType.LPWStr)] string js, IWvScriptDone done);
        void CapturePreview(int format, IStream to, IWvCaptureDone done);
        void Reload();
        void PostJson([MarshalAs(UnmanagedType.LPWStr)] string json);
        void s30();
        void AddMessageReceived(IWvMessageHandler h, out EvToken t); void s32();
        void Tool([MarshalAs(UnmanagedType.LPWStr)] string method, [MarshalAs(UnmanagedType.LPWStr)] string json, [MarshalAs(UnmanagedType.IUnknown)] object done); void s34(); void s35(); void s36(); void s37(); void s38(); void s39(); void s40();
        void AddNewWindowRequested(IWvNewWindowHandler h, out EvToken t); void s42();
        void AddTitleChanged(IWvTitleHandler h, out EvToken t); void s44();
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetTitle();
        void s46(); void s47();
        void OpenDevTools();
        void s49(); void s50(); void s51();
        void AddResourceRequested(IWvResourceHandler h, out EvToken t); void s53();
        void AddResourceFilter([MarshalAs(UnmanagedType.LPWStr)] string uri, int context);
        void s55(); void s56(); void s57();
    }

    /* ICoreWebView2Settings6 with everything it inherits */
    [ComImport, Guid("11cb3acd-9bc8-43b8-83bf-f40753714f87"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvSettings6 {
        int GetScript(); void SetScript(int v);
        int GetMessages(); void SetMessages(int v);
        int GetScriptDialogs(); void SetScriptDialogs(int v);
        int GetStatusBar(); void SetStatusBar(int v);
        int GetDevTools(); void SetDevTools(int v);
        int GetContextMenus(); void SetContextMenus(int v);
        int GetHostObjects(); void SetHostObjects(int v);
        int GetZoomControl(); void SetZoomControl(int v);
        int GetErrorPage(); void SetErrorPage(int v);
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetUserAgent(); void SetUserAgent([MarshalAs(UnmanagedType.LPWStr)] string v);
        int GetBrowserKeys(); void SetBrowserKeys(int v);
        int GetPasswords(); void SetPasswords(int v);
        int GetAutofill(); void SetAutofill(int v);
        int GetPinchZoom(); void SetPinchZoom(int v);
        int GetSwipe(); void SetSwipe(int v);
    }

    /* ---------- what the page asks for ---------- */
    [ComImport, Guid("453e667f-12c7-49d4-be6d-ddbe7956f57a"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvResourceArgs { IWvRequest GetRequest(); IWvResponse GetResponse(); void SetResponse(IWvResponse r); IWvDeferral GetDeferral(); int GetContext(); }
    [ComImport, Guid("97055cd4-512c-4264-8b5f-e3f446cea6a5"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvRequest {
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetUri(); void s1();
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetMethod(); void s3();
        IStream GetContent(); void s5();
        IWvRequestHeaders GetHeaders();
    }
    [ComImport, Guid("e86cac0e-5523-465c-b536-8fb9fc8c8c60"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvRequestHeaders { [return: MarshalAs(UnmanagedType.LPWStr)] string Get([MarshalAs(UnmanagedType.LPWStr)] string name); void s1(); int Contains([MarshalAs(UnmanagedType.LPWStr)] string name); }
    [ComImport, Guid("aafcc94f-fa27-48fd-97df-830ef75aaec9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvResponse { }
    [ComImport, Guid("c10e7f7b-b585-46f0-a623-8befbf3e4ee0"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvDeferral { void Complete(); }

    /* ---------- messages from the page ---------- */
    [ComImport, Guid("0f99a40c-e962-4207-9e92-e3d542eff849"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvMessageArgs { void s0(); void s1(); [return: MarshalAs(UnmanagedType.LPWStr)] string GetText(); }
    [ComImport, Guid("06fc7ab7-c90c-4297-9389-33ca01cf6d5e"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvMessageArgs2 { void s0(); void s1(); void s2(); IWvObjects GetObjects(); }
    [ComImport, Guid("0f36fd87-4f69-4415-98da-888f89fb9a33"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvObjects { uint GetCount(); [return: MarshalAs(UnmanagedType.IUnknown)] object GetAt(uint i); }
    [ComImport, Guid("f2c19559-6bc1-4583-a757-90021be9afec"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvFile { [return: MarshalAs(UnmanagedType.LPWStr)] string GetPath(); }

    [ComImport, Guid("973ae2ef-ff18-4894-8fb2-3c758f046810"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvPermissionArgs { [return: MarshalAs(UnmanagedType.LPWStr)] string GetUri(); int GetKind(); int GetUserInitiated(); int GetState(); void SetState(int s); }
    [ComImport, Guid("34acb11c-fc37-4418-9132-f9c21d1eafb9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvNewWindowArgs { [return: MarshalAs(UnmanagedType.LPWStr)] string GetUri(); void s1(); void s2(); void SetHandled(int v); int GetHandled(); int GetUserInitiated(); }
    [ComImport, Guid("8155a9a4-1474-4a86-8cae-151b0fa6b8ca"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IWvFailedArgs { int GetKind(); }

    /* ---------- answers and events: WebView2 calls Invoke ---------- */
    [ComImport, Guid("4e8a3389-c9d8-4bd2-b6b5-124fee6cc14d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IWvEnvironmentDone { void Invoke(int code, IWvEnvironment env); }
    [ComImport, Guid("6c4819f3-c9b7-4260-8127-c9f5bde7f68c"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IWvControllerDone { void Invoke(int code, IWvController ctl); }
    [ComImport, Guid("49511172-cc67-4bca-9923-137112f4c4cc"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IWvScriptDone { void Invoke(int code, [MarshalAs(UnmanagedType.LPWStr)] string json); }
    [ComImport, Guid("697e05e9-3d8f-45fa-96f4-8ffe1ededaf5"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IWvCaptureDone { void Invoke(int code); }
    [ComImport, Guid("57213f19-00e6-49fa-8e07-898ea01ecbd2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IWvMessageHandler { void Invoke(IWebView w, IWvMessageArgs a); }
    [ComImport, Guid("ab00b74c-15f1-4646-80e8-e76341d25d71"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IWvResourceHandler { void Invoke(IWebView w, IWvResourceArgs a); }
    [ComImport, Guid("15e1c6a3-c72a-4df3-91d7-d097fbec6bfd"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IWvPermissionHandler { void Invoke(IWebView w, IWvPermissionArgs a); }
    [ComImport, Guid("d4c185fe-c81c-4989-97af-2d3fa7ab5651"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IWvNewWindowHandler { void Invoke(IWebView w, IWvNewWindowArgs a); }
    [ComImport, Guid("79e0aea4-990b-42d9-aa1d-0fcc2e5bc7f1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IWvFailedHandler { void Invoke(IWebView w, IWvFailedArgs a); }

    [ComImport, Guid("f5f2b923-953e-4042-9f95-f3a118e1afd4"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IWvTitleHandler { void Invoke(IWebView w, [MarshalAs(UnmanagedType.IUnknown)] object a); }

    /* the same as plain functions. An error must not travel back into the browser engine, so it is caught and written down here. */
    static class Call {
        public static void Safe(Action f) { try { f(); } catch (Exception e) { Log.Write(e.ToString()); } }
        public sealed class Env : IWvEnvironmentDone { readonly Action<int, IWvEnvironment> f; public Env(Action<int, IWvEnvironment> f) { this.f = f; } public void Invoke(int c, IWvEnvironment e) { Safe(delegate { f(c, e); }); } }
        public sealed class Ctl : IWvControllerDone { readonly Action<int, IWvController> f; public Ctl(Action<int, IWvController> f) { this.f = f; } public void Invoke(int c, IWvController e) { Safe(delegate { f(c, e); }); } }
        public sealed class Script : IWvScriptDone { readonly Action<int, string> f; public Script(Action<int, string> f) { this.f = f; } public void Invoke(int c, string j) { Safe(delegate { f(c, j); }); } }
        public sealed class Capture : IWvCaptureDone { readonly Action<int> f; public Capture(Action<int> f) { this.f = f; } public void Invoke(int c) { Safe(delegate { f(c); }); } }
        public sealed class Message : IWvMessageHandler { readonly Action<IWvMessageArgs> f; public Message(Action<IWvMessageArgs> f) { this.f = f; } public void Invoke(IWebView w, IWvMessageArgs a) { Safe(delegate { f(a); }); } }
        public sealed class Resource : IWvResourceHandler { readonly Action<IWvResourceArgs> f; public Resource(Action<IWvResourceArgs> f) { this.f = f; } public void Invoke(IWebView w, IWvResourceArgs a) { Safe(delegate { f(a); }); } }
        public sealed class Permission : IWvPermissionHandler { readonly Action<IWvPermissionArgs> f; public Permission(Action<IWvPermissionArgs> f) { this.f = f; } public void Invoke(IWebView w, IWvPermissionArgs a) { Safe(delegate { f(a); }); } }
        public sealed class NewWindow : IWvNewWindowHandler { readonly Action<IWvNewWindowArgs> f; public NewWindow(Action<IWvNewWindowArgs> f) { this.f = f; } public void Invoke(IWebView w, IWvNewWindowArgs a) { Safe(delegate { f(a); }); } }
        public sealed class Failed : IWvFailedHandler { readonly Action<int> f; public Failed(Action<int> f) { this.f = f; } public void Invoke(IWebView w, IWvFailedArgs a) { Safe(delegate { f(a.GetKind()); }); } }

        public sealed class Title : IWvTitleHandler { readonly Action<string> f; public Title(Action<string> f) { this.f = f; } public void Invoke(IWebView w, object a) { Safe(delegate { f(w.GetTitle()); }); } }
    }

    sealed class WvOptions : IWvOptions {
        string args, lang, target = "110.0.1587.40"; int sso;
        public WvOptions(string args) { this.args = args; }
        public string GetArguments() { return args; } public void SetArguments(string v) { args = v; }
        public string GetLanguage() { return lang; } public void SetLanguage(string v) { lang = v; }
        public string GetTargetVersion() { return target; } public void SetTargetVersion(string v) { target = v; }
        public int GetSingleSignOn() { return sso; } public void SetSingleSignOn(int v) { sso = v; }
    }

    /* finds the engine that comes with Windows and Edge, and starts it */
    static class Engine {
        [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibraryEx(string file, IntPtr reserved, uint flags);
        [DllImport("kernel32", CharSet = CharSet.Ansi, ExactSpelling = true)] static extern IntPtr GetProcAddress(IntPtr module, string name);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        delegate int Create([MarshalAs(UnmanagedType.U1)] bool checkRunning, int kind, [MarshalAs(UnmanagedType.LPWStr)] string data, [MarshalAs(UnmanagedType.Interface)] IWvOptions options, [MarshalAs(UnmanagedType.Interface)] IWvEnvironmentDone done);
        const string Client = @"EdgeUpdate\ClientState\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
        static Create create;

        static string Arch() { string a = Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE") ?? ""; return a == "AMD64" ? "x64" : a == "ARM64" ? "arm64" : "x86"; }
        static string Dll(string folder) { if (string.IsNullOrEmpty(folder)) return null; string f = Path.Combine(folder, "EBWebView", Arch(), "EmbeddedBrowserWebView.dll"); return File.Exists(f) ? f : null; }
        public static string Find() {
            foreach (string root in new[] { @"HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\Microsoft\", @"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\", @"HKEY_CURRENT_USER\Software\Microsoft\" }) {
                string f = Dll(Registry.GetValue(root + Client, "EBWebView", null) as string); if (f != null) return f;
            }
            foreach (Environment.SpecialFolder s in new[] { Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.LocalApplicationData }) {
                string dir = Path.Combine(Environment.GetFolderPath(s), @"Microsoft\EdgeWebView\Application"); if (!Directory.Exists(dir)) continue;
                Version best = null; string hit = null; foreach (string d in Directory.GetDirectories(dir)) { Version v; if (Version.TryParse(Path.GetFileName(d), out v) && (best == null || v > best) && Dll(d) != null) { best = v; hit = Dll(d); } } if (hit != null) return hit;
            }
            return null;
        }
        public static void Start(string dll, string dataFolder, string args, Action<int, IWvEnvironment> done) {
            if (create == null) {
                IntPtr m = LoadLibraryEx(dll, IntPtr.Zero, 8); if (m == IntPtr.Zero) throw new IOException("The browser engine could not be loaded (error " + Marshal.GetLastWin32Error() + ").");
                IntPtr p = GetProcAddress(m, "CreateWebViewEnvironmentWithOptionsInternal"); if (p == IntPtr.Zero) throw new IOException("This version of the browser engine is not supported. Update Microsoft Edge.");
                create = (Create)Marshal.GetDelegateForFunctionPointer(p, typeof(Create));
            }
            Marshal.ThrowExceptionForHR(create(true, 0, dataFolder, new WvOptions(args), new Call.Env(done)));
        }
    }

    /* memory and files in the shape the engine reads them */
    static class Streams {
        [DllImport("shlwapi")] static extern IStream SHCreateMemStream(byte[] data, uint size);
        public static IStream Of(byte[] b) { return SHCreateMemStream(b, (uint)b.Length); }
        public static IStream Empty() { return SHCreateMemStream(null, 0); }
        public static byte[] ReadAll(IStream s) {
            IntPtr got = Marshal.AllocCoTaskMem(4);
            try { using (MemoryStream m = new MemoryStream()) { byte[] b = new byte[1 << 20]; for (;;) { s.Read(b, b.Length, got); int n = Marshal.ReadInt32(got); if (n <= 0) break; m.Write(b, 0, n); } return m.ToArray(); } } finally { Marshal.FreeCoTaskMem(got); }
        }
    }
    /* a part of a file, read as it is needed. The file is closed at the end, and opened again if the engine goes back. */
    sealed class FilePart : IStream {
        readonly Func<Stream> open; readonly object gate = new object(); readonly long from, size; Stream f; long pos;
        public FilePart(Func<Stream> open, long from, long size) { this.open = open; this.from = from; this.size = size; }
        public void Read(byte[] b, int n, IntPtr got) { int r = 0; lock (gate) { n = (int)Math.Min(n, size - pos); if (n > 0) { if (f == null) f = open(); f.Position = from + pos; while (r < n) { int k = f.Read(b, r, n - r); if (k <= 0) break; r += k; } pos += r; } if (f != null && (pos >= size || r == 0)) { f.Dispose(); f = null; } } if (got != IntPtr.Zero) Marshal.WriteInt32(got, r); }
        public void Seek(long d, int origin, IntPtr now) { lock (gate) { pos = Math.Max(0, Math.Min(size, origin == 0 ? d : origin == 1 ? pos + d : size + d)); if (now != IntPtr.Zero) Marshal.WriteInt64(now, pos); } }
        public void Stat(out System.Runtime.InteropServices.ComTypes.STATSTG s, int flag) { s = new System.Runtime.InteropServices.ComTypes.STATSTG(); s.type = 2; s.cbSize = size; }
        static void No() { throw new COMException("Not supported", unchecked((int)0x80004001)); }
        public void Write(byte[] b, int n, IntPtr done) { No(); } public void SetSize(long n) { No(); } public void CopyTo(IStream s, long n, IntPtr r, IntPtr w) { No(); } public void Commit(int f) { } public void Revert() { No(); }
        public void LockRegion(long o, long n, int t) { No(); } public void UnlockRegion(long o, long n, int t) { No(); } public void Clone(out IStream s) { s = null; No(); }
    }
}
