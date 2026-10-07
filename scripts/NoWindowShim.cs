using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

// GUI-subsystem (WinExe) launcher for console binaries that forwards the call
// to the real binary with CreateNoWindow=true and all three streams redirected
// and pumped byte-for-byte.
//
// WHY ALWAYS WINDOWLESS, WITH NO "INTERACTIVE PATH"
// -------------------------------------------------
// An earlier revision branched on GetConsoleWindow() / console-handle type and
// delegated normally when it detected an inherited console. That branch was
// REMOVED because it was measured to break the thing the shim exists to serve:
//
//   opencode (Node console app) -> shim -> real powershell/cmd/bash
//   ... produced NO OUTPUT AT ALL and eventually hung the shell past its timeout.
//
// Reason: that branch gave the child the shim's inherited handles directly and
// pumped nothing. Because the shim is a WinExe, its own standard streams are not
// wired the way a console app's are, so the child's output went somewhere the
// caller was not reading. The always-redirect design has no such ambiguity: the
// child ALWAYS writes into pipes this process owns and drains.
//
// WHY THIS IS STILL CORRECT FOR A REAL INTERACTIVE TERMINAL
// -------------------------------------------------------
// When the Boss runs `git status` in a terminal, the shim inherits that
// terminal's handles, so Console.OpenStandardOutput() IS the terminal. The
// child writes to a pipe, the shim pumps that pipe to the terminal byte-for-byte
// and the output appears exactly as before. CreateNoWindow is simply ignored
// by Windows when the parent already has a console, so the child attaches to
// the same terminal instead of getting a new one.
//
// So one code path serves both callers correctly. There is no case that needs
// two.

internal static class NoWindowShim
{
    [DllImport("kernel32.dll", SetLastError = true, ExactSpelling = true)]
    private static extern IntPtr GetConsoleWindow();

    [DllImport("kernel32.dll", SetLastError = true, ExactSpelling = true)]
    private static extern bool FreeConsole();

    [DllImport("kernel32.dll", SetLastError = true, ExactSpelling = true)]
    private static extern int GetStdHandle(int nStdHandle);

    [DllImport("kernel32.dll", SetLastError = true, ExactSpelling = true)]
    private static extern int GetFileType(IntPtr hFile);

    private const int STD_INPUT_HANDLE  = -10;
    private const int STD_OUTPUT_HANDLE = -11;
    private const int STD_ERROR_HANDLE  = -12;
    private const int FILE_TYPE_CHAR    = 2;

    // Detach from an inherited HEADLESS console before spawning the child.
    //
    // WHY THIS IS THE ACTUAL ROOT CAUSE OF THE REMAINING POPUPS
    // -------------------------------------------------------
    // CreateNoWindow is only honoured when the CALLING process is not already
    // attached to a console. Measured with the file-type probe: when opencode
    // (a Node console app) spawns the shim, the shim inherits a console with
    // stdin as FILE_TYPE_CHAR, yet GetConsoleWindow() returns 0 because that
    // console has no visible window. So Windows ignored CreateNoWindow, the
    // child attached to the inherited console, and conhost.exe appeared anyway.
    //
    // FreeConsole() breaks that inheritance so CreateNoWindow is finally honoured.
    //
    // WHY IT IS SAFE HERE
    // -------------------
    // It only runs when stdout AND stderr are pipes, not console handles - i.e.
    // exactly when the pump owns the caller's output. If they were console
    // handles we would be writing to a terminal we are about to detach, so we
    // skip FreeConsole and let the child share the caller's console as normal.
    private static void DetachInheritedConsoleIfSafe()
    {
        if (GetConsoleWindow() != IntPtr.Zero) return;

        int outType = GetFileType(new IntPtr(GetStdHandle(STD_OUTPUT_HANDLE)));
        int errType = GetFileType(new IntPtr(GetStdHandle(STD_ERROR_HANDLE)));

        if (outType == FILE_TYPE_CHAR || errType == FILE_TYPE_CHAR) return;

        FreeConsole();
    }

    [DllImport("kernel32.dll", SetLastError = true, ExactSpelling = true, CharSet = CharSet.Unicode)]
    private static extern uint GetModuleFileNameW(IntPtr hModule, System.Text.StringBuilder lpFilename, int nSize);

    // Resolve our OWN executable path from the loader, NOT from argv[0].
    //
    // THIS WAS A REAL BUG, caught in production use. GetCommandLineArgs()[0] is
    // only the full path when the caller passed one. When cmd.exe runs
    // `powershell -File ...` it passes lpApplicationName = NULL and a bare
    // command name, so argv[0] is literally "powershell" with NO extension and
    // the ShimNames comparison failed - producing
    //   "NoWindowShim: no mapping or real binary not found for powershell -> null"
    // and exiting 127. The git path happened to survive because Node's
    // spawnSync always passes an absolute path, which is why every earlier test
    // passed while a plain `cmd /c powershell ...` broke.
    //
    // GetModuleFileName(NULL) asks the loader what image is actually running, so
    // it is correct no matter how the process was created.
    private static string MyImageName()
    {
        StringBuilder buf = new StringBuilder(1024);
        uint n = GetModuleFileNameW(IntPtr.Zero, buf, buf.Capacity);
        if (n > 0 && n < buf.Capacity)
        {
            string p = buf.ToString();
            string leaf = Path.GetFileName(p);
            if (!string.IsNullOrEmpty(leaf)) return leaf.ToLowerInvariant();
        }

        // Last resort. Still better than argv[0]: Process resolves the real image.
        try
        {
            string p = Process.GetCurrentProcess().MainModule.FileName;
            string leaf = Path.GetFileName(p);
            if (!string.IsNullOrEmpty(leaf)) return leaf.ToLowerInvariant();
        }
        catch { }

        // Then argv[0], which at least works when the caller passed a full path.
        return Path.GetFileName(Environment.GetCommandLineArgs()[0]).ToLowerInvariant();
    }

    private static string[] ShimNames = new string[]
    {
        "cmd.exe",
        "powershell.exe",
        "pwsh.exe",
        "bash.exe",
        "git.exe"
    };

    // PowerShell 7 is not installed on this machine, but opencode PREFERS the
    // name `pwsh` and falls back to `powershell` only when `pwsh` cannot be
    // resolved at all. Shipping a `pwsh.exe` shim that exits 127 therefore broke
    // every shell action in this session. So the pwsh target degrades to Windows
    // PowerShell 5.1 when PowerShell 7 is absent, which keeps `pwsh` resolvable.
    private static string ResolvePwsh()
    {
        string[] candidates = new string[]
        {
            @"C:\Program Files\PowerShell\7\pwsh.exe",
            @"C:\Program Files\PowerShell\7-preview\pwsh.exe",
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                         "Microsoft", "PowerShell", "7", "pwsh.exe")
        };
        foreach (string c in candidates)
        {
            if (File.Exists(c)) return c;
        }
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System),
                            "WindowsPowerShell", "v1.0", "powershell.exe");
    }

    private static string[] RealPaths = new string[]
    {
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "cmd.exe"),
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "WindowsPowerShell", "v1.0", "powershell.exe"),
        ResolvePwsh(),
        File.Exists(@"C:\Program Files\Git\bin\bash.exe") ? @"C:\Program Files\Git\bin\bash.exe" : @"C:\Program Files\Git\usr\bin\bash.exe",
        File.Exists(@"C:\Program Files\Git\cmd\git.exe") ? @"C:\Program Files\Git\cmd\git.exe" : @"C:\Program Files\Git\bin\git.exe"
    };

    private static string Quote(string arg)
    {
        if (arg != null && arg.Length > 0 && arg.IndexOfAny(new char[] { ' ', '\t', '"', '\n', '\v' }) < 0)
            return arg;

        StringBuilder sb = new StringBuilder();
        sb.Append('"');
        int backslashes = 0;
        foreach (char c in arg ?? string.Empty)
        {
            if (c == '\\') { backslashes++; continue; }
            if (c == '"')
            {
                sb.Append('\\', backslashes * 2 + 1);
                sb.Append('"');
            }
            else
            {
                sb.Append('\\', backslashes);
                sb.Append(c);
            }
            backslashes = 0;
        }
        sb.Append('\\', backslashes * 2);
        sb.Append('"');
        return sb.ToString();
    }

    // Raw byte pumps, NOT ReadToEnd. Binary-safe, no text buffering, no deadlock
    // because stdout and stderr are drained on separate threads at the same time.
    private static void Pump(Stream from, Stream to)
    {
        try
        {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = from.Read(buf, 0, buf.Length)) > 0)
            {
                to.Write(buf, 0, n);
                to.Flush();
            }
        }
        catch { /* broken pipe means the consumer went away; the child exit code still rules */ }
    }

    private static int Main(string[] args)
    {
        string myName = MyImageName();

        string real = null;
        for (int i = 0; i < ShimNames.Length; i++)
        {
            if (ShimNames[i].Equals(myName, StringComparison.OrdinalIgnoreCase))
            {
                real = RealPaths[i];
                break;
            }
        }

        if (real == null || !File.Exists(real))
        {
            try { Console.Error.WriteLine("NoWindowShim: no mapping or real binary not found for " + myName + " -> " + (real ?? "null")); } catch { }
            return 127;
        }

        StringBuilder sb = new StringBuilder();
        if (args != null)
        {
            foreach (string a in args)
            {
                if (sb.Length > 0) sb.Append(' ');
                sb.Append(Quote(a));
            }
        }

        DetachInheritedConsoleIfSafe();

        ProcessStartInfo psi = new ProcessStartInfo
        {
            FileName = real,
            Arguments = sb.ToString(),
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            RedirectStandardInput = true,
            WorkingDirectory = Environment.CurrentDirectory,
        };

        Process p;
        try { p = Process.Start(psi); }
        catch (Exception ex)
        {
            try { Console.Error.WriteLine("NoWindowShim: " + ex.Message); } catch { }
            return 127;
        }
        if (p == null) return 127;

        Thread outThread = new Thread(delegate() { Pump(p.StandardOutput.BaseStream, Console.OpenStandardOutput()); });
        Thread errThread = new Thread(delegate() { Pump(p.StandardError.BaseStream, Console.OpenStandardError()); });

        // The stdin pump MUST close the child's stdin when the caller's input ends.
        // Leaving it open deadlocks anything that reads stdin, because e.g.
        // `git hash-object --stdin` sits waiting for EOF that never arrives.
        // Close it ON the pump thread, never after WaitForExit - WaitForExit is
        // precisely what is waiting for it.
        Thread inThread = new Thread(delegate()
        {
            Pump(Console.OpenStandardInput(), p.StandardInput.BaseStream);
            try { p.StandardInput.Close(); } catch { }
        });

        outThread.IsBackground = true;
        errThread.IsBackground = true;
        inThread.IsBackground = true;
        outThread.Start();
        errThread.Start();
        inThread.Start();

        p.WaitForExit();

        outThread.Join(5000);
        errThread.Join(5000);

        return p.ExitCode;
    }
}