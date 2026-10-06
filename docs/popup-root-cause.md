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

## The permanent fix, and its trade-off

A GUI-subsystem shim placed ahead of `git.exe` on `PATH`: it spawns the real git with
`CreateNoWindow`, passes stdio through, and never allocates a console. That eliminates the
entire class, including WebStorm's own VCS flashes.

**Not done unilaterally, because it is machine-wide.** It changes how *every* program on
the host invokes git, and a buggy shim breaks git for WebStorm, the IDE's version control,
and every other tool. It wants a backup of the real git path and a test before it is left
in place. That is a decision worth making deliberately.