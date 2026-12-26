using System;
using System.Windows;
using System.Windows.Interop;
using Microsoft.Web.WebView2.Core;
using Forms = System.Windows.Forms;

namespace MuseWE {
    internal sealed partial class Overlay {
        IntPtr WindowProc(IntPtr w, int message, IntPtr param, IntPtr unused, ref bool handled) {
            int key = unchecked((int)param.ToInt64());
            if (message == Desktop.HotKey && active && key >= 1 && key <= Desktop.Actions.Length) {
                var foreground = Desktop.GetForegroundWindow();
                if (foreground == muse || foreground == hwnd) Command(Desktop.Actions[key - 1]);
                handled = true;
            }
            return IntPtr.Zero;
        }

        void Command(string action) {
            Post(new { type = "command", action = action });
        }

        void AllowInput(bool value) {
            if (value == interactive) return;
            interactive = value;
            Desktop.Input(hwnd, value);
            if (!value && Desktop.GetForegroundWindow() == hwnd && visible) Desktop.SetForegroundWindow(muse);
        }

        void SyncWindow() {
            if (closing) return;
            if (target.HasExited) { Close(); return; }
            if (demo == null && (muse == IntPtr.Zero || clock.ElapsedMilliseconds - lastWindowCheck > 900)) {
                target.Refresh();
                muse = target.MainWindowHandle;
                lastWindowCheck = clock.ElapsedMilliseconds;
            }
            Desktop.Rect r;
            bool shown = Desktop.VisibleBounds(muse, target.Id, out r);
            IntPtr foreground = Desktop.GetForegroundWindow();
            bool focused = shown && (foreground == muse || foreground == hwnd);
            bool changed = visible != shown || active != focused;
            if (active != focused) {
                active = focused;
                conflicts = Desktop.HotKeys(hwnd, active);
            }
            visible = shown;
            if (shown) {
                if (!IsVisible) Show();
                Desktop.Follow(hwnd, muse, r);
            } else if (ready && IsVisible) Hide();
            if (changed && ready) SendState();
            timer.Interval = TimeSpan.FromMilliseconds(!shown ? 230 : active ? 24 : 110);
            if (!shown || !ready) { AllowInput(false); return; }

            Desktop.Point cursor = new Desktop.Point();
            bool over = active && Desktop.GetCursorPos(out cursor);
            double x = 0, y = 0;
            if (over) {
                x = (cursor.X - r.Left) / (double)r.Width;
                y = (cursor.Y - r.Top) / (double)r.Height;
                over = x >= 0 && x < 1 && y >= 0 && y < 1;
                if (over && pointer && !modal && (cursor.X != lastX || cursor.Y != lastY)) {
                    lastX = cursor.X; lastY = cursor.Y;
                    Post(new { type = "pointer", x = x, y = y });
                }
            }
            bool charm = over && hitBox != null && hitBox.Length == 4 &&
                x >= hitBox[0] && y >= hitBox[1] && x <= hitBox[2] && y <= hitBox[3];
            AllowInput(modal || (active && (dragging || charm)));
        }

        void SendState() {
            var state = new { type = "state", visible = visible, focused = active, hotKeyConflicts = conflicts,
                linked = demo == null, width = (int)ActualWidth, height = (int)ActualHeight };
            Post(state);
            Program.Send(state);
        }

        void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
            if (closing || e.Source != PageUrl || web.Source != PageUrl) return;
            string json = e.WebMessageAsJson;
            Envelope msg = Program.Json.Deserialize<Envelope>(json);
            switch (msg.type) {
                case "ready":
                    if (ready) break;
                    ready = true;
                    Opacity = 1;
                    SyncWindow();
                    SendState();
                    Program.Send(new { type = "ready", runtime = web.Environment.BrowserVersionString });
                    break;
                case "hit":
                    bool opening = !modal && msg.modal;
                    bool closingPanel = modal && !msg.modal;
                    modal = msg.modal;
                    dragging = msg.dragging;
                    pointer = msg.pointer;
                    hitBox = msg.box;
                    if (closingPanel) AllowInput(false);
                    SyncWindow();
                    if (opening && visible && active) { Activate(); view.Focus(); }
                    break;
                case "choose":
                    Dispatcher.BeginInvoke(new Action(() => Pick(msg.method, msg.id)));
                    break;
                case "rpc":
                case "player":
                case "fatal":
                    Program.Forward(json);
                    break;
            }
        }

        bool picking;
        void Pick(string method, int id) {
            if (closing || !modal || picking || testing) return;
            string[] paths = new string[0];
            picking = true;
            try {
                if (method == "directory") {
                    using (var dialog = new Forms.FolderBrowserDialog()) {
                        dialog.Description = "选择一个 Wallpaper Engine 项目或包含多个项目的文件夹";
                        dialog.ShowNewFolderButton = false;
                        if (dialog.ShowDialog(new OwnerWindow(hwnd)) == Forms.DialogResult.OK)
                            paths = new[] { dialog.SelectedPath };
                    }
                } else if (method == "media" || method == "pendant") {
                    bool pet = method == "pendant";
                    var dialog = new Microsoft.Win32.OpenFileDialog {
                        Title = pet ? "选择挂件图片" : "添加图片或视频",
                        Filter = pet ? "挂件图片|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.apng;*.avif;*.bmp" :
                            "图片和视频|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.apng;*.avif;*.bmp;*.mp4;*.webm;*.mov;*.mkv;*.m4v",
                        Multiselect = !pet, CheckFileExists = true
                    };
                    if (dialog.ShowDialog(this) == true) paths = dialog.FileNames;
                }
            } finally { picking = false; }
            Program.Send(new { type = "chosen", method = method, id = id, paths = paths });
        }

        sealed class OwnerWindow : Forms.IWin32Window {
            public IntPtr Handle { get; private set; }
            internal OwnerWindow(IntPtr handle) { Handle = handle; }
        }
    }
}
