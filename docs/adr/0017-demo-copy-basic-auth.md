# A demo copy behind one shared login, by HTTP basic auth

Makes an exception to [0013](0013-access-via-cloudflare-access.md) for the
demo copy only. Every other copy keeps Cloudflare Access.

Testers needed somewhere to try the latest release without installing
anything: `demo.shy-safari.vant0m.dev`, kept off search engines and away
from crawlers, with **one** login and password that every tester uses.

## Decisions

- **HTTP basic auth in a Worker**, the option 0013 rejected for schools.
  What ruled it out there is what the demo wants here: one shared login,
  no seats to count, nobody to revoke one by one. Cloudflare Access cannot
  do it, since it has no login-and-password sign-in, only e-mailed codes or
  an identity provider.
- **Its own Worker and config**: `worker/demo.ts`, deployed with
  `wrangler.demo.jsonc` as `shy-safari-demo`. The Worker runs for every
  request (`run_worker_first: true`), so no file is sent before the login;
  then it hands the request to the assets, where `_redirects` and
  `_headers` still apply. Plain HTTP is sent to HTTPS before the password
  is asked for. Every answer carries `X-Robots-Tag: noindex`.
- **The login is published, but not configured, in the repository.** The
  READMEs give it, so that anyone who finds the project can try the demo:
  it keeps out crawlers and search engines, not people. What the Worker
  checks is two Worker secrets, `DEMO_USER` and `DEMO_PASSWORD`, set once
  in the dashboard (or with `wrangler secret put`) and kept across deploys;
  changing the password means changing them and the READMEs. Without them the demo
  answers 503: closed, like the sync Worker without Access
  ([0015](0015-sync-through-cloudflare.md)). Both are compared after
  hashing, so the time taken gives nothing away.
- **No sync.** Testers would all share one record and keep overwriting each
  other. Each tester's classes stay in their own browser; `/api/*` is a
  plain 404, which the app reads as "no sync".
- **Always the latest release.** `.github/workflows/demo.yml` runs when a
  `v*` tag is pushed. It builds that tag, with the Worker and config taken
  from the default branch, which older tags lack, and deploys it. It skips
  any tag that is not the latest stable one: an older tag pushed again, or a
  pre-release. "Run workflow" deploys by hand. It cannot use the `release`
  event: release.yml creates the Release with `GITHUB_TOKEN`, which starts
  no other workflow.
- **Only the custom domain.** `workers_dev` and `preview_urls` are off. The
  Workers Custom Domain issues the certificate for the two-level host, which
  the zone's `*.vant0m.dev` certificate does not cover.

## Known limits

- Basic auth has no sign-out: the browser keeps the login until it is
  closed. Changing the password signs everyone out.
- One shared password circulates. It filters a demo; it does not protect
  real data, so the demo must hold no real pupils' data.
