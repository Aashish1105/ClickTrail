# ClickTrail

A privacy-first visitor activity tracker built with plain **HTML**, **CSS**, and **JavaScript**.

- No backend, database, or external services.
- All activity stays inside the current browser tab (`sessionStorage`).
- Location (when added) will be opt-in and display **latitude & longitude only**.

## Progress

- [x] **Step 1:** Core dashboard shell, navigation, and live Page Info
- [x] **Step 2:** Click tracking, scroll depth, event log, filters, search, CSV export, clear & pause
- [x] **Step 3:** Active time on page & tab visibility status
- [x] **Step 4:** Visitor details (screen size, browser, device, time zone)
- [x] **Step 5:** Opt-in location (latitude & longitude only)
- [x] **Step 6:** Activity timeline chart & most clicked list
- [x] **Step 7:** Light / dark theme (`feat/theme` branch)

## Features

- **Page info:** Current URL, page title, and session start time.
- **Events & clicks:** Tracks clicks, scroll depth milestones, and page lifecycle events in `sessionStorage`.
- **Active time & status:** Counts time only while the tab is visible and shows Active / Away / Paused status + tab-leave count.
- **Visitor details:** Screen size, live viewport size, browser, device/OS, time zone, and language.
- **Opt-in location:** Requests coordinates only when the user clicks **Allow Location**; displays latitude & longitude only with zero external API calls.
- **Timeline & insights:** 30-second stacked bar chart (with table view toggle) and **Most clicked** list.
- **Activity log tools:** Filter pills, real-time search, Export CSV, Clear, and Pause/Resume tracking.
- **Light / dark theme:** Saved in `localStorage` via the header toggle.

## Run locally

Open `index.html` directly in your browser, or run a simple local server in this folder:

```bash
python -m http.server 8000
```

Then visit `http://localhost:8000`.
