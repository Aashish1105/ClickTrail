// =====================================================================
// ClickTrail — Step 7: Light & Dark Theme (feat/theme branch)
// Activity stays in this browser tab using sessionStorage.
// Theme preference is saved in localStorage. No external services used.
// =====================================================================

// Key used in localStorage so your Light/Dark choice persists across tabs
const THEME_STORAGE_KEY = "clicktrail_theme";

// Keys used in sessionStorage (kept on refresh, cleared when tab closes)
const STORAGE_KEYS = {
  sessionStart: "clicktrail_session_start",
  events: "clicktrail_events",
  maxScroll: "clicktrail_max_scroll",
  isPaused: "clicktrail_is_paused",
  activeSeconds: "clicktrail_active_seconds",
  tabLeaves: "clicktrail_tab_leaves",
  location: "clicktrail_location"
};

// Titles and subtitles shown in the header for each sidebar tab
const VIEW_META = {
  overview: {
    title: "Activity Overview",
    subtitle: "A live look at what happens on this page."
  },
  log: {
    title: "Activity Log",
    subtitle: "Every event recorded in this session, newest first."
  },
  visitor: {
    title: "Visitor Details",
    subtitle: "Information read directly from your browser and tab."
  }
};

// Friendly labels for event types
const TYPE_LABELS = {
  click: "Click",
  scroll: "Scroll",
  page: "Page"
};

// In-memory state loaded from sessionStorage on startup
let events = [];
let maxScrollDepth = 0;
let isPaused = false;
let activeSeconds = 0;
let tabLeaves = 0;
let hiddenAt = null;
let isUnloading = false;
let savedLocation = null; // { lat: number, lon: number } or null
let locationStatusMessage = "";
let locationStatusIsError = false;
let activeFilter = "all";
let searchQuery = "";
let lastLoggedScrollDepth = 0;
let showTimelineAsTable = false;

// Track newly recorded event IDs so only new rows fade in on each table
const pendingNewRecentIds = new Set();
const pendingNewLogIds = new Set();

// Group events into 30-second buckets on the Activity Timeline
const TIMELINE_BUCKET_MS = 30 * 1000;
const MAX_TIMELINE_BUCKETS = 12;

// ----------------- Storage Helpers -----------------

function loadState() {
  // Load saved events array (newest events are stored at the front)
  try {
    const savedEvents = sessionStorage.getItem(STORAGE_KEYS.events);
    events = savedEvents ? JSON.parse(savedEvents) : [];
    if (!Array.isArray(events)) events = [];
  } catch {
    events = [];
  }

  // Load saved maximum scroll depth (0 to 100)
  const savedScroll = Number(sessionStorage.getItem(STORAGE_KEYS.maxScroll));
  maxScrollDepth = Number.isFinite(savedScroll) ? Math.min(100, Math.max(0, savedScroll)) : 0;
  lastLoggedScrollDepth = maxScrollDepth;

  // Load paused/active state
  isPaused = sessionStorage.getItem(STORAGE_KEYS.isPaused) === "true";

  // Load saved active time on page (in whole seconds) and tab-leave count
  const savedSeconds = Number(sessionStorage.getItem(STORAGE_KEYS.activeSeconds));
  activeSeconds = Number.isFinite(savedSeconds) && savedSeconds >= 0 ? Math.floor(savedSeconds) : 0;

  const savedLeaves = Number(sessionStorage.getItem(STORAGE_KEYS.tabLeaves));
  tabLeaves = Number.isFinite(savedLeaves) && savedLeaves >= 0 ? Math.floor(savedLeaves) : 0;

  // Load saved coordinates (latitude & longitude only) if the user previously shared them
  try {
    const rawLocation = sessionStorage.getItem(STORAGE_KEYS.location);
    const parsed = rawLocation ? JSON.parse(rawLocation) : null;
    if (
      parsed &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lon)
    ) {
      savedLocation = { lat: parsed.lat, lon: parsed.lon };
    } else {
      savedLocation = null;
    }
  } catch {
    savedLocation = null;
  }
}

function saveState() {
  sessionStorage.setItem(STORAGE_KEYS.events, JSON.stringify(events));
  sessionStorage.setItem(STORAGE_KEYS.maxScroll, String(maxScrollDepth));
  sessionStorage.setItem(STORAGE_KEYS.isPaused, String(isPaused));
  sessionStorage.setItem(STORAGE_KEYS.activeSeconds, String(activeSeconds));
  sessionStorage.setItem(STORAGE_KEYS.tabLeaves, String(tabLeaves));
  if (savedLocation) {
    sessionStorage.setItem(STORAGE_KEYS.location, JSON.stringify(savedLocation));
  } else {
    sessionStorage.removeItem(STORAGE_KEYS.location);
  }
}

// Get (or create) the session start timestamp stored in sessionStorage
function getSessionStartTime() {
  let saved = sessionStorage.getItem(STORAGE_KEYS.sessionStart);
  if (!saved) {
    saved = new Date().toISOString();
    sessionStorage.setItem(STORAGE_KEYS.sessionStart, saved);
  }
  return new Date(saved);
}

// ----------------- Formatting Helpers -----------------

function formatTime(isoString) {
  return new Date(isoString).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

// Format seconds into MM:SS (or H:MM:SS after 1 hour)
function formatDuration(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (n) => String(n).padStart(2, "0");

  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

// Human-friendly phrase for how long the user was away from the tab
function formatAwayDuration(seconds) {
  if (seconds < 1) return "less than a second";
  if (seconds === 1) return "1 second";
  if (seconds < 60) return `${seconds} seconds`;

  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  const minLabel = mins === 1 ? "1 minute" : `${mins} minutes`;
  if (rem === 0) return minLabel;
  return `${minLabel} ${rem}s`;
}

// Build a clean, readable description of whichever element the user clicked
function describeClickTarget(target) {
  if (!(target instanceof Element)) return "Page area";

  // Check if the click happened inside a button or link
  const button = target.closest("button");
  if (button) {
    // Clone the button and strip any count badge (e.g. sidebar event count)
    // so logs say "Button: Activity Log" instead of "Button: Activity Log 2"
    const clone = button.cloneNode(true);
    clone.querySelectorAll(".nav-badge").forEach((badge) => badge.remove());
    const text = clone.textContent.replace(/\s+/g, " ").trim();
    const ariaLabel = button.getAttribute("aria-label") || "";
    const label = text || ariaLabel;
    return label ? `Button: ${label}` : "Button";
  }

  const link = target.closest("a");
  if (link) {
    const text = link.textContent.replace(/\s+/g, " ").trim();
    return text ? `Link: ${text}` : "Link";
  }

  const input = target.closest("input, textarea, select");
  if (input) {
    const label = input.getAttribute("aria-label") || input.getAttribute("placeholder") || input.tagName;
    return `Field: ${label}`;
  }

  // Use a custom label on major dashboard cards when available
  const trackedCard = target.closest("[data-track-label]");
  if (trackedCard) {
    return trackedCard.dataset.trackLabel;
  }

  // Fallback: element tag or short text snippet
  const snippet = target.textContent.replace(/\s+/g, " ").trim().slice(0, 32);
  return snippet ? `${snippet}` : target.tagName.toLowerCase();
}

// ----------------- Event Recording -----------------

// Record a new event at the front of the list (so newest appears first)
function recordEvent(type, name, detail, options = {}) {
  const { force = false } = options;
  if (isPaused && !force) return;

  const newEvent = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type,
    name,
    detail,
    timestamp: new Date().toISOString()
  };

  events.unshift(newEvent);
  pendingNewRecentIds.add(newEvent.id);
  pendingNewLogIds.add(newEvent.id);

  // Keep the list capped at 500 events so sessionStorage stays fast and small
  if (events.length > 500) {
    events = events.slice(0, 500);
  }

  saveState();
  renderAll();
}

// Track clicks anywhere on the page
function handleDocumentClick(event) {
  // Ignore pause/clear buttons so pausing or clearing leaves the log clean
  if (
    event.target instanceof Element &&
    (event.target.closest("#pauseTrackingBtn") || event.target.closest('[data-action="clear-log"]'))
  ) {
    return;
  }
  const detail = describeClickTarget(event.target);
  recordEvent("click", "Click", detail);
}

// Calculate how far down the page the user has scrolled (0% to 100%)
function calculateScrollPercent() {
  const docHeight = document.documentElement.scrollHeight;
  const viewHeight = window.innerHeight;
  const maxScrollable = docHeight - viewHeight;

  // If the page fits completely on screen, treat scroll depth as 0%
  if (maxScrollable <= 0) return 0;

  const percent = Math.round(((window.scrollY || 0) / maxScrollable) * 100);
  return Math.min(100, Math.max(0, percent));
}

// Track scroll milestones so the log stays clean (every 10% gain, or reaching 100%)
let scrollTimer = null;
function handleScroll() {
  if (isPaused) return;

  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => {
    const current = calculateScrollPercent();
    if (current > maxScrollDepth) {
      maxScrollDepth = current;
      const reachedBottom = current >= 100 && lastLoggedScrollDepth < 100;
      const crossedMilestone = current - lastLoggedScrollDepth >= 10;

      if (reachedBottom || crossedMilestone) {
        lastLoggedScrollDepth = current;
        recordEvent("scroll", "Scrolled down", `Down to ${current}% of the page`);
      } else {
        // Still update the KPI progress bar smoothly even between milestones
        saveState();
        renderSummary();
      }
    }
  }, 150);
}

// ----------------- Active Time & Tab Visibility -----------------

// Tick once per second: add 1 second only while the tab is visible and not paused
function handleActiveTimerTick() {
  if (document.visibilityState === "visible" && !isPaused) {
    activeSeconds += 1;
    sessionStorage.setItem(STORAGE_KEYS.activeSeconds, String(activeSeconds));
    renderActiveTime();
  }
}

// React when the user switches to another tab/app or comes back
function handleVisibilityChange() {
  if (isUnloading) return;

  if (document.visibilityState === "hidden") {
    hiddenAt = Date.now();
    if (!isPaused) {
      tabLeaves += 1;
      recordEvent("page", "Tab away", "Switched away from this tab");
    } else {
      renderPageStatus();
    }
    return;
  }

  // User came back to this tab
  const awaySeconds = hiddenAt ? Math.round((Date.now() - hiddenAt) / 1000) : 0;
  hiddenAt = null;

  if (!isPaused) {
    recordEvent("page", "Tab active", `Back after ${formatAwayDuration(awaySeconds)}`);
  } else {
    renderPageStatus();
  }
}

// ----------------- Actions: Pause, Clear, Export CSV -----------------

function togglePauseTracking() {
  isPaused = !isPaused;
  saveState();

  if (isPaused) {
    recordEvent("page", "Tracking paused", "New clicks and scrolls will not be recorded", { force: true });
  } else {
    recordEvent("page", "Tracking resumed", "Recording clicks and scrolls again", { force: true });
  }
}

function clearActivityLog() {
  if (
    events.length === 0 &&
    maxScrollDepth === 0 &&
    activeSeconds === 0 &&
    tabLeaves === 0 &&
    !savedLocation
  ) {
    return;
  }

  const confirmed = window.confirm("Clear all recorded activity for this tab?");
  if (!confirmed) return;

  events = [];
  maxScrollDepth = 0;
  lastLoggedScrollDepth = 0;
  activeSeconds = 0;
  tabLeaves = 0;
  hiddenAt = null;
  savedLocation = null;
  locationStatusMessage = "";
  locationStatusIsError = false;
  pendingNewRecentIds.clear();
  pendingNewLogIds.clear();
  saveState();
  renderAll();
  renderLocation();
}

// Safely wrap CSV values in quotes and escape any internal quotes
function csvCell(value) {
  const safe = String(value ?? "").replace(/"/g, '""');
  return `"${safe}"`;
}

function exportCsv() {
  const rows = [
    ["Event", "Detail", "Time", "Type"],
    ...events.map((item) => [
      item.name,
      item.detail,
      formatTime(item.timestamp),
      TYPE_LABELS[item.type] || item.type
    ])
  ];

  const csvContent = rows.map((row) => row.map(csvCell).join(",")).join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = "clicktrail-activity.csv";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ----------------- Visitor Details Detection -----------------

// Detect the browser name (and major version when available) from the user agent.
// Order matters because Edge and Opera also include "Chrome" in their user agent string.
function detectBrowser() {
  const ua = navigator.userAgent || "";

  const rules = [
    { name: "Edge", pattern: /Edg\/(\d+)/ },
    { name: "Opera", pattern: /OPR\/(\d+)/ },
    { name: "Samsung Internet", pattern: /SamsungBrowser\/(\d+)/ },
    { name: "Firefox", pattern: /Firefox\/(\d+)/ },
    { name: "Chrome", pattern: /(?:Chrome|CriOS)\/(\d+)/ },
    { name: "Safari", pattern: /Version\/(\d+).*Safari/ }
  ];

  for (const rule of rules) {
    const match = ua.match(rule.pattern);
    if (match) {
      return `${rule.name} ${match[1]}`;
    }
  }

  return "Unknown browser";
}

// Detect the operating system using userAgentData first, then userAgent fallback
function detectOS() {
  const platform = (navigator.userAgentData && navigator.userAgentData.platform) || "";
  const ua = navigator.userAgent || "";
  const source = `${platform} ${ua}`;

  if (/android/i.test(source)) return "Android";
  if (/iphone|ipad|ipod/i.test(source)) return "iOS";
  if (/cros/i.test(source)) return "Chrome OS";
  if (/win/i.test(source)) return "Windows";
  if (/mac/i.test(source)) return "macOS";
  if (/linux/i.test(source)) return "Linux";

  return "Unknown OS";
}

// Detect whether the visitor is on a desktop, tablet, or mobile device
function detectDeviceType() {
  const ua = navigator.userAgent || "";

  if (/ipad|tablet/i.test(ua)) return "Tablet";
  if ((navigator.userAgentData && navigator.userAgentData.mobile) || /mobi|android|iphone|ipod/i.test(ua)) {
    return "Mobile";
  }

  return "Desktop";
}

// Read the browser's time zone without calling any external service
function getTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Unavailable";
  } catch {
    return "Unavailable";
  }
}

// Update only the live viewport size (called on load and whenever the window is resized)
function renderViewportSize() {
  const viewportEl = document.getElementById("detailViewportSize");
  if (viewportEl) {
    viewportEl.textContent = `${window.innerWidth} × ${window.innerHeight}`;
  }
}

// Fill in Visitor Snapshot (Overview) and full Visitor Details view
function renderVisitorDetails() {
  const screenSize = `${window.screen.width} × ${window.screen.height}`;
  const browser = detectBrowser();
  const device = `${detectDeviceType()}, ${detectOS()}`;
  const timeZone = getTimeZone();
  const language = navigator.language || "Unavailable";

  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };

  // Overview snapshot card
  setText("snapScreenSize", screenSize);
  setText("snapBrowser", browser);
  setText("snapDevice", device);
  setText("snapTimeZone", timeZone);

  // Full Visitor Details view
  setText("detailScreenSize", screenSize);
  setText("detailBrowser", browser);
  setText("detailDevice", device);
  setText("detailTimeZone", timeZone);
  setText("detailLanguage", language);

  renderViewportSize();
  renderLocation();
}

// ----------------- Opt-in Location (Latitude & Longitude Only) -----------------

// Render coordinates (or "Not shared") on both Overview snapshot and Visitor Details.
// No external geocoding or map service is ever called.
function renderLocation() {
  const snapEl = document.getElementById("snapLocation");
  const detailEl = document.getElementById("detailLocation");
  const allowBtn = document.getElementById("allowLocationBtn");
  const clearBtn = document.getElementById("clearLocationBtn");
  const msgEl = document.getElementById("locationMessage");

  if (savedLocation) {
    const lat = savedLocation.lat.toFixed(5);
    const lon = savedLocation.lon.toFixed(5);
    const coordsText = `${lat}, ${lon}`;
    if (snapEl) {
      snapEl.textContent = coordsText;
      snapEl.classList.remove("muted");
    }
    if (detailEl) {
      detailEl.textContent = `Lat ${lat}, Lon ${lon}`;
    }
    if (allowBtn) allowBtn.textContent = "Update Location";
    if (clearBtn) clearBtn.hidden = false;
  } else {
    if (snapEl) {
      snapEl.textContent = "Not shared";
      snapEl.classList.add("muted");
    }
    if (detailEl) {
      detailEl.textContent = "Not shared";
    }
    if (allowBtn) allowBtn.textContent = "Allow Location";
    if (clearBtn) clearBtn.hidden = true;
  }

  if (msgEl) {
    msgEl.textContent = locationStatusMessage;
    msgEl.hidden = !locationStatusMessage;
    msgEl.classList.toggle("is-error", locationStatusIsError);
  }
}

// Request coordinates ONLY when the user clicks "Allow Location"
function requestLocation() {
  const allowBtn = document.getElementById("allowLocationBtn");

  if (!("geolocation" in navigator)) {
    locationStatusMessage = "Geolocation is not supported in this browser.";
    locationStatusIsError = true;
    renderLocation();
    return;
  }

  if (allowBtn) allowBtn.disabled = true;
  locationStatusMessage = "Waiting for browser permission...";
  locationStatusIsError = false;
  renderLocation();

  navigator.geolocation.getCurrentPosition(
    (position) => {
      savedLocation = {
        lat: position.coords.latitude,
        lon: position.coords.longitude
      };
      locationStatusMessage = "Saved in this browser tab only (no external service used).";
      locationStatusIsError = false;
      if (allowBtn) allowBtn.disabled = false;
      saveState();
      renderLocation();
      recordEvent("page", "Location shared", "Latitude and longitude saved locally in this tab");
    },
    (error) => {
      if (allowBtn) allowBtn.disabled = false;
      let reason = "Could not get your location.";
      if (error.code === error.PERMISSION_DENIED) {
        reason = "Location permission was denied.";
      } else if (error.code === error.POSITION_UNAVAILABLE) {
        reason = "Location information is unavailable right now.";
      } else if (error.code === error.TIMEOUT) {
        reason = "Location request timed out. Please try again.";
      }
      locationStatusMessage = reason;
      locationStatusIsError = true;
      renderLocation();
      recordEvent("page", "Location not shared", reason);
    },
    {
      enableHighAccuracy: false,
      timeout: 10000,
      maximumAge: 60000
    }
  );
}

// Remove stored coordinates from this tab
function clearLocation() {
  savedLocation = null;
  locationStatusMessage = "Location removed from this tab.";
  locationStatusIsError = false;
  saveState();
  renderLocation();
  recordEvent("page", "Location cleared", "Removed saved latitude and longitude");
}

// ----------------- Light / Dark Theme -----------------

// Read saved theme (or fall back to the visitor's system preference)
function getPreferredTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // Ignore storage errors in restricted contexts
  }
  const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  return prefersDark ? "dark" : "light";
}

// Apply the theme to <html> and update the toggle button labels
function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.setAttribute("data-theme", theme);

  const toggleBtn = document.getElementById("themeToggleBtn");
  if (toggleBtn) {
    const nextLabel = isDark ? "Switch to light theme" : "Switch to dark theme";
    toggleBtn.setAttribute("aria-label", nextLabel);
    toggleBtn.setAttribute("title", nextLabel);
    toggleBtn.setAttribute("aria-pressed", String(isDark));
  }
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  const next = current === "dark" ? "light" : "dark";
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Ignore storage errors
  }
  applyTheme(next);
}

// ----------------- Rendering -----------------

function renderCurrentDate() {
  const dateEl = document.getElementById("currentDate");
  if (!dateEl) return;

  dateEl.textContent = new Date().toLocaleDateString(undefined, {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
}

function renderPageInfo() {
  const pageTitle = document.title || "Untitled page";
  const pageUrl = window.location.href;
  const sessionStart = getSessionStartTime().toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });

  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };

  setText("overviewPageTitle", pageTitle);
  setText("overviewPageUrl", pageUrl);
  setText("overviewSessionStart", sessionStart);

  setText("detailPageTitle", pageTitle);
  setText("detailPageUrl", pageUrl);
  setText("detailSessionStart", sessionStart);
}

function renderPauseState() {
  const pauseBtn = document.getElementById("pauseTrackingBtn");
  const pauseIcon = document.getElementById("pauseIcon");
  const pauseLabel = document.getElementById("pauseLabel");
  const banner = document.getElementById("pausedBanner");
  const pill = document.getElementById("trackingStatusPill");

  if (pauseBtn) {
    pauseBtn.setAttribute("aria-pressed", String(isPaused));
    pauseBtn.classList.toggle("is-paused", isPaused);
  }
  if (pauseIcon) pauseIcon.textContent = isPaused ? "▶" : "||";
  if (pauseLabel) pauseLabel.textContent = isPaused ? "Resume tracking" : "Pause tracking";
  if (banner) banner.hidden = !isPaused;
  if (pill) {
    pill.textContent = isPaused ? "Paused" : "Tracking";
    pill.classList.toggle("paused", isPaused);
  }
}

function renderActiveTime() {
  const timeEl = document.getElementById("kpiTimeOnPage");
  const hintEl = document.getElementById("kpiTimeHint");
  if (timeEl) timeEl.textContent = formatDuration(activeSeconds);
  if (hintEl) {
    hintEl.textContent = isPaused
      ? "Timer paused while tracking is paused"
      : "Counted while this tab is visible";
  }
}

function renderPageStatus() {
  const dot = document.getElementById("statusDot");
  const text = document.getElementById("statusText");
  const leavesEl = document.getElementById("kpiTabLeaves");

  const isHidden = document.visibilityState === "hidden";

  if (dot && text) {
    dot.classList.remove("is-active", "is-away", "is-paused");
    if (isPaused) {
      dot.classList.add("is-paused");
      text.textContent = "Paused";
    } else if (isHidden) {
      dot.classList.add("is-away");
      text.textContent = "Away";
    } else {
      dot.classList.add("is-active");
      text.textContent = "Active";
    }
  }

  if (leavesEl) {
    const noun = tabLeaves === 1 ? "time" : "times";
    leavesEl.textContent = `You have left this tab ${tabLeaves} ${noun}`;
  }
}

function renderSummary() {
  const clickEvents = events.filter((e) => e.type === "click");
  const scrollEvents = events.filter((e) => e.type === "scroll");
  const pageEvents = events.filter((e) => e.type === "page");

  // Update sidebar badge & filter pill counts
  document.getElementById("navEventCount").textContent = String(events.length);
  document.getElementById("countAll").textContent = String(events.length);
  document.getElementById("countClicks").textContent = String(clickEvents.length);
  document.getElementById("countScrolls").textContent = String(scrollEvents.length);
  document.getElementById("countPage").textContent = String(pageEvents.length);

  // Update Overview KPI cards
  document.getElementById("kpiTotalClicks").textContent = String(clickEvents.length);
  document.getElementById("kpiLastClick").textContent = clickEvents.length
    ? `Last click at ${formatTime(clickEvents[0].timestamp)}`
    : "No clicks yet";

  document.getElementById("kpiScrollDepth").textContent = `${maxScrollDepth}%`;
  document.getElementById("scrollProgressBar").style.width = `${maxScrollDepth}%`;

  renderActiveTime();
  renderPageStatus();
}

// Create a table row safely using textContent (avoids HTML injection issues)
function buildEventRow(item) {
  const tr = document.createElement("tr");

  const nameTd = document.createElement("td");
  nameTd.className = "event-name";
  nameTd.textContent = item.name;

  const detailTd = document.createElement("td");
  detailTd.className = "event-detail";
  detailTd.textContent = item.detail;

  const timeTd = document.createElement("td");
  timeTd.className = "event-time";
  timeTd.textContent = formatTime(item.timestamp);

  const typeTd = document.createElement("td");
  const badge = document.createElement("span");
  badge.className = `type-badge type-${item.type}`;
  badge.textContent = TYPE_LABELS[item.type] || item.type;
  typeTd.appendChild(badge);

  tr.append(nameTd, detailTd, timeTd, typeTd);
  return tr;
}

// Update a table body in place so existing rows stay untouched and only new rows fade in
function reconcileEventTable(tbody, items, pendingNewIds) {
  const existingRows = new Map();
  Array.from(tbody.children).forEach((row) => {
    if (row.dataset.eventId) {
      existingRows.set(row.dataset.eventId, row);
    }
  });

  const keepIds = new Set();
  items.forEach((item, index) => {
    keepIds.add(item.id);
    let tr = existingRows.get(item.id);

    if (!tr) {
      tr = buildEventRow(item);
      tr.dataset.eventId = item.id;
      if (pendingNewIds.has(item.id)) {
        tr.classList.add("row-new");
      }
    }

    pendingNewIds.delete(item.id);

    if (tbody.children[index] !== tr) {
      tbody.insertBefore(tr, tbody.children[index] || null);
    }
  });

  // Remove rows that are no longer in the top 8 or no longer match filters/search
  existingRows.forEach((row, id) => {
    if (!keepIds.has(id)) {
      row.remove();
    }
  });
}

function renderRecentActivity() {
  const tbody = document.getElementById("recentActivityBody");
  const emptyEl = document.getElementById("recentEmptyState");
  const latest = events.slice(0, 8);

  reconcileEventTable(tbody, latest, pendingNewRecentIds);
  emptyEl.hidden = latest.length > 0;
}

function renderFullLog() {
  const tbody = document.getElementById("fullLogBody");
  const emptyEl = document.getElementById("fullLogEmptyState");
  const query = searchQuery.trim().toLowerCase();

  const filtered = events.filter((item) => {
    const matchesType = activeFilter === "all" || item.type === activeFilter;
    if (!matchesType) return false;
    if (!query) return true;

    const haystack = `${item.name} ${item.detail} ${TYPE_LABELS[item.type] || item.type}`.toLowerCase();
    return haystack.includes(query);
  });

  reconcileEventTable(tbody, filtered, pendingNewLogIds);
  emptyEl.hidden = filtered.length > 0;
}

function renderAll() {
  renderPauseState();
  renderSummary();
  renderRecentActivity();
  renderFullLog();
  renderTimeline();
  renderMostClicked();
}

// ----------------- Activity Timeline & Most Clicked -----------------

// Build 30-second buckets spanning from the oldest event to the newest event
function buildTimelineBuckets() {
  if (events.length === 0) return [];

  const timestamps = events.map((e) => new Date(e.timestamp).getTime());
  const newestMs = Math.max(...timestamps);
  const oldestMs = Math.min(...timestamps);

  // Align bucket edges to clean 30-second boundaries
  const endBucketStart = Math.floor(newestMs / TIMELINE_BUCKET_MS) * TIMELINE_BUCKET_MS;
  const earliestBucketStart = Math.floor(oldestMs / TIMELINE_BUCKET_MS) * TIMELINE_BUCKET_MS;

  // Keep at most MAX_TIMELINE_BUCKETS recent buckets so the chart stays readable
  const windowStart = Math.max(
    earliestBucketStart,
    endBucketStart - (MAX_TIMELINE_BUCKETS - 1) * TIMELINE_BUCKET_MS
  );

  const buckets = [];
  for (let start = windowStart; start <= endBucketStart; start += TIMELINE_BUCKET_MS) {
    buckets.push({
      startMs: start,
      label: formatTime(new Date(start).toISOString()),
      click: 0,
      scroll: 0,
      page: 0,
      total: 0
    });
  }

  // Place each event into its matching 30-second bucket
  events.forEach((event) => {
    const ms = new Date(event.timestamp).getTime();
    if (ms < windowStart || ms > endBucketStart + TIMELINE_BUCKET_MS) return;

    const index = Math.floor((ms - windowStart) / TIMELINE_BUCKET_MS);
    const bucket = buckets[index];
    if (!bucket) return;

    if (event.type === "click" || event.type === "scroll" || event.type === "page") {
      bucket[event.type] += 1;
      bucket.total += 1;
    }
  });

  return buckets;
}

function renderTimeline() {
  const subtitleEl = document.getElementById("timelineSubtitle");
  const legendEl = document.getElementById("timelineLegend");
  const chartWrap = document.getElementById("timelineChartWrap");
  const yAxisEl = document.getElementById("timelineYAxis");
  const barsEl = document.getElementById("timelineBars");
  const xLabelsEl = document.getElementById("timelineXLabels");
  const tableWrap = document.getElementById("timelineTableWrap");
  const tableBody = document.getElementById("timelineTableBody");
  const emptyEl = document.getElementById("timelineEmptyState");
  const toggleBtn = document.getElementById("toggleTimelineViewBtn");

  if (!chartWrap || !barsEl || !tableWrap || !tableBody) return;

  const buckets = buildTimelineBuckets();
  const hasData = buckets.length > 0;

  if (toggleBtn) {
    toggleBtn.textContent = showTimelineAsTable ? "Show as chart" : "Show as table";
    toggleBtn.setAttribute("aria-pressed", String(showTimelineAsTable));
  }

  if (!hasData) {
    if (subtitleEl) subtitleEl.textContent = "Events per 30 seconds.";
    if (legendEl) legendEl.hidden = true;
    chartWrap.hidden = true;
    tableWrap.hidden = true;
    barsEl.innerHTML = "";
    xLabelsEl.innerHTML = "";
    tableBody.innerHTML = "";
    if (emptyEl) emptyEl.hidden = false;
    return;
  }

  if (emptyEl) emptyEl.hidden = true;
  if (subtitleEl) subtitleEl.textContent = `Events per 30 seconds, since ${buckets[0].label}`;
  if (legendEl) legendEl.hidden = showTimelineAsTable;
  chartWrap.hidden = showTimelineAsTable;
  tableWrap.hidden = !showTimelineAsTable;

  // Render stacked bar chart in place so only new/changed bars animate
  const maxTotal = Math.max(1, ...buckets.map((b) => b.total));
  const midLabel = maxTotal > 1 ? Math.ceil(maxTotal / 2) : "";

  yAxisEl.innerHTML = "";
  [maxTotal, midLabel, 0].forEach((tick) => {
    const span = document.createElement("span");
    span.textContent = String(tick);
    yAxisEl.appendChild(span);
  });

  const existingCols = new Map();
  Array.from(barsEl.children).forEach((col) => {
    if (col.dataset.bucketKey) {
      existingCols.set(col.dataset.bucketKey, col);
    }
  });

  const keepKeys = new Set();
  buckets.forEach((bucket, index) => {
    const key = String(bucket.startMs);
    keepKeys.add(key);

    let col = existingCols.get(key);
    if (!col) {
      col = document.createElement("div");
      col.className = "timeline-col";
      col.dataset.bucketKey = key;
    }

    if (bucket.total > 0) {
      const targetHeightPct = (bucket.total / maxTotal) * 100;
      let stack = col.querySelector(".timeline-stack");
      const isNewStack = !stack;

      if (isNewStack) {
        stack = document.createElement("div");
        stack.className = "timeline-stack";
        stack.style.height = "0%";
        col.appendChild(stack);
      }

      stack.title = `${bucket.label} — Clicks: ${bucket.click}, Scrolls: ${bucket.scroll}, Page: ${bucket.page}`;

      // Keep segments in bottom-to-top order (column-reverse): Clicks, Scrolls, Page
      let segIndex = 0;
      ["click", "scroll", "page"].forEach((type) => {
        let seg = stack.querySelector(`[data-seg-type="${type}"]`);
        if (bucket[type] === 0) {
          if (seg) seg.remove();
          return;
        }
        const segPct = `${(bucket[type] / bucket.total) * 100}%`;
        if (!seg) {
          seg = document.createElement("div");
          seg.className = `timeline-seg seg-${type}`;
          seg.dataset.segType = type;
          seg.style.height = segPct;
        } else if (seg.style.height !== segPct) {
          seg.style.height = segPct;
        }
        if (stack.children[segIndex] !== seg) {
          stack.insertBefore(seg, stack.children[segIndex] || null);
        }
        segIndex += 1;
      });

      if (isNewStack) {
        // Double rAF guarantees the browser paints 0% before transitioning up
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            stack.style.height = `${targetHeightPct}%`;
          });
        });
      } else {
        const nextHeight = `${targetHeightPct}%`;
        if (stack.style.height !== nextHeight) {
          stack.style.height = nextHeight;
        }
      }
    }

    if (barsEl.children[index] !== col) {
      barsEl.insertBefore(col, barsEl.children[index] || null);
    }
  });

  // Remove columns that fell outside the recent 12-bucket window
  existingCols.forEach((col, key) => {
    if (!keepKeys.has(key)) {
      col.remove();
    }
  });

  // Show up to 4 evenly spaced time labels along the X-axis so they never overlap
  xLabelsEl.innerHTML = "";
  const labelIndices = new Set([0, buckets.length - 1]);
  if (buckets.length >= 4) {
    labelIndices.add(Math.floor((buckets.length - 1) / 3));
    labelIndices.add(Math.floor(((buckets.length - 1) * 2) / 3));
  }
  Array.from(labelIndices)
    .sort((a, b) => a - b)
    .forEach((idx) => {
      const span = document.createElement("span");
      span.textContent = buckets[idx].label;
      xLabelsEl.appendChild(span);
    });

  // Render table view (newest bucket first)
  tableBody.innerHTML = "";
  [...buckets].reverse().forEach((bucket) => {
    const tr = document.createElement("tr");

    const cells = [bucket.label, bucket.click, bucket.scroll, bucket.page, bucket.total];
    cells.forEach((val) => {
      const td = document.createElement("td");
      td.textContent = String(val);
      tr.appendChild(td);
    });

    tableBody.appendChild(tr);
  });
}

function renderMostClicked() {
  const listEl = document.getElementById("mostClickedList");
  const emptyEl = document.getElementById("mostClickedEmptyState");
  if (!listEl || !emptyEl) return;

  // Count how many times each element label was clicked
  const counts = new Map();
  events.forEach((event) => {
    if (event.type !== "click") return;
    const label = event.detail || "Page area";
    counts.set(label, (counts.get(label) || 0) + 1);
  });

  const sorted = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  if (sorted.length === 0) {
    listEl.innerHTML = "";
    emptyEl.hidden = false;
    return;
  }

  emptyEl.hidden = true;
  const topCount = sorted[0][1];

  // Update items in place so unchanged bars stay still and only new/changed bars animate
  const existingItems = new Map();
  Array.from(listEl.children).forEach((li) => {
    if (li.dataset.label) {
      existingItems.set(li.dataset.label, li);
    }
  });

  const keepLabels = new Set();
  sorted.forEach(([label, count], index) => {
    keepLabels.add(label);
    const targetWidth = `${(count / topCount) * 100}%`;
    let li = existingItems.get(label);

    if (!li) {
      li = document.createElement("li");
      li.className = "most-clicked-item";
      li.dataset.label = label;

      const row = document.createElement("div");
      row.className = "most-clicked-row";

      const labelSpan = document.createElement("span");
      labelSpan.className = "most-clicked-label";
      labelSpan.textContent = label;
      labelSpan.title = label;

      const countSpan = document.createElement("span");
      countSpan.className = "most-clicked-count";
      countSpan.textContent = String(count);

      row.append(labelSpan, countSpan);

      const track = document.createElement("div");
      track.className = "most-clicked-bar-track";
      const fill = document.createElement("div");
      fill.className = "most-clicked-bar-fill";
      fill.style.width = "0%";
      track.appendChild(fill);

      li.append(row, track);
      // Double rAF guarantees the browser paints 0% before sliding to targetWidth
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          fill.style.width = targetWidth;
        });
      });
    } else {
      const countSpan = li.querySelector(".most-clicked-count");
      const fill = li.querySelector(".most-clicked-bar-fill");
      if (countSpan && countSpan.textContent !== String(count)) {
        countSpan.textContent = String(count);
      }
      if (fill && fill.style.width !== targetWidth) {
        fill.style.width = targetWidth;
      }
    }

    if (listEl.children[index] !== li) {
      listEl.insertBefore(li, listEl.children[index] || null);
    }
  });

  // Remove items that fell out of the top 6
  existingItems.forEach((li, label) => {
    if (!keepLabels.has(label)) {
      li.remove();
    }
  });
}

// ----------------- Navigation -----------------

function switchView(viewName) {
  const meta = VIEW_META[viewName];
  if (!meta) return;

  document.querySelectorAll(".view-section").forEach((section) => {
    const isTarget = section.id === `view-${viewName}`;
    section.hidden = !isTarget;
    section.classList.toggle("active", isTarget);
  });

  document.querySelectorAll(".nav-item").forEach((btn) => {
    const isActive = btn.dataset.view === viewName;
    btn.classList.toggle("active", isActive);
    if (isActive) {
      btn.setAttribute("aria-current", "page");
    } else {
      btn.removeAttribute("aria-current");
    }
  });

  document.getElementById("pageHeading").textContent = meta.title;
  document.getElementById("pageSubtitle").textContent = meta.subtitle;
  closeMobileSidebar();
}

function openMobileSidebar() {
  document.getElementById("sidebar").classList.add("open");
  document.getElementById("sidebarBackdrop").classList.add("open");
}

function closeMobileSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("sidebarBackdrop").classList.remove("open");
}

// ----------------- Startup -----------------

function init() {
  applyTheme(getPreferredTheme());
  loadState();
  renderCurrentDate();
  renderPageInfo();
  renderVisitorDetails();

  // Log a page event when the tab opens or refreshes (if not paused)
  if (!isPaused) {
    if (events.length === 0) {
      recordEvent("page", "Page opened", "Started tracking in this browser tab");
    } else {
      recordEvent("page", "Page opened again", "Earlier activity in this tab was kept");
    }
  } else {
    renderAll();
  }

  // Sidebar navigation clicks
  document.querySelectorAll(".nav-item").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.view));
  });

  // Theme toggle button (light / dark mode)
  const themeToggleBtn = document.getElementById("themeToggleBtn");
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener("click", toggleTheme);
  }

  // Pause / resume tracking button
  document.getElementById("pauseTrackingBtn").addEventListener("click", togglePauseTracking);

  // Category filter pills in Activity Log
  document.querySelectorAll(".pill[data-filter]").forEach((pill) => {
    pill.addEventListener("click", () => {
      activeFilter = pill.dataset.filter;
      document.querySelectorAll(".pill[data-filter]").forEach((p) => {
        p.classList.toggle("active", p === pill);
      });
      renderFullLog();
    });
  });

  // Search box in Activity Log
  document.getElementById("searchEventsInput").addEventListener("input", (e) => {
    searchQuery = e.target.value;
    renderFullLog();
  });

  // Export CSV and Clear buttons (available on both Overview and Activity Log)
  document.querySelectorAll('[data-action="export-csv"]').forEach((btn) => {
    btn.addEventListener("click", exportCsv);
  });
  document.querySelectorAll('[data-action="clear-log"]').forEach((btn) => {
    btn.addEventListener("click", clearActivityLog);
  });

  // Mobile sidebar controls
  document.getElementById("menuToggle").addEventListener("click", openMobileSidebar);
  document.getElementById("sidebarBackdrop").addEventListener("click", closeMobileSidebar);

  // Shortcut button on Visitor Snapshot card
  const seeAllVisitorBtn = document.getElementById("seeAllVisitorBtn");
  if (seeAllVisitorBtn) {
    seeAllVisitorBtn.addEventListener("click", () => switchView("visitor"));
  }

  // Toggle between visual timeline chart and table view
  const toggleTimelineViewBtn = document.getElementById("toggleTimelineViewBtn");
  if (toggleTimelineViewBtn) {
    toggleTimelineViewBtn.addEventListener("click", () => {
      showTimelineAsTable = !showTimelineAsTable;
      renderTimeline();
    });
  }

  // Opt-in location buttons (Visitor Details view)
  const allowLocationBtn = document.getElementById("allowLocationBtn");
  const clearLocationBtn = document.getElementById("clearLocationBtn");
  if (allowLocationBtn) allowLocationBtn.addEventListener("click", requestLocation);
  if (clearLocationBtn) clearLocationBtn.addEventListener("click", clearLocation);

  // Ignore visibilitychange triggered while the page is refreshing/unloading
  window.addEventListener("pagehide", () => {
    isUnloading = true;
  });
  window.addEventListener("pageshow", () => {
    isUnloading = false;
  });

  // Global click, scroll, resize, and tab visibility trackers
  document.addEventListener("click", handleDocumentClick);
  window.addEventListener("scroll", handleScroll, { passive: true });
  window.addEventListener("resize", renderViewportSize);
  document.addEventListener("visibilitychange", handleVisibilityChange);

  // Run the active-time timer once every second
  setInterval(handleActiveTimerTick, 1000);
}

document.addEventListener("DOMContentLoaded", init);
