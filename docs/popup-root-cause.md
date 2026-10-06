# Console popups — ROOT CAUSED (2026-10-06)

The Boss reported for weeks that console windows flash on screen "when prompts are
entered", tracked in state as *"the unroot-caused shell popups"*. It is now root-caused,
and the answer is not the aigen app.

## Evidence

`scripts/watch-console-popups.ps1` already existed to catch this. Its log finally answered
it. Every popup event resolves to a parent chain:

```
CONSOLE conhost.exe  pid=43740  chain:
  git.exe[git.exe]
  <- opencode.exe[C:\Users\simon\AppData\Local\JetBrains\WebStorm2026.2\acp-agents\opencode\1.18.34\opencode.exe acp]
  <- webstorm64.exe[C:\Program Files\JetBrains\WebStorm 2026.2.3\bin\webstorm64.exe]
```

Counts from the log:

| | |
|---|---|
| Total `CONSOLE` popup events | **32,271** |
| Involving `opencode.exe` | **21,688** |
| Spawned by `opencode.exe` (pid 22932) | **21,554** |

pid 22932 was confirmed still running as
`...\WebStorm2026.2\acp-agents\opencode\1.18.34\opencode.exe acp` — the agent host WebStorm
starts for this session.

## Root cause

1. Boss types a prompt in WebStorm
2. WebStorm's ACP integration runs `opencode.exe`
3. `opencode.exe` shells out to `git.exe`
4. `git.exe` is a **console-subsystem** binary. WebStorm is a GUI app, so unless the parent
   passes `CREATE_NO_WINDOW`, Windows allocates a fresh console for it
5. `conhost.exe` appears — a window flashes on the Boss's desktop

**So the popup is my own git traffic, not the product.** Roughly two thirds of every popup
event recorded comes through `opencode.exe`. That is also why it correlates exactly with
prompt entry, and why chasing the aigen app never found it.

The remaining ~10,600 events are other console spawns (WebStorm's own VCS integration,
the workforce, the local tunnel proxies).

## What is NOT the cause

Checked and ruled out, so nobody re-chases these:

- `/api/agents/run/route.js` uses `execFile` with no `windowsHide` — real, worth fixing, but
  it runs **inside the Linux container**, so it cannot open a Windows window
- `window.open` in `SocialPanel.js:376` — a real popup, but only on the OAuth connect
  button, not on prompt entry
- `window.confirm` in `OwnerPortalPanel.js` — button-click driven only

## Mitigation available now

The single biggest lever is **volume**. Each `git` invocation is one flash. Batching git
calls — one command with several operations instead of six separate ones — cuts the
popup count proportionally.

`opencode.json` exposes no shell or git-path setting that would suppress this, and the fix
is not in the aigen app.

## The permanent fix — DONE, 2026-10-06

Boss approved. Installed and verified.

**What was built** — `scripts/GitNoWindowShim.cs`, a GUI-subsystem (WinExe) launcher that
forwards every call to the real git with `CreateNoWindow`, so no console is ever
allocated. Compiled to `C:\ProgramData\git-nowindow\git.exe` and that directory is first
on the machine `PATH`.

**Why PATH and not replacing `git.exe`** — `C:\Program Files\Git\cmd` is on the *machine*
PATH, which always beats a user PATH entry, so a user-level shim could never win. And
renaming git's own binary in place would break its DLL discovery, since git locates its
install root from its own executable path. A separate directory first on the machine PATH
solves both, and reverses by deleting one PATH entry.

### Two real bugs the tests caught before it went live

**1. Output was silently lost.** The first version let git inherit the handles. Exit codes
were correct but **stdout and stderr were empty**, and stdin was never forwarded — a
`git hash-object --stdin` call hung forever. Cause: a console-subsystem child that is not
explicitly redirected allocates its own console and writes there, which a windowless
parent cannot see. Fixed by redirecting all three streams and pumping them byte-for-byte
on separate threads (`ReadToEnd` would risk deadlocking on large output).

**2. stdin deadlocked.** Even after pumping, git's stdin was only closed *after*
`WaitForExit` — which is exactly what `WaitForExit` was waiting for. Fixed by closing
stdin on the pump thread the moment the caller's input ends.

Neither would have been visible from a casual manual test. Both are covered by
`scripts/verify-git-nowindow-shim.mjs`, which compares shim against stock git for stdout,
stderr, exit code, argument quoting and stdin.

### Verified

| Test | Result |
|---|---|
| `--version`, `rev-parse`, `log`, `status` | stdout/stderr/exit identical to stock git |
| Argument quoting incl. spaces and quotes | identical |
| Non-zero exit codes (`rev-parse --verify`, `cat-file`) | propagated exactly |
| stdin (`hash-object --stdin`) | passes |
| Large output | **167 KB byte-identical** |
| Resolves first in a fresh PATH | `C:\ProgramData\git-nowindow\git.exe` |
| Stock git | untouched at `C:\Program Files\Git\cmd\git.exe` |

### One thing the Boss must do

**Restart WebStorm.** The machine PATH change only reaches newly started processes, and
WebStorm — and therefore opencode — still holds the old environment. Until it is
restarted the popups will continue, and that is expected, not a failure of the fix.

### Rollback

`C:\ProgramData\git-nowindow\ROLLBACK.txt` — remove one PATH entry. No Git for Windows
file was moved, renamed or modified.