# MagicMap — which Magic Pass resorts are open near me

A map of every Magic Pass resort, built for one question: **which resorts are open
near me right now?** Each resort is a circle that fills like a clock with how much of
it is open: red = closed, orange = partly open, green = fully open. Click a resort for
live lift status, slopes, opening dates, restaurants and places to stay.

## How it works

A static site on GitHub Pages. A scheduled GitHub Action (`.github/workflows/pages.yml`,
every 15 min) pulls the upstream data, writes our own JSON copy and publishes it with
the front end, so visitors never hit the upstream services. The last data is kept on
the `data` branch (a single force-pushed commit), so slow sources aren't refetched
every run.

| Source | What | Refresh |
|---|---|---|
| `www.magicpass.ch/en/stations` | per-resort open/closed, lifts & km open, opening dates, region | every run |
| same page, `?options[]=<id>` per filter | size, snowpark, kids, sledging | 24 h |
| `map.magicpass.ch` embedded state | resort coordinates, lifts, slopes, restaurants, accommodation | 24 h |
| `realtime.resalocal.com` | live open/closed per lift and slope | every run |
| Resalocal's Mapbox slope/lift tiles (token read from the map page) | slope and lift lines | weekly |

If a source fails the last good copy is kept; `data/meta.json` records per-source
success/error times, and the page shows a warning when status is over 60 min old
(scheduled Actions often start late).

Output files: `resorts.json`, `status.json`, `resorts/<id>.json`, `meta.json`
(raw upstream copies live under `raw/` and are not served).

## Travel times

On load the list is sorted by distance from your location (⦿), as before, and nothing is
fetched. Type a station or town in **From** (or right-click the map) and the list switches to
public-transport time to each **open** resort, fastest first. The departure defaults to next
Saturday 08:00 and can be changed under **Leaving**. Times come from
[transport.opendata.ch](https://transport.opendata.ch/docs.html) `/v1/connections` (Swiss
national timetable, no key, called from the browser), routed to the resort's map coordinates.
Results are cached in `localStorage` per start point, resort and departure, and at most 3
requests run at once. Timetable data: opentransportdata.swiss.

## Develop

```bash
npm ci
npm test                 # vitest
npm run fetch-once       # one live fetch into ./data-out
npm run fetch-scheduled  # what the Pages job runs: only the sources that are due
npm run dev:server       # local server + scheduler on :8080 (serves dist/web if built)
npm run dev              # Vite dev server, proxies /data to :8080
npm run build            # dist/server + dist/web
```

## Configuration

| Env | Default | |
|---|---|---|
| `DATA_DIR` | `./data-out` | where data files are written and served from |
| `PORT` | `8080` | local server only |
| `WEB_DIR` | `./dist/web` | built front end, local server only |
| `ALIASES_FILE` | `./data/resort-aliases.json` | `{ "<stations-page name>": "<map destination name>" }` for names that don't match |

## Deploy

Enable Pages with **Settings → Pages → Source: GitHub Actions**. The `pages` workflow
then deploys on every push to `main`, every 15 minutes and on manual dispatch. It
needs no secrets. Resort links use `#/resort/<id>`, so no server rewrites are needed.
