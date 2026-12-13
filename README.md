# Trip

A private trip companion for the phone: the day-by-day plan with a countdown to the next step, booking
references to copy, a to-do checklist, options for getting from the airport to where you're staying,
and edits that sync between devices.

A single-page web app with no build step and no backend, served by GitHub Pages:

- **[index.html](index.html)**: the page and its styles.
- **[app.js](app.js)**: rendering, editing and GitHub sync.

Tabs: **Plan** (next checklist item and legs still to confirm), **Timeline** (each day: summary, where you sleep, legs, to-dos and links; free days are grouped), **Arrival**, **To do**, **Refs & info**, **Sync**.
- **[sw.js](sw.js)**: offline cache for the app shell only. Trip data is never cached by it.

## Where the data lives

This repo holds **no trip data**. Put `trip.json` in a separate **private** GitHub repo and enter
its `owner/repo` when connecting. The app checks repository visibility before syncing. It uses the GitHub
contents API with a fine-grained token that is:

- scoped to that one repo with **Contents: Read and write**,
- pasted once per device on the page's Connect screen,
- kept in that device's `localStorage` and only ever sent to `api.github.com`.

The page syncs when it opens, returns to the foreground, gets back online, or you tap **Sync → Refresh now**.
Local changes are queued between app restarts, then applied to the latest file before saving. For simultaneous
changes to the same field, the last sync wins. The local copy stays available offline.
In Timeline, dated `option` and `best` status items sit below each day's schedule; only timed bookings drive the countdown.

**Sync → Disconnect this device** removes the token and the saved copy.

## Run locally

```bash
python3 -m http.server 8000
```

then open http://localhost:8000.

## On iPhone

Open the Pages URL in Safari → Share → **Add to Home Screen**, then connect once inside the home-screen app.
The home-screen app keeps its own storage, separate from Safari.

## Test

Run `node test.cjs` to check sync and itinerary rendering with a mocked GitHub API and fictional data.
