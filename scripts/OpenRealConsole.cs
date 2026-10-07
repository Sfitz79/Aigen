using System;
using System.Diagnostics;

// Opens a genuine, visible console window via ShellExecute so we can confirm
// what a real console window looks like to the visible-window detector.
internal static class OpenRealConsole
{
    private static void Main()
    {
        Process.Start(new ProcessStartInfo
        {
            FileName = @"C:\Windows\System32\cmd.exe",
            Arguments = "/k timeout /t 45 /nobreak",
            UseShellExecute = true,
        });
        Console.Error.WriteLine("launched");
    }
}