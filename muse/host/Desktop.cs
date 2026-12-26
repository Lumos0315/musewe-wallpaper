using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;

namespace MuseWE {
    internal static class Desktop {
        internal const int HotKey = 0x0312;
        const int ExtendedStyle = -20, Transparent = 0x20, ToolWindow = 0x80;
        const int NoActivate = 0x08000000, TopMost = 0x8;
        const uint NoSize = 1, NoMove = 2, NoZOrder = 4, NoFocus = 16, NoOwner = 512;
        internal static readonly string[] Actions = { "settings", "quick", "prev", "next", "hide" };
        static readonly uint[] Keys = { 0x57, 0x51, 0xdb, 0xdd, 0x48 };

        [StructLayout(LayoutKind.Sequential)] internal struct Point { internal int X, Y; }
        [StructLayout(LayoutKind.Sequential)] internal struct Rect {
            internal int Left, Top, Right, Bottom;
            internal int Width { get { return Right - Left; } }
            internal int Height { get { return Bottom - Top; } }
        }
        [DllImport("user32.dll")] internal static extern bool GetCursorPos(out Point p);
        [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] internal static extern bool SetForegroundWindow(IntPtr hwnd);
        [DllImport("user32.dll")] internal static extern bool IsIconic(IntPtr hwnd);
        [DllImport("user32.dll")] internal static extern bool IsWindowVisible(IntPtr hwnd);
        [DllImport("user32.dll")] internal static extern bool GetWindowRect(IntPtr hwnd, out Rect r);
        [DllImport("user32.dll")] internal static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
        [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hwnd, int what);
        [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd, int index);
        [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr hwnd, int index, int value);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);
        [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hwnd, int id, uint mods, uint key);
        [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hwnd, int id);
        [DllImport("dwmapi.dll", EntryPoint="DwmGetWindowAttribute")]
        static extern int GetBounds(IntPtr hwnd, int attr, out Rect rect, int size);
        [DllImport("dwmapi.dll", EntryPoint="DwmGetWindowAttribute")]
        static extern int GetCloaked(IntPtr hwnd, int attr, out int value, int size);

        internal static Process FindMuse(int pid, string path) {
            var app = Process.GetProcessById(pid);
            var dir = new DirectoryInfo(Path.GetDirectoryName(path));
            if (app.SessionId != Process.GetCurrentProcess().SessionId ||
                !app.ProcessName.Equals("Muse.Root", StringComparison.OrdinalIgnoreCase) ||
                !app.MainModule.FileName.Equals(path, StringComparison.OrdinalIgnoreCase) ||
                !dir.Name.StartsWith("Facebook.Muse_", StringComparison.OrdinalIgnoreCase) ||
                !dir.Name.EndsWith("__8xx8rvfyw5nnt", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("未能确认 Muse 的进程身份。");
            return app;
        }

        internal static bool VisibleBounds(IntPtr target, int pid, out Rect r) {
            r = new Rect();
            int owner, cloaked;
            if (target == IntPtr.Zero || GetWindowThreadProcessId(target, out owner) == 0 || owner != pid ||
                !IsWindowVisible(target) || IsIconic(target) ||
                (GetCloaked(target, 14, out cloaked, 4) == 0 && cloaked != 0)) return false;
            // DWM bounds exclude the invisible resize border and use physical pixels.
            if (GetBounds(target, 9, out r, 16) != 0 && !GetWindowRect(target, out r)) return false;
            return r.Width >= 260 && r.Height >= 180;
        }

        // Only our own window is repositioned. Never make it globally topmost.
        internal static void Follow(IntPtr window, IntPtr target, Rect r) {
            Rect old;
            var flags = NoFocus | NoOwner;
            if (GetWindowRect(window, out old)) {
                if (old.Left == r.Left && old.Top == r.Top) flags |= NoMove;
                if (old.Width == r.Width && old.Height == r.Height) flags |= NoSize;
            }
            IntPtr above = GetWindow(target, 3); // GW_HWNDPREV
            if (above == window) flags |= NoZOrder;
            else if (above != IntPtr.Zero && (GetWindowLong(above, ExtendedStyle) & TopMost) != 0)
                above = IntPtr.Zero; // HWND_TOP, below always-on-top windows
            if ((flags & 7) != 7) SetWindowPos(window, above, r.Left, r.Top, r.Width, r.Height, flags);
        }

        internal static void Input(IntPtr window, bool interactive) {
            int current = GetWindowLong(window, ExtendedStyle);
            int next = current | ToolWindow;
            if (interactive) next &= ~(Transparent | NoActivate);
            else next |= Transparent | NoActivate;
            if (next != current) SetWindowLong(window, ExtendedStyle, next);
        }

        internal static string HotKeys(IntPtr hwnd, bool enable) {
            var failed = "";
            for (int i = 0; i < Keys.Length; ++i) {
                if (!enable) UnregisterHotKey(hwnd, i + 1);
                else if (!RegisterHotKey(hwnd, i + 1, 0x4003, Keys[i])) failed += Actions[i] + " ";
            }
            return failed.Trim();
        }
    }
}
