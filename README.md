# mythos-library-keepalive

A scheduled GitHub Actions workflow that pings the [Mythos Library](https://github.com/yeartwothousandfive/mythos-library) Render deployment so the free instance does not spin down after 15 minutes of inactivity.

## How it works

- [`ping.yml`](.github/workflows/ping.yml) runs every 10 minutes (offset to `:03, :13, …`) and calls `GET <PING_URL>/health`.
- `/health` is a lightweight liveness probe that does **not** touch the database.
- A ping only counts as successful when the **app itself** answered: HTTP 200, `Content-Type: application/json` and body `{"status":"ok"}` (or `{"status":"ready"}` if `HEALTH_PATH` points at `/health/ready`, which also checks the database, migrations and config). Render's "spinning up / building" interstitial is an HTML 200 page, so it is treated as a transient failure and retried instead of reported as healthy.
- Cold starts and 5xx errors are tolerated with up to 5 attempts (90 s timeout each, exponential backoff). A `429` is treated politely: `Retry-After` is honored and at most two requests are made. A run fails (and GitHub emails you) only if the app stays unreachable or the response is not `{"status":"ok"}`.
- A weekly job re-enables the workflow, so GitHub's 60-day inactivity rule never disables the schedule.

## Setup

| Type | Name | Value |
|------|------|-------|
| Secret (required) | `PING_URL` | Base URL, e.g. `https://your-app.onrender.com` (no trailing slash needed) |
| Variable (optional) | `HEALTH_PATH` | Defaults to `/health` |

```bash
gh secret set PING_URL --body "https://your-app.onrender.com"
gh workflow run ping.yml   # manual test
```

## Notes

- GitHub does not guarantee exact cron timing. During busy periods, scheduled runs can be delayed or skipped, so the instance may occasionally go to sleep anyway.
- Render's free plan includes 750 instance hours per workspace per month. Keeping **one** service awake 24/7 uses about 744 hours, so don't keep a second free service awake from the same workspace.
- Keep this repo **public**: GitHub Actions minutes are unlimited for public repos. On a private repo, a ping every 10 minutes would use more than the free monthly minutes allowance.
- Request volume is intentionally tiny: one `GET /health` every 10 minutes (about 144 database-free requests per day), and the workflow backs off instead of retrying aggressively when the edge asks it to slow down.
