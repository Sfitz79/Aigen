using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;

// GUI-subsystem (WinExe) launcher for git that never allocates a console window.
//
// WHY: git.exe is a console-subsystem binary. When a GUI application such as
// WebStorm - or opencode running inside it - launches git without
// CREATE_NO_WINDOW, Windows allocates a brand new console and conhost.exe flashes
// on screen. Measured here: 32,271 such events, 21,554 spawned by opencode.exe.
//
// FIRST ATTEMPT WAS BROKEN, and the tests caught it. Letting git inherit the
// handles produced correct exit codes but EMPTY stdout/stderr, and stdin was never
// forwarded at all (a `git hash-object --stdin` call hung forever waiting on input).
// The reason is that a console-subsystem child which is not explicitly redirected
// allocates its own console and writes there, which a windowless parent cannot see.
//
// So all three streams are redirected and pumped byte-for-byte through the shim's own
// inherited handles. Nothing is buffered as text, so binary-safe output and exact
// newlines are preserved.
internal static class GitNoWindowShim
{
    private const string RealGit = @"C:\Program Files\Git\cmd\git.exe";

    private static string Quote(string arg)
    {
        if (arg != null && arg.Length > 0 && arg.IndexOfAny(new[] { ' ', '\t', '"', '\n', '\v' }) < 0)
            return arg;

        var sb = new StringBuilder();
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

    private static void Pump(Stream from, Stream to)
    {
        try
        {
            var buf = new byte[64 * 1024];
            int n;
            while ((n = from.Read(buf, 0, buf.Length)) > 0)
            {
                to.Write(buf, 0, n);
                to.Flush();
            }
        }
        catch { /* a broken pipe means the consumer went away; git's exit code still rules */ }
    }

    private static int Main(string[] args)
    {
        if (!File.Exists(RealGit))
        {
            try { Console.Error.WriteLine("git-nowindow shim: real git not found at " + RealGit); } catch { }
            return 127;
        }

        var psi = new ProcessStartInfo
        {
            FileName = RealGit,
            UseShellExecute = false,
            CreateNoWindow = true,
            WorkingDirectory = Environment.CurrentDirectory,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            RedirectStandardInput = true
        };

        var sb = new StringBuilder();
        if (args != null)
        {
            foreach (string a in args)
            {
                if (sb.Length > 0) sb.Append(' ');
                sb.Append(Quote(a));
            }
        }
        psi.Arguments = sb.ToString();

        Process p;
        try
        {
            p = Process.Start(psi);
        }
        catch (Exception ex)
        {
            try { Console.Error.WriteLine("git-nowindow shim: " + ex.Message); } catch { }
            return 127;
        }
        if (p == null) return 127;

        // Raw byte pumps, not ReadToEnd: binary-safe and no deadlock, because stdout
        // and stderr are drained on separate threads simultaneously.
        var outThread = new Thread(() => Pump(p.StandardOutput.BaseStream, Console.OpenStandardOutput()));
        var errThread = new Thread(() => Pump(p.StandardError.BaseStream, Console.OpenStandardError()));

        // The stdin pump MUST close git's stdin when the caller's input ends.
        // Leaving it open deadlocks any command that reads stdin, because
        // `git hash-object --stdin` sits waiting for EOF that never arrives - which
        // is exactly how the first round of tests hung. Close on the pump thread, not
        // after WaitForExit, because WaitForExit is what is waiting for it.
        var inThread = new Thread(() =>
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