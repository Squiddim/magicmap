# MagicMap — which Magic Pass resorts are open near me

A map of every Magic Pass resort, built for one question: **which resorts are open
near me right now?** Each resort is a circle that fills like a clock with how much of
it is open: red = closed, orange = partly open, green = fully open. Click a resort for
live lift status, slopes, opening dates, restaurants and places to stay.

## How it works

One Node container:

- a **fetcher** pulls the upstream data on a schedule and writes our own JSON copy
  to `DATA_DIR` (visitors never hit the upstream services);
- an **HTTP server** serves that data under `/data/` plus the map front end.

| Source | What | Refresh |
|---|---|---|
| `www.magicpass.ch/en/stations` | per-resort open/closed, lifts & km open, opening dates, region | 10 min |
| same page, `?options[]=<id>` per filter | size, snowpark, kids, sledging | 24 h |
| `map.magicpass.ch` embedded state | resort coordinates, lifts, slopes, restaurants, accommodation | 24 h |
| `realtime.resalocal.com` | live open/closed per lift and slope | 5 min |
| Resalocal's Mapbox slope/lift tiles (token read from the map page) | slope and lift lines | weekly |

If a source fails the last good copy is kept; `data/meta.json` records per-source
success/error times, and the page shows a warning when status is over 30 min old.

Output files: `resorts.json`, `status.json`, `resorts/<id>.json`, `meta.json`
(raw upstream copies live under `raw/` and are not served).

## Develop

```bash
npm ci
npm test                 # vitest
npm run fetch-once       # one live fetch into ./data-out
npm run dev:server       # API + scheduler on :8080 (serves dist/web if built)
npm run dev              # Vite dev server, proxies /data to :8080
npm run build            # dist/server + dist/web
```

## Configuration

| Env | Default | |
|---|---|---|
| `DATA_DIR` | `./data-out` | where data files are written and served from |
| `PORT` | `8080` | |
| `WEB_DIR` | `./dist/web` | built front end |
| `ALIASES_FILE` | `./data/resort-aliases.json` | `{ "<stations-page name>": "<map destination name>" }` for names that don't match |

## Deploy

GitHub Actions (`.github/workflows/image.yml`) runs typecheck + tests and pushes
`ghcr.io/<owner>/<repo>` (`sha-…`, semver tags, `latest`). Run it anywhere that can
keep `DATA_DIR` on a volume; it needs no secrets.
