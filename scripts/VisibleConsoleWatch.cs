// Detect conhost.exe processes that create a VISIBLE window, and report the
// parent chain. This is the metric that matches the complaint ("a window pops
// up on my screen"), which conhost START counts do not: a conhost backing a
// fully redirected child is headless and never flashes.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

internal static class VisibleConsoleWatch
{
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern int GetWindowThreadProcessId(IntPtr hWnd, out int pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowTextW(IntPtr hWnd, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassNameW(IntPtr hWnd, StringBuilder s, int n);
    [DllImport("kernel32.dll")] private static extern IntPtr GetConsoleWindow();
    [DllImport("kernel32.dll")] private static extern bool FreeConsole();

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    private static string LogPath = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "pctg", "visible-console.log");

    private static void Log(string m)
    {
        try { System.IO.File.AppendAllText(LogPath, "[" + DateTime.Now.ToString("HH:mm:ss.fff") + "] " + m + Environment.NewLine); }
        catch { }
    }

    private static int Main(string[] args)
    {
        // If launched from a console, detach so this watcher never owns a window.
        if (GetConsoleWindow() != IntPtr.Zero) FreeConsole();

        if (args.Length > 0 && args[0] == "--once")
        {
            Report();
            return 0;
        }

        Log("watcher start - polling every 150ms for VISIBLE console windows");
        while (true)
        {
            Report();
            System.Threading.Thread.Sleep(150);
        }
    }

    private static HashSet<string> seen = new HashSet<string>();

    private static void Report()
    {
        List<string> hits = new List<string>();
        EnumWindows(delegate (IntPtr hWnd, IntPtr lParam)
        {
            if (!IsWindowVisible(hWnd)) return true;
            int pid;
            GetWindowThreadProcessId(hWnd, out pid);
            if (pid == 0) return true;

            string name = "?";
            try { name = Process.GetProcessById(pid).ProcessName; } catch { }

            StringBuilder cls0 = new StringBuilder(256);
            GetClassNameW(hWnd, cls0, 256);
            bool isConsoleWindow = cls0.ToString() == "ConsoleWindowClass";
            if (!isConsoleWindow) return true;

            StringBuilder title = new StringBuilder(256);
            GetWindowTextW(hWnd, title, 256);
            StringBuilder cls = new StringBuilder(256);
            GetClassNameW(hWnd, cls, 256);

            hits.Add("pid=" + pid + " name=" + name + " class=" + cls.ToString() + " title=[" + title.ToString() + "]");
            return true;
        }, IntPtr.Zero);

        foreach (string h in hits)
        {
            // Only log a given window once so a persistent window is not spammed.
            string key = h;
            if (seen.Add(key)) Log("VISIBLE " + h);
        }
    }
}