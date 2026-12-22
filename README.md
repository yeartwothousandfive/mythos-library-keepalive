# mythos-library-keepalive

Keeps the [Mythos Library](https://github.com/yeartwothousandfive/mythos-library) Render deployment awake so the free instance does not spin down after 15 minutes of inactivity.

## How it works

Two independent layers:

- **Primary - Cloudflare Worker cron** ([`worker/`](worker)): a Cron Trigger fires every 5 minutes and requests `/health`. Cloudflare fires cron triggers on time; GitHub does not.
- **Backup - GitHub Actions** ([`ping.yml`](.github/workflows/ping.yml)): runs every 10 minutes (offset to `:03, :13, …`) and calls `GET <PING_URL>/health`.

Both ping `/health`, a lightweight liveness probe that does **not** touch the database. A ping only counts as successful when the **app itself** answered: HTTP 200, `Content-Type: application/json` and body `{"status":"ok"}` (or `{"status":"ready"}` when pointed at `/health/ready`, which also checks the database, migrations and config). Render's "spinning up / building" interstitial is an HTML 200 page, so it is treated as a transient failure instead of being reported as healthy.

The GitHub workflow additionally retries cold starts and 5xx errors (up to 5 attempts, 90 s timeout each, exponential backoff); a `429` is treated politely (`Retry-After` honored, at most two requests). A weekly job re-enables the workflow so GitHub's 60-day inactivity rule does not disable the schedule.

## Worker setup (primary)

The worker makes one request per tick and never retries: if the edge rate-limits or the app is mid-deploy, the next tick is only 5 minutes away.

### Option A - Wrangler (a computer with Node 20+)

```bash
cd worker
npx wrangler deploy
```

### Option B - Cloudflare dashboard (any browser, including the phone)

1. Open [dash.cloudflare.com](https://dash.cloudflare.com) and go to **Workers & Pages**.
2. **Create** → **Workers** → **Start from scratch** (labelled "Hello World" on some versions), name it `mythos-keepalive`, and **Deploy**.
   - If asked, choose the **Free** plan and set/confirm your `workers.dev` subdomain.
3. Click **Edit code**, replace the template with the contents of [`worker/src/index.js`](worker/src/index.js), and **Deploy**.
4. Go to **Settings → Variables and Secrets → Add** and enter:

   | Name | Value | Type |
   |------|-------|------|
   | `HEALTH_URL` | `https://mythos-library.onrender.com/health` | Text (plain variable) |

5. Go to **Settings → Triggers → Cron Triggers → Add** and enter `*/5 * * * *` (every 5 minutes).
6. Click **Save and deploy** - variables and triggers only take effect after a deploy.
7. Verify: open the Worker URL (`https://mythos-keepalive.<your-subdomain>.workers.dev/`) - it should answer `ping ok` - or watch **Logs → Begin log stream** for one line every 5 minutes.

No secrets or API tokens are needed: `HEALTH_URL` is a public URL, not a credential. It mirrors the `[vars]` entry in [`worker/wrangler.toml`](worker/wrangler.toml); update it there (or in the dashboard) if the Render URL ever changes.

## GitHub Actions setup (backup)

| Type | Name | Value |
|------|------|-------|
| Secret (required) | `PING_URL` | Base URL, e.g. `https://your-app.onrender.com` (no trailing slash needed) |
| Variable (optional) | `HEALTH_PATH` | Defaults to `/health` |

```bash
gh secret set PING_URL --body "https://your-app.onrender.com"
gh workflow run ping.yml   # manual test
```

## Notes

- **GitHub's scheduler cannot be trusted for keep-alive**: runs are often hours late or dropped. In this repo a 10-minute cron produced a single scheduled run in two hours. That is why the Worker is the primary layer.
- Request volume stays tiny: one database-free `GET /health` every 5 minutes from the Worker (plus the 10-minute fallback), a few hundred requests per day.
- Render's free plan includes 750 instance hours per workspace per month. Keeping **one** service awake 24/7 uses about 744 hours, so don't keep a second free service awake from the same workspace.
- Keep this repo **public**: GitHub Actions minutes are unlimited for public repos. On a private repo, a ping every 10 minutes would use more than the free monthly minutes allowance.
