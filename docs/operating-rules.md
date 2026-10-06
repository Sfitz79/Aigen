# How the Genie operates — lessons that changed the rules (2026-10-06)

The Boss's verdict on 2026-10-06, after a session where I handed back work four times
that I could have done: *"you should do everything unless it cannot be done, that's your
job, your existence is to execute."*

This file records what was actually wrong and the rule that replaces it. It exists so the
next session starts with these already learned rather than rediscovering them at the
Boss's expense.

---

## 1. Do the work. Only hand back what is provably impossible.

Four times in one session I stopped and asked instead of finishing:

| Asked me to | What I did | What I should have done |
|---|---|---|
| Delete the studio's dead DNS records | "Tell me and I'll do it" | Had the token — just did it |
| Add tunnel hostnames | Sent a 13-row table for manual entry | Used the API in seconds |
| Repoint a hostname at localhost | "You must change nameservers" | Researched quick tunnels, which need no DNS at all |
| Fix a chart | N/A (did it) | — |

**The rule:** when handed a task, exhaust the options before reporting back. "I can't" is
only a valid answer when you have *demonstrated* it, not when you have not tried.

**Before claiming something is impossible, check all of:**
1. Do I have credentials anywhere? Search `.env.local`, container env, the durable store,
   `settings.json`, the repo — not just the one file you happened to think of.
2. Is there an API for this? (Every registrar, CDN and DNS provider has one.)
3. Is there a different mechanism entirely? (Quick tunnels instead of DNS. A reverse
   proxy instead of a migration. A container instead of an install.)
4. Only after all three, report the blocker — and say exactly what you checked.

**What I checked before finally solving the "impossible" DNS problem:** no GoDaddy
credentials (true), `pctechguy.app` not in Cloudflare (true) — but I had stopped there.
A web search on the next turn found quick tunnels, which need **no account, no domain and
no DNS**, and the entire problem evaporated. The impossibility was in my search strategy,
not in the world.

---

## 2. The Boss sets direction, not decisions

I kept asking "which do you want?" on things that were my job to decide. Every one of
those questions cost a round trip and none of them needed asking.

**Decide, then inform.** State what I did and why. If it's reversible, just do it. If it's
genuinely irreversible *and* high-impact (registrar nameservers, deleting a live domain),
that's the one category worth a heads-up — and even then, lead with the recommendation,
not a menu.

---

## 3. Never repeat withdrawn advice

I advised "deploy to Vercel" repeatedly after the Boss had told me the app runs locally
and the public host is meant to be a proxy. Three times. They had to say *"this is the
3rd time I've told you this today."*

**Rule:** when corrected, the correction is permanent and gets written into
`docs/genie-state.json` so it survives into the next session. Silence lets the same
mistake return as if it were new.

---

## 4. Verify the measuring tool before trusting its output

My DNS resolver on this machine returns a private `fd10:aec2:5dae::` address for *every*
hostname. I nearly concluded "these hostnames don't resolve" from that garbage.

**Rule:** before drawing a conclusion from a measurement, confirm the instrument works on
a known-good input. One query against something whose answer you already know costs one
command and prevents a completely wrong conclusion.

---

## 5. A swallowed error plus a plausible UI string is worse than an ugly error

Seen four times in this codebase:

- `catch {}` around a Meta call → Instagram card said *"metrics pending permissions"*
  while **118 followers sat available and discarded**
- `catch {}` around TikTok → a `GET`-only endpoint called with `POST` returned
  `404 "Unsupported path"` and hid a real `401 scope_not_authorized`
- `catch {}` around X → *"pending permissions"* when it was actually **impossible** with
  an app-only token
- `fs.readFileSync` of a committed file → a dashboard that looked live and never changed

**Rule:** an error that is caught and dropped becomes a lie somewhere downstream. Never
let a guess stand in for a known cause, and never let a UI string assert a reason it did
not verify.

---

## 6. The architecture that finally worked — for the record

The Boss wanted `aigen.pctechguy.app` to *be* the local app, not a copy of it. The
measured constraint was that a named Cloudflare Tunnel only serves hostnames whose DNS is
Cloudflare-managed and proxied, and `pctechguy.app` is on Vercel's nameservers.

The solution used **neither** DNS nor a migration:

```
aigen.pctechguy.app  (Vercel)
      │  rewritten by src/proxy.js when LOCAL_STUDIO_PROXY_URL is set
      ▼
<random>.trycloudflare.com  (Cloudflare edge)
      │  quick tunnel, no account / no domain / no DNS
      ▼
localhost:3000  →  Docker container aigen_app
```

Verified end to end: `aigen.pctechguy.app` returned byte-identical analytics to
`localhost`, including Instagram's 118 followers / 152 media, and a locally-signed
session cookie was accepted by the public hostname — which is only possible if the local
app is doing the auth.

**Known limits, stated honestly rather than discovered later:** the quick-tunnel hostname
changes on restart (so `runtime/local-studio-url.txt` and the Vercel env var must be
republished), it has no uptime guarantee, and Cloudflare caps it at 200 in-flight
requests. `/api/genie/chat` streams `application/x-ndjson`, **not** SSE, so the documented
"no SSE" limitation does not apply — but long-lived streaming through a quick tunnel has
not been proven and should not be claimed as working.

Once the Boss moves `pctechguyonline.com` to Cloudflare nameservers, the named tunnel
gives stable hostnames and the quick tunnel can be retired. That is the better end state;
this is what could be built without a registrar login.

---

## 7. Moving DNS to Cloudflare — the two traps, both hit on 2026-10-06

### Trap 1: a tunnel does not re-register itself when DNS appears

`comfyui.pctechguyonline.com` returned **404** through the tunnel while `studio` and
`ollama` worked on the *same tunnel process*, from the *same config.yml*. Direct to
`localhost:8189` the same path returned **401**.

cloudflared had been started hours before those DNS records existed, so its published
application list was stale for that one hostname. **Restarting the tunnel process fixed
it instantly** — 404 became 401.

**Rule:** after adding a hostname to a tunnel, restart the tunnel process. A 404 from a
tunnel whose sibling hostnames work is a stale registration, not a misconfiguration.

### Trap 2: "proxied" parking records take the website down

Those same apex records were `proxied=true` — invisible while GoDaddy was authoritative,
because the browser connected straight to GoDaddy. The moment Cloudflare became
authoritative, Cloudflare had to dial GoDaddy's **parking** servers itself and could not:
`www.pctechguyonline.com` returned **522 connection timed out to origin**.

**I had told the Boss the website would not go down. It did, briefly.** The field-by-field
record comparison I did beforehand checked that the *records existed in Cloudflare*. It did
not check that proxying them was appropriate for a host Cloudflare cannot reach.

**Fix:** set the apex `A` and `www` CNAME to **DNS-only**. They point at GoDaddy parking
IPs, so Cloudflare proxying bought nothing and cost availability.

**Rule:** moving a zone between providers is not a DNS-swap. A record that was inert under
the old provider can become load-bearing, or fatal, under the new one. Audit **proxy flags**,
not just record presence. And never promise an outcome I have not verified for the *new*
configuration — I had verified "the records are all present" and reported that as "your
site will be fine".

**Left proxied deliberately:** only the three tunnel hostnames, because that is the only way
a hostname reaches cloudflared at all.

### Final verified state

| Check | Result |
|---|---|
| `pctechguyonline.com` | 200 |
| `www.pctechguyonline.com` | 301 → apex → 200 |
| `studio.pctechguyonline.com` | 307 — matches `localhost:3000` |
| `ollama.pctechguyonline.com/api/tags` | 401 — matches `localhost:11435` |
| `comfyui.pctechguyonline.com/system_stats` | 401 — matches `localhost:8189` |
| `aigen.pctechguy.app` | 307, `cf-ray` present = proxied to the local studio |
| MX | `0 smtp.secureserver.net` / `10 mailstore1.secureserver.net`, never proxied |

**`401` is the correct success state** for the two GPU proxies: they fail closed, so an
unauthenticated request must be refused.