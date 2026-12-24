# ClickTrail

A privacy-first visitor activity tracker built with plain **HTML**, **CSS**, and **JavaScript**.

- No backend, database, or external services.
- All activity stays inside the current browser tab (`sessionStorage`).
- Location (when added) will be opt-in and display **latitude & longitude only**.

## Progress

- [x] **Step 1:** Core dashboard shell, navigation, and live Page Info
- [x] **Step 2:** Click tracking, scroll depth, event log, filters, search, CSV export, clear & pause
- [ ] **Step 3:** Active time on page & tab visibility status
- [ ] **Step 4:** Visitor details (screen size, browser, device, time zone)
- [ ] **Step 5:** Opt-in location (latitude & longitude only)
- [ ] **Step 6:** Activity timeline chart & most clicked list
- [ ] **Step 7:** Light / dark theme (`feat/theme` branch)

## Run locally

Open `index.html` directly in your browser, or run a simple local server in this folder:

```bash
python -m http.server 8000
```

Then visit `http://localhost:8000`.
