using System;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Runtime.InteropServices;

namespace MuseWE {
    // Available only against the self-test window, never against a desktop app.
    internal sealed partial class Overlay {
        [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Desktop.Point position);
        [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd, int index);
        async void RunTest(string action) {
            if (!testing || demo == null || !ready) return;
            switch (action) {
                case "move": demo.Left += 31; demo.Top += 21; demo.Width = 780; demo.Height = 540; break;
                case "minimize": demo.WindowState = WindowState.Minimized; break;
                case "restore": demo.WindowState = WindowState.Normal; break;
            }
            var result = await web.ExecuteScriptAsync("JSON.stringify(window.museDiagnostics?.() || {})");
            Desktop.Rect r, overlay;
            bool located = Desktop.VisibleBounds(muse, target.Id, out r);
            Desktop.GetWindowRect(hwnd, out overlay);
            var center = new Desktop.Point { X = r.Left + r.Width / 2, Y = r.Top + r.Height / 2 };
            int minAlpha = 255, maxAlpha = 0;
            if (IsVisible && ActualWidth > 0 && ActualHeight > 0) {
                // Render just our own visual tree into memory. Don't capture the desktop.
                var bitmap = new RenderTargetBitmap(120, 80, 96 * 120 / ActualWidth, 96 * 80 / ActualHeight, PixelFormats.Pbgra32);
                bitmap.Render(this);
                byte[] pixels = new byte[120 * 80 * 4];
                bitmap.CopyPixels(pixels, 120 * 4, 0);
                for (int i = 3; i < pixels.Length; i += 4) {
                    minAlpha = Math.Min(minAlpha, pixels[i]); maxAlpha = Math.Max(maxAlpha, pixels[i]);
                }
            }
            Program.Send(new {
                type = "measurement", action = action, result = result, visible = IsVisible,
                linked = located && r.Left == overlay.Left && r.Top == overlay.Top &&
                    r.Width == overlay.Width && r.Height == overlay.Height,
                passthrough = (GetWindowLong(hwnd, -20) & 0x20) != 0,
                layered = (GetWindowLong(hwnd, -20) & 0x80000) != 0,
                hitDemo = WindowFromPoint(center) == muse, modal = modal,
                alphaMin = minAlpha, alphaMax = maxAlpha
            });
        }
    }
}
