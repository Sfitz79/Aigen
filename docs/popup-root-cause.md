# Console popups — cmd / powershell / bash — FIXED (2026-10-07)

Extends the earlier git-only fix in this same file's history. The Boss reported the
popups still appear on *every* terminal/cmd/powershell/bash action, which was correct:
the 2026-10-06 fix only ever covered `git.exe`.

## The measurement error that cost most of the debugging time

The existing watcher (`scripts/watch-console-popups.ps1`) counts **conhost.exe process
STARTS**. That number is not the Boss's complaint. A visible console window belongs to
the **console process itself**, not to conhost:

```
hwnd=0x74D0580 pid=4324 proc=cmd class=ConsoleWindowClass title=[...cmd.exe - timeout...]
```

So a conhost start with every handle redirected is **headless and never flashes**. For a
large part of this investigation I was chasing `conhost` starts that could not possibly
be visible. The metric that actually matches the complaint is a **visible top-level
window of class `ConsoleWindowClass`**.

`scripts/VisibleConsoleWatch.cs` now measures that, polling every 150ms. It was
**verified against a known-positive** — a console window opened on purpose via
`OpenRealConsole.exe` is detected — because a detector that reports "none" is
indistinguishable from a detector that is broken.

A green null result is worthless without a known-positive. Two bugs in the detector
were only found this way:

1. It filtered on `conhost` / `OpenConsole` / `WindowsTerminal` process names, which is
   the wrong owner entirely (see above).
2. `GetConsoleWindow` was imported from `user32.dll`; it lives in **kernel32.dll**, so
   the watcher died with `EntryPointNotFoundException` on first run and had logged
   nothing at all.

## Root cause of the remaining popups

`CreateNoWindow=true` is only honoured when the **calling** process is not already
attached to a console. Measured inside the shim when opencode spawned it:

```
consoleWnd=0  in=3  out=3  err=3
```

`GetConsoleWindow()` was 0 (no window) yet the shim was still console-attached, so
Windows ignored `CreateNoWindow`, the child attached to the inherited console, and a
window appeared. `DetachInheritedConsoleIfSafe()` calls `FreeConsole()` to break that
inheritance, but **only** when stdout/stderr are pipes — never when they are console
handles, because the pump is about to write to them. A real interactive terminal
(`GetConsoleWindow() != 0`) is left completely alone.

## Two regressions this work introduced, and the fixes

Both were caught by measurement, not review.

**1. An "interactive path" branch hung the shell and swallowed all output.**
A revision branched on console-handle type and delegated without redirection when it
detected an inherited console. Result: `opencode -> shim -> powershell` produced **no
output** and eventually exceeded the 120s timeout. The shim is a WinExe, so its own
standard streams are not wired like a console app's and the child's output went
somewhere the caller never read. The branch was **deleted**, not patched.

**2. The `pwsh.exe` shim broke every shell action in the session.**
PowerShell 7 is not installed on this machine. Shipping a `pwsh.exe` shim that exited
127 was worse than shipping nothing: opencode *prefers* `pwsh` and only falls back to
`powershell` when `pwsh` **cannot be resolved at all**, so the shim converted a working
fallback into a hard failure. Every bash tool call died with
`'C:\ProgramData\git-nowindow\pwsh.EXE' is not recognized`. Fixed by making the pwsh
target degrade to Windows PowerShell 5.1 (`ResolvePwsh()`) instead of exiting 127.

## What is installed

One source, `scripts/NoWindowShim.cs`, compiled once and copied to five names in
`C:\ProgramData\git-nowindow\`, which is first on the **machine** PATH:

| shim | target |
|---|---|
| `git.exe` | `C:\Program Files\Git\cmd\git.exe` |
| `cmd.exe` | `%SystemRoot%\System32\cmd.exe` |
| `powershell.exe` | `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe` |
| `pwsh.exe` | PowerShell 7 if present, else Windows PowerShell 5.1 |
| `bash.exe` | `C:\Program Files\Git\bin\bash.exe` |

The shim identifies its target from its **own filename**, so one binary serves all five.

One code path serves both callers. When the Boss runs `git status` in a terminal the
shim inherits that terminal's handles, so `Console.OpenStandardOutput()` *is* the
terminal; the child writes to a pipe, the shim pumps it byte-for-byte, and output appears
exactly as before. `CreateNoWindow` is ignored by Windows when the parent already has a
console, so the child simply attaches to the same terminal. There is no caller that
needs two code paths — which is exactly why the interactive branch was a bug.

All three streams are redirected and pumped as raw bytes on separate threads: not
`ReadToEnd` (text buffering breaks binary output and can deadlock), and stdin is closed
**on the pump thread** when the caller's input ends, never after `WaitForExit`, because
`WaitForExit` is what is waiting for it. That deadlock is what hung the first round of
tests.

## Verified

| Test | Result |
|---|---|
| `--version`, `rev-parse`, `log`, `status` | stdout/stderr/exit identical to stock git |
| Argument quoting incl. spaces and quotes | identical |
| Non-zero exit codes | propagated exactly |
| stdin (`hash-object --stdin`) | passes, returns the correct blob id |
| Large output | **174890 bytes byte-identical** |
| `cmd`, `powershell`, `pwsh`, `bash`, `git` all produce output | yes |
| **Visible `ConsoleWindowClass` windows from agent shell actions** | **NONE** (6-action clean run) |
| Detector against a known-positive | detects a real console window |

The last two rows are the ones that matter. The git fidelity suite is necessary but not
sufficient — it passed on the broken revision too, because Node runs it from a console
and so only ever exercised the path that was never broken.

## One thing the Boss must do

**Restart WebStorm.** The machine PATH change only reaches newly started processes, and
WebStorm — and therefore opencode — still holds the old environment.

## Rollback

`C:\ProgramData\git-nowindow\ROLLBACK.txt` — remove one PATH entry. No Git for Windows,
PowerShell or system binary is moved, renamed or modified. The shims are additions on
PATH, not replacements.