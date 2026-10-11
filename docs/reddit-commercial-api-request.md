# Reddit Commercial Data API Access Request — PCTechGuyOnline

**Submit via:** https://support.reddithelp.com/hc/en-us/requests/new?ticket_form_id=14868593862164&tf_42139884615700=api_request_type_enterprise_clone

*Everything below is drawn from our actual codebase, not aspirational. Where we have
not yet built something, this request says so — we would rather be turned down than
approved on a description we cannot honour.*

---

## 1. Who we are

- **Business:** PCTechGuyOnline — a UK custom gaming PC builder (sole trader, UK).
- **Website:** https://pctechguyonline.com
- **Product:** bespoke gaming PC configuration and build service, sold to UK consumers.
- **Contact:** info@pctechguyonline.com
- **Registered User-Agent:** `aigen-studio/1.0 by pctechguyonline (info@pctechguyonline.com)`

## 2. Commercial purpose

We want to find UK consumers who have **publicly asked for help building a gaming PC**
so we can offer them our build service. Today we only reach people who find us through
search or who already know us. We want to be useful to people asking for advice.

We are **not** building a marketing data product. We are **not** reselling, licensing or
sharing Reddit data. We are **not** using it to train models or for ad targeting.

## 3. Exact scope of access requested

We ask for the narrowest scope that does the job. Endpoints our tool uses:

| Endpoint | Purpose |
|---|---|
| `GET /r/<subreddit>/search?restrict_sr=1&q=...&sort=new&t=...` | Read **new public posts** matching a small set of buying-intent queries |
| `GET /r/<subreddit>/about.json` | Read a subreddit's public rules before posting |
| `POST /api/submit` | Publish an original post to our own profile only, on explicit human approval |
| `POST /api/comment` | Reply to a thread, only where a user has asked a direct question |
| `GET /api/v1/me` | Confirm which account is posting |

**Scopes requested:** `identity`, `read`, `submit`, `history` — matching what the tool
already declares.

**Subreddits we would read:** `r/buildapc`, `r/buildapcforme`, `r/buildapcsalesuk`,
`r/GamingPCBuildHelp`. We would ask for others only if you approve them specifically.

**We do not request:** `modmail`, `modlog`, `privatemessages`, `edit`, `flair`,
`identity` beyond our own account, `read` of any private or logged-out-only content.

## 4. Rate limits and volume

- Polling: **at most once every 30 minutes**, and only a small rotating set of queries.
- **Hard cap: 10 requests per hour**, well inside the standard OAuth ceiling of 600/1000.
- Reads are spread across the four named subreddits, one query per subreddit per cycle.
- We will adapt immediately if you set a lower ceiling.
- **Bulk download:** none. No historical dumps, no large backfills, no `pushshift`-style
  archive access. We only ever read posts from the last few days via `sort=new`.

## 5. What we store, and for how long

For each candidate lead we store, in our own CRM:

- the post **title**
- the post **permalink URL**
- the **subreddit name**
- the **timestamp**
- a short **status** (new / contacted / won / lost)

**We do not store:** the Reddit username, the user's email, the user's profile, or any
inferred attribute about them. We do not attempt to re-identify anyone.

**Retention:** a lead record is deleted **automatically 90 days after it is created**,
regardless of outcome. We will implement and document this purge before the first live
run, and can share the code that enforces it.

**No sensitive-attribute inference.** We do not attempt to derive health, political
affiliation, sexual orientation, ethnicity or any similar characteristic from Reddit
data. We do not cross-reference Reddit data against any off-platform dataset.

## 6. User consent and posting behaviour

- We will **not** send unsolicited direct messages or private messages to anyone.
- Automated posting is **off by default**. Every post and every comment requires **explicit
  human approval in our Owner Portal** before it is sent.
- We will **not** post identical or substantially similar content across subreddits. Each
  subreddit's rules are read and respected first, and if a subreddit disallows self-promotion
  we will not post there.
- We will register the app through Reddit's developer platform and accept the required
  **App profile label**. We will not attempt to circumvent any labelling.

## 7. Compliance

We have read and will comply with:

- the **Responsible Builder Policy** (5 Oct 2026)
- the **Public Content Policy**
- Reddit's **Data API Terms**
- the **Developer Terms**

We accept that access may be revoked, and that the app or account may be suspended for
misuse. If we breach any of these, that is on us.

## 8. What we would like

1. Approval to create a **web app** for commercial Data API access, or a direct answer on
   which app type is correct for an approved commercial integration.
2. A **redirect URI** we should register: `https://social.pctechguy.app/api/social/auth/reddit/callback`
3. Confirmation of the rate ceiling you want us held to.

---

## Appendix — what we have NOT done (stated plainly)

- We have not created a second account to work around the restriction.
- We have not scraped Reddit by any means other than the official API.
- We have not attempted to register an app through any unofficial route.
- We are waiting for your decision rather than proceeding.

**Contact:** info@pctechguyonline.com