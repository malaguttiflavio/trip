# Trip

A private trip companion for the phone: the day-by-day plan with a countdown to the next step, booking
references to copy, a to-do checklist, options for getting from the airport to where you're staying,
and edits that sync between devices.

A single-page web app with no build step and no backend, served by GitHub Pages:

- **[index.html](index.html)**: the page and its styles.
- **[app.js](app.js)**: rendering, editing and GitHub sync.
- **[sw.js](sw.js)**: offline cache for the app shell only. Trip data is never cached by it.

## Where the data lives

This repo holds **no trip data**. The trip (`trip.json`) lives in the private repo
`malaguttiflavio/trip-data`, which explains its format in its README. The page reads and writes it through the GitHub
contents API with a fine-grained token that is:

- scoped to that one repo with **Contents: Read and write**,
- pasted once per device on the page's Connect screen,
- kept in that device's `localStorage` and only ever sent to `api.github.com`.

The page pulls when it opens or returns to the foreground, and on **Sync → Refresh now**. It pushes about
a second after an edit. If the file changed underneath (another device, or Claude editing it from chat),
the push re-reads it, re-applies the pending edits and tries once more. The last copy it read stays in
`localStorage`, so the trip still shows offline.

**Sync → Disconnect this device** removes the token and the saved copy.

## Run locally

```bash
python3 -m http.server 8000
```

then open http://localhost:8000.

## On iPhone

Open the Pages URL in Safari → Share → **Add to Home Screen**, then connect once inside the home-screen app.
The home-screen app keeps its own storage, separate from Safari.
