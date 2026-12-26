using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace MuseWE {
    internal static class Program {
        static readonly StreamWriter Output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
        internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 };
        internal static void Send(object obj) { Output.WriteLine(Json.Serialize(obj)); }
        internal static void Forward(string json) { Output.WriteLine(json); }

        [STAThread] static int Main(string[] args) {
            try {
                if (args.Length != 3) return 2;
                var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
                var overlay = new Overlay(args[0], args[1], args[2]);
                app.DispatcherUnhandledException += (s, e) => {
                    e.Handled = true;
                    Send(new { type = "fatal", error = e.Exception.GetBaseException().Message });
                    app.Shutdown(1);
                };
                app.MainWindow = overlay;
                return app.Run(overlay);
            } catch (Exception ex) {
                Send(new { type = "fatal", error = ex.GetBaseException().Message });
                return 1;
            }
        }
    }

    // The renderer belongs to this process. It never attaches to Muse's WebView.
    internal sealed partial class Overlay : Window {
        const string PageUrl = "https://musewe.invalid/index.html";
        readonly WebView2CompositionControl view;
        readonly string profile;
        readonly Process target;
        readonly DispatcherTimer timer = new DispatcherTimer();
        readonly Stopwatch clock = Stopwatch.StartNew();
        readonly bool testing;
        readonly Window demo;
        CoreWebView2 web;
        IntPtr hwnd, muse;
        bool ready, closing, visible, interactive, active, modal, dragging, pointer;
        double[] hitBox;
        long lastWindowCheck = -1000;
        int lastX = -1, lastY = -1;
        string conflicts = "";

        internal Overlay(string pid, string path, string dataDir) {
            profile = Path.Combine(dataDir, "Renderer");
            if (pid == "preview" || pid == "test") {
                testing = pid == "test";
                target = Process.GetCurrentProcess();
                demo = new Window {
                    Title = "MuseWE 预览", Background = new SolidColorBrush(Color.FromRgb(25, 28, 35)),
                    Width = 1000, Height = 700, WindowStartupLocation = WindowStartupLocation.CenterScreen,
                    ShowActivated = !testing, ShowInTaskbar = !testing
                };
                demo.Closed += (s,e) => { if (!closing) Close(); };
                demo.Show();
                muse = new WindowInteropHelper(demo).Handle;
            } else {
                target = Desktop.FindMuse(int.Parse(pid), path);
            }
            Title = "MuseWE";
            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.NoResize;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ShowInTaskbar = ShowActivated = false;
            Width = 800; Height = 600;
            Opacity = 0;
            view = new WebView2CompositionControl { DefaultBackgroundColor = System.Drawing.Color.Transparent };
            Content = view;
            SourceInitialized += (s,e) => {
                hwnd = new WindowInteropHelper(this).Handle;
                HwndSource.FromHwnd(hwnd).AddHook(WindowProc);
                Desktop.Input(hwnd, false);
            };
            Loaded += Start;
            timer.Tick += (s,e) => SyncWindow();
            Closed += (s,e) => {
                closing = true;
                timer.Stop();
                if (active) Desktop.HotKeys(hwnd, false);
                view.Dispose();
                target.Dispose();
                if (demo != null && demo.IsVisible) demo.Close();
            };
        }

        async void Start(object sender, RoutedEventArgs args) {
            Loaded -= Start;
            var reader = new System.Threading.Thread(ReadInput) { IsBackground = true };
            reader.Start();
            timer.Interval = TimeSpan.FromMilliseconds(50);
            timer.Start();
            SyncWindow();
            var env = await CoreWebView2Environment.CreateAsync(null, profile);
            if (closing) return;
            await view.EnsureCoreWebView2Async(env);
            if (closing) return;
            web = view.CoreWebView2;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.Settings.AreBrowserAcceleratorKeysEnabled = false;
            web.Settings.AreHostObjectsAllowed = false;
            web.Settings.IsZoomControlEnabled = false;
            web.Settings.IsStatusBarEnabled = false;
            web.Settings.IsWebMessageEnabled = true;
            web.SetVirtualHostNameToFolderMapping("musewe.invalid",
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web"), CoreWebView2HostResourceAccessKind.Deny);
            web.NavigationStarting += (s, e) => { e.Cancel = e.Uri != PageUrl || ready; };
            web.FrameNavigationStarting += (s, e) => { e.Cancel = e.Uri != "about:srcdoc" && e.Uri != "about:blank"; };
            web.NewWindowRequested += (s, e) => { e.Handled = true; };
            web.PermissionRequested += (s, e) => { e.State = CoreWebView2PermissionState.Deny; };
            web.DownloadStarting += (s, e) => { e.Cancel = true; };
            web.ProcessFailed += (s,e) => {
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                    e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) {
                    Fail("壁纸渲染进程意外退出。");
                }
            };
            web.NavigationCompleted += (s, e) => {
                if (!ready && !e.IsSuccess) Fail("设置页加载失败 " + e.WebErrorStatus);
            };
            web.WebMessageReceived += Receive;
            web.Navigate(PageUrl);
        }

        void Fail(string reason) {
            if (closing) return;
            Program.Send(new { type = "fatal", error = reason });
            Close();
        }

        void ReadInput() {
            try {
                using (var input = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8)) {
                    for (;;) {
                        var line = input.ReadLine();
                        if (line == null) break;
                        Dispatcher.Invoke(new Action(() => FromNode(line)));
                    }
                }
            } catch (Exception) { /* Parent disconnected. */ }
            if (!closing) Dispatcher.BeginInvoke(new Action(Close));
        }

        // JSON control messages use the private parent/child stdio streams, never a network port.
        sealed class Envelope {
            public string type { get; set; }
            public string file { get; set; }
            public string action { get; set; }
            public string method { get; set; }
            public int id { get; set; }
            public bool modal { get; set; }
            public bool dragging { get; set; }
            public bool pointer { get; set; }
            public double[] box { get; set; }
        }

        void FromNode(string line) {
            if (closing) return;
            var msg = Program.Json.Deserialize<Envelope>(line);
            if (msg.type == "quit") { Close(); return; }
            if (web == null || web.Source != PageUrl) return;
            if (msg.type == "test" && testing) { RunTest(msg.action); return; }
            if (msg.type == "command") { Command(msg.action); return; }
            if (String.IsNullOrEmpty(msg.file)) { web.PostWebMessageAsJson(line); return; }
            try {
                var handle = web.Environment.CreateWebFileSystemFileHandle(msg.file, CoreWebView2FileSystemHandlePermission.ReadOnly);
                web.PostWebMessageAsJson(line, new System.Collections.Generic.List<object> { handle });
            } catch (Exception ex) {
                Post(new { type = "reply", id = msg.id, ok = false, error = ex.Message });
            }
        }

        void Post(object obj) {
            if (!closing && web != null && web.Source == PageUrl) web.PostWebMessageAsJson(Program.Json.Serialize(obj));
        }
    }
}
