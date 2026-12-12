# Landing fish-report scraper (`reports/`)

Reads each SoCal landing's **own** website, normalizes the fish counts, and stores them for the
app's Landings tab and the merged Reports feed. One isolated adapter per landing — fair to the
landings (we link + book straight back to them), and one broken site never stops the others.

## How it's wired

```
reports/
  model.py        LandingReport / Species — the normalized shapes
  parse.py        tolerant parsers (date, table rows via BeautifulSoup, species, fallback text)
  base.py         BaseAdapter + TeckTemplateAdapter (the generic "Fish Counts for <date>" parser)
  landings/       one module per landing (19 of them) — metadata + its own report URL
  registry.py     the master ADAPTERS list — add/pause a landing here
  store.py        upserts into the landings + landing_reports tables
  health.py       decides what's broken; pushes admin devices via Expo
  run.py          python -m reports.run   (and --probe SLUG)
```

- **Schedule:** `.github/workflows/fish-reports.yml`, twice a day (~4 PM and ~9 PM Pacific). Free.
- **DB:** `db/migrations/021_landing_reports.sql` — `landings`, `landing_reports`, and a
  `landing_reports_feed` view that LEFT JOINs captains on boat name (that's the Bite News merge).
- **Only needs** the `DATABASE_URL` secret you already have. Push uses the same Expo path as `alerts/`.

## The one per-landing step you finish from home

Every landing module ships with `needs_tuning = True` and a best-guess `report_url`. From your Mac
you confirm each one's real fish-count URL + that it parses, then flip the flag off. The health
monitor emails you the list of landings "still to wire up," so you always know what's left.

To test a single landing (prints the parsed rows, writes nothing):

```bash
cd ~/Developer/socal-fishing-app/api
python -m reports.run --probe channel_islands
```

- Rows printed? Good — open `reports/landings/channel_islands.py` and set `needs_tuning = False`.
- Nothing printed? Open the landing's fish-count page in your browser, copy the real URL into
  `report_url`, and re-probe. If their page isn't the standard table, give that one module its own
  `parse()` (override `TeckTemplateAdapter`) — everything else keeps working meanwhile.

Run the whole set locally against the live DB:

```bash
cd ~/Developer/socal-fishing-app/api
DATABASE_URL="...your Supabase connection..." python -m reports.run
```

## How the monitor reaches you

- A landing **errors** (site moved / HTML changed) → the Action exits non-zero → **goes red** →
  GitHub emails you, and admin devices get an Expo push.
- A **confirmed** landing goes 3 days with no fresh rows → same alert (its site probably changed).
- A `needs_tuning` landing returning nothing is expected → listed as "still to wire up," never an alarm.

## What's next (not in this bundle)

1. **API endpoint** — a `/landings` + `/landings/{slug}` reader in `routes.py` off `app.state.pool`,
   serving the `landing_reports_feed` view. (Small, same style as the other endpoints.)
2. **App "Landings" tab** — the directory + landing detail screens (see the renderings), and folding
   the counts into the Bite News feed as merged cards with Book / Call buttons.
3. **Optional `boats` table** — a tidy bridge keyed on (landing, boat) to link scrape ↔ captain ↔
   booking explicitly, if the boat-name join ever needs to be firmer.
