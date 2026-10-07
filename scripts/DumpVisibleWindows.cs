// Dump every visible top-level window with its class name and owning process,
// so we can see what a real console window looks like instead of guessing.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

internal static class DumpVisibleWindows
{
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc cb, IntPtr p);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern int GetWindowThreadProcessId(IntPtr hWnd, out int pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowTextW(IntPtr hWnd, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassNameW(IntPtr hWnd, StringBuilder s, int n);
    [DllImport("kernel32.dll")] private static extern IntPtr GetConsoleWindow();
    [DllImport("kernel32.dll")] private static extern bool FreeConsole();

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    private static int Main()
    {
        if (GetConsoleWindow() != IntPtr.Zero) FreeConsole();

        List<string> rows = new List<string>();
        EnumWindows(delegate (IntPtr hWnd, IntPtr lParam)
        {
            if (!IsWindowVisible(hWnd)) return true;
            int pid;
            GetWindowThreadProcessId(hWnd, out pid);
            StringBuilder t = new StringBuilder(256);
            GetWindowTextW(hWnd, t, 256);
            StringBuilder c = new StringBuilder(256);
            GetClassNameW(hWnd, c, 256);
            string pn = "?";
            try { pn = Process.GetProcessById(pid).ProcessName; } catch { }
            rows.Add("hwnd=0x" + hWnd.ToString("X") + " pid=" + pid + " proc=" + pn + " class=" + c.ToString() + " title=[" + t.ToString() + "]");
            return true;
        }, IntPtr.Zero);

        string outp = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "pctg", "visible-windows.txt");
        System.IO.File.WriteAllLines(outp, rows.ToArray());
        Console.Error.WriteLine("wrote " + rows.Count + " visible windows to " + outp);
        return 0;
    }
}