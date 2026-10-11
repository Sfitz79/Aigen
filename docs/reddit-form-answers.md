# Field-by-field answers — paste these into the Reddit form

Form: https://support.reddithelp.com/hc/en-us/requests/new?ticket_form_id=14868593862164&tf_42139884615700=api_request_type_enterprise_clone

---

### Your email address
*(the address you want Reddit to reply to — use your business one)*

---

### Subject of inquiry
```
Commercial Data API access request — PCTechGuyOnline (UK custom gaming PC builder)
```

---

### Which role best describes your reason for requesting API access?
*(pick the option closest to "Business / commercial application")*

---

### What is your inquiry?
> Developers should go through Devvit first... Only use this form if your bot/app is not supported by Devvit.

```
We are a UK custom gaming PC builder and want to use the Data API to find UK
consumers who have publicly asked for help building a gaming PC, so we can offer
them our build service.

Devvit is not suitable for this. We are not building a game or an app that runs
inside Reddit - we are an external SaaS-style tool that reads public posts from
a short list of PC-building subreddits and surfaces them to a human who then
replies, if at all. Devvit only supports apps hosted on Reddit's own platform,
so it cannot serve an external business workflow.

We are not asking to redistribute Reddit data or to build a marketing product.
```

---

### Your Reddit username *(name only, no u/)*
*(the account name — check accounts.reddit.com/username if unsure)*

---

### Developer username(s)
```
Same as above — single developer account.
```

---

### Company name
```
PCTechGuyOnline
```

---

### Corporate email address
```
info@pctechguyonline.com
```

---

### Your full name
```
Simon
```

---

### Phone number
*(strongly recommended — a UK mobile helps them reach you; enterprise requests often stall without one)*

---

### Your current use of Reddit data
```
None. We have not yet accessed the API. We built the integration (read + post
capability) but cannot run it because our previous developer app was deleted
and creating a new one is now gated behind the Responsible Builder Policy. This
request is to obtain compliant access.
```

---

### Company Website URL
```
https://pctechguyonline.com
```

---

### Company description, including industries served and locations
```
PCTechGuyOnline is a UK custom gaming PC builder. We design, assemble, burn-test
and warrant bespoke gaming PCs for UK consumers, sold direct through our website
and configurator (pctechguy.app). Industry: retail / e-commerce, consumer
technology. Location: United Kingdom. Sole UK trader, serving UK customers only.
```

---

### Company size
```
1
```
*(or "2-10" if you have anyone else — be accurate)*

---

### What is the purpose of your product or service?
```
Finding UK consumers who have publicly asked for help choosing or building a
gaming PC, so we can offer them our build service or answer their question.
We read a small set of public posts from PC-building subreddits and surface
them to a human for review. Nothing is auto-replied.
```

---

### What will you deliver to your users/customers with Reddit data?
```
Not delivered to end users at all. Reddit data is used internally by our sales
team to find people who asked for help. We do not display, resell, or share
Reddit content with customers. The only outbound use is an original reply we
write ourselves, where a user has asked a direct question.
```

---

### Please describe what you are planning to distribute, where, and expected audience.
```
We are not distributing Reddit data.

Outbound content we may post: original text replies to a user's own question
about building a PC. Never copied or aggregated Reddit content, never identical
posts across subreddits. Audience: the individual thread author who asked.
```

---

### What benefit/purpose will the bot/app have for Redditors?
```
Redditors get a genuine technical answer from a UK PC builder who does this for
a living, in response to a question they asked. No unsolicited DMs, no
drive-by promotional posting, and nothing published without explicit human
approval.
```

---

### Provide a detailed description of what the Bot/App will be doing on Reddit
```
READ (the core use case):
GET /r/<subreddit>/search?restrict_sr=1&q=<query>&sort=new&t=<window>&limit=<n>
We run at most 3 queries per cycle against at most 4 named PC-building
subreddits. We read only NEW public posts, never historical archives. We look
for buying-intent language such as "build help", "budget", "first time building".

WRITE (secondary, human-approved only):
POST /api/submit   — original post, only where a subreddit permits it
POST /api/comment  — reply to a thread where the author asked a direct question
GET /r/<subreddit>/about.json — read rules BEFORE posting
GET /api/v1/me     — confirm which account is posting

Every write requires explicit human approval in our internal Owner Portal.
Automated posting is off by default.

We do not use modmail, modlog, private messages, flair, edit, or voting.
```

---

### What is missing from Devvit that prevents building on that platform?
```
Our integration is an external business tool, not something hosted on Reddit.
Devvit only supports apps that run inside Reddit's own platform, so it cannot
be used to power an external CRM or lead pipeline. We need the Data API to read
public posts from our own server-side application.
```

---

### Provide a link to source code or platform that will access the API
```
Private repository — available on request.

The integration is a Node.js application that calls the Reddit OAuth 2.0 API
directly over HTTPS. It sends an honest User-Agent identifying the application
and contact, as required by the API Terms.
```

---

### What subreddits do you intend to use the bot/app in?
```
Reading:
- r/buildapc
- r/buildapcforme
- r/buildapcsalesuk
- r/GamingPCBuildHelp

Writing: we will only post in a subreddit where the rules permit self-promotion,
and we will request your approval before adding any subreddit not listed above.

Posting to our own profile: yes.
Commenting on others' posts: only in direct reply to a question.
```

---

### If applicable, what username will you be operating this Bot/App under?
```
PcTechGuyOnline
```

---

### If this is a bot that already exists, username(s) it currently operates under
```
n/a — not yet running.
```

---

### What benefit/purpose for Redditors **and moderators**?
```
For moderators: we read each subreddit's rules before posting, we never post
identical content across subreddits, we do not vote or manipulate karma, and we
will honour any moderator removal request immediately. One named human is
responsible for all activity and can be contacted directly.
```

---

### What is your data budget?
```
Very low.

- Max 10 API requests per hour
- Poll interval: no more than once every 30 minutes
- Max 3 search queries per cycle
- Max 4 subreddits
- Reading new posts only (sort=new, short time window)
- No bulk download, no historical archive, no backfill

We store only: post title, permalink URL, subreddit name, timestamp, and an
internal status. We do NOT store the Reddit username, email, profile, or any
inferred characteristic about a user, and we do not attempt to re-identify
anyone.

Retention: lead records are automatically deleted 90 days after creation. This
purge will be implemented and enforced before the first live run, and we are
happy to share the enforcing code.
```

---

### Attachments
*(optional — you can skip, or attach the full written proposal)*

---

## Before you hit submit — three honesty checks

1. **Company size** — put your real number. Don't inflate it.
2. **Phone number** — enterprise requests frequently stall without one. I'd strongly
   recommend adding your UK mobile.
3. **Full name** — "Simon" alone may read as incomplete. If you have a surname, use it.

## Expected timeline

This is an approval queue, not a self-serve grant. Realistically **weeks, possibly
longer**. Don't plan around Reddit for lead generation yet — which is why I'd
pursue the Facebook group lane in parallel. Say the word and I'll get that running
while this sits on their desk.