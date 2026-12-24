// =====================================================================
// ClickTrail — Step 2: Click Tracking, Scroll Depth & Activity Log
// Everything stays in this browser tab using sessionStorage.
// No backend or external services are used.
// =====================================================================

// Keys used in sessionStorage (kept on refresh, cleared when tab closes)
const STORAGE_KEYS = {
  sessionStart: "clicktrail_session_start",
  events: "clicktrail_events",
  maxScroll: "clicktrail_max_scroll",
  isPaused: "clicktrail_is_paused"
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
let activeFilter = "all";
let searchQuery = "";
let lastLoggedScrollDepth = 0;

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
}

function saveState() {
  sessionStorage.setItem(STORAGE_KEYS.events, JSON.stringify(events));
  sessionStorage.setItem(STORAGE_KEYS.maxScroll, String(maxScrollDepth));
  sessionStorage.setItem(STORAGE_KEYS.isPaused, String(isPaused));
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

// Build a clean, readable description of whichever element the user clicked
function describeClickTarget(target) {
  if (!(target instanceof Element)) return "Page area";

  // Check if the click happened inside a button or link
  const button = target.closest("button");
  if (button) {
    const text = button.textContent.replace(/\s+/g, " ").trim();
    return text ? `Button: ${text}` : "Button";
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

  events.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type,
    name,
    detail,
    timestamp: new Date().toISOString()
  });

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
  if (events.length === 0 && maxScrollDepth === 0) return;

  const confirmed = window.confirm("Clear all recorded activity for this tab?");
  if (!confirmed) return;

  events = [];
  maxScrollDepth = 0;
  lastLoggedScrollDepth = 0;
  saveState();
  renderAll();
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

function renderRecentActivity() {
  const tbody = document.getElementById("recentActivityBody");
  const emptyEl = document.getElementById("recentEmptyState");
  const latest = events.slice(0, 8);

  tbody.innerHTML = "";
  latest.forEach((item) => tbody.appendChild(buildEventRow(item)));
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

  tbody.innerHTML = "";
  filtered.forEach((item) => tbody.appendChild(buildEventRow(item)));
  emptyEl.hidden = filtered.length > 0;
}

function renderAll() {
  renderPauseState();
  renderSummary();
  renderRecentActivity();
  renderFullLog();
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
  loadState();
  renderCurrentDate();
  renderPageInfo();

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

  // Global click and scroll trackers
  document.addEventListener("click", handleDocumentClick);
  window.addEventListener("scroll", handleScroll, { passive: true });
}

document.addEventListener("DOMContentLoaded", init);
