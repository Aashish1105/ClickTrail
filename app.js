// =====================================================================
// ClickTrail — Step 1: Core Shell & Page Info
// Everything stays in this browser tab using sessionStorage.
// No backend or external services are used.
// =====================================================================

// Key used to store when this browser tab session started
const SESSION_START_KEY = "clicktrail_session_start";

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

// Get (or create) the session start timestamp stored in sessionStorage.
// sessionStorage keeps the value on page refresh, and clears it when the tab closes.
function getSessionStartTime() {
  let saved = sessionStorage.getItem(SESSION_START_KEY);

  if (!saved) {
    saved = new Date().toISOString();
    sessionStorage.setItem(SESSION_START_KEY, saved);
  }

  return new Date(saved);
}

// Show today's date in the top-right header (e.g., "Thu, 24 Dec 2026")
function renderCurrentDate() {
  const dateEl = document.getElementById("currentDate");
  if (!dateEl) return;

  const formatted = new Date().toLocaleDateString(undefined, {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric"
  });

  dateEl.textContent = formatted;
}

// Fill in the Page Info fields on both Overview and Visitor Details views
function renderPageInfo() {
  const pageTitle = document.title || "Untitled page";
  const pageUrl = window.location.href;
  const sessionStart = getSessionStartTime().toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });

  // Helper to update an element safely if it exists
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

// Switch between Overview, Activity Log, and Visitor Details views
function switchView(viewName) {
  const meta = VIEW_META[viewName];
  if (!meta) return;

  // Show the selected section and hide the others
  document.querySelectorAll(".view-section").forEach((section) => {
    const isTarget = section.id === `view-${viewName}`;
    section.hidden = !isTarget;
    section.classList.toggle("active", isTarget);
  });

  // Highlight the clicked sidebar button
  document.querySelectorAll(".nav-item").forEach((btn) => {
    const isActive = btn.dataset.view === viewName;
    btn.classList.toggle("active", isActive);
    if (isActive) {
      btn.setAttribute("aria-current", "page");
    } else {
      btn.removeAttribute("aria-current");
    }
  });

  // Update the top heading and subtitle
  document.getElementById("pageHeading").textContent = meta.title;
  document.getElementById("pageSubtitle").textContent = meta.subtitle;

  // Close the sidebar drawer automatically on mobile
  closeMobileSidebar();
}

// Open/close helpers for the mobile sidebar menu
function openMobileSidebar() {
  document.getElementById("sidebar").classList.add("open");
  document.getElementById("sidebarBackdrop").classList.add("open");
}

function closeMobileSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("sidebarBackdrop").classList.remove("open");
}

// Connect button click listeners and render initial data when the page loads
function init() {
  renderCurrentDate();
  renderPageInfo();

  // Sidebar navigation clicks
  document.querySelectorAll(".nav-item").forEach((button) => {
    button.addEventListener("click", () => {
      switchView(button.dataset.view);
    });
  });

  // Mobile menu toggle and backdrop click
  const menuToggle = document.getElementById("menuToggle");
  const backdrop = document.getElementById("sidebarBackdrop");
  if (menuToggle) menuToggle.addEventListener("click", openMobileSidebar);
  if (backdrop) backdrop.addEventListener("click", closeMobileSidebar);
}

document.addEventListener("DOMContentLoaded", init);
