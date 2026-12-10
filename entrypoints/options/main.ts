// MuxCut options page logic
import { MUXCUT_VERSION } from "./version";
const CATEGORIES = [
  { id: "sponsor", label: "Sponsor", defaultAction: "skip", defaultColor: "#00d400" },
  { id: "selfpromo", label: "Self Promotion", defaultAction: "skip", defaultColor: "#ffff00" },
  { id: "interaction", label: "Interaction Reminder", defaultAction: "skip", defaultColor: "#cc00ff" },
  { id: "intro", label: "Intro", defaultAction: "skip", defaultColor: "#00ffff" },
  { id: "outro", label: "Outro", defaultAction: "skip", defaultColor: "#0202ed" },
  { id: "preview", label: "Preview/Recap", defaultAction: "skip", defaultColor: "#008fd6" },
  { id: "filler", label: "Filler", defaultAction: "skip", defaultColor: "#7300ff" },
  { id: "music_offtopic", label: "Music: Off Topic", defaultAction: "skip", defaultColor: "#ff9900" },
  { id: "exclusive_access", label: "Exclusive Access", defaultAction: "disable", defaultColor: "#a7b2c2" },
  { id: "poi_highlight", label: "Highlight", defaultAction: "disable", defaultColor: "#4c8dff" },
  { id: "hook", label: "Hook", defaultAction: "disable", defaultColor: "#a7b2c2" }
];

const ACTIONS = [
  { id: "skip", label: "Skip" },
  { id: "mute", label: "Mute" },
  { id: "disable", label: "Do Nothing" }
];

const STORAGE_KEY = "muxcutCategoryActions";
const COLOR_STORAGE_KEY = "muxcutCategoryColors";

const storage = (globalThis as any).browser?.storage ?? (globalThis as any).chrome?.storage;

async function loadActions(): Promise<Record<string, string>> {
  if (!storage?.sync) return {};
  const result = await storage.sync.get(STORAGE_KEY);
  return (result[STORAGE_KEY] as Record<string, string>) ?? {};
}

async function loadColors(): Promise<Record<string, string>> {
  if (!storage?.sync) return {};
  const result = await storage.sync.get(COLOR_STORAGE_KEY);
  return (result[COLOR_STORAGE_KEY] as Record<string, string>) ?? {};
}

async function saveColor(categoryId: string, color: string) {
  if (!storage?.sync) return;
  const colors = await loadColors();
  colors[categoryId] = color;
  await storage.sync.set({ [COLOR_STORAGE_KEY]: colors });
}

async function saveAction(categoryId: string, action: string) {
  if (!storage?.sync) return;
  const actions = await loadActions();
  actions[categoryId] = action;
  await storage.sync.set({ [STORAGE_KEY]: actions });
}

function renderCategoryRows(actions: Record<string, string>, colors: Record<string, string>) {
  const container = document.getElementById("categorySettings");
  if (!container) return;
  container.innerHTML = "";
  CATEGORIES.forEach((cat) => {
    const row = document.createElement("div");
    row.className = "category-row";
    const label = document.createElement("label");
    label.textContent = cat.label;
    const select = document.createElement("select");
    ACTIONS.forEach((action) => {
      const opt = document.createElement("option");
      opt.value = action.id;
      opt.textContent = action.label;
      select.appendChild(opt);
    });
    select.value = actions[cat.id] ?? cat.defaultAction;
    select.addEventListener("change", () => saveAction(cat.id, select.value));
    const colorInput = document.createElement("input");
    colorInput.type = "color";
    colorInput.value = colors[cat.id] ?? cat.defaultColor;
    colorInput.title = `Pick a marker color for ${cat.label}`;
    colorInput.addEventListener("change", () => saveColor(cat.id, colorInput.value));
    row.appendChild(label);
    row.appendChild(select);
    row.appendChild(colorInput);
    container.appendChild(row);
  });
}

// Tab switching
function showTab(tabId: string) {
  document.querySelectorAll<HTMLElement>(".tab-content").forEach((el) => {
    el.hidden = el.id !== tabId;
  });
  document.querySelectorAll<HTMLElement>(".tab-heading").forEach((el) => {
    el.classList.toggle("selected", el.dataset.for === tabId);
  });
}

document.querySelectorAll<HTMLElement>(".tab-heading").forEach((heading) => {
  heading.addEventListener("click", () => {
    const target = heading.dataset.for;
    if (target) {
      showTab(target);
      history.replaceState(null, "", `#${target}`);
    }
  });
});

Promise.all([loadActions(), loadColors()]).then(([actions, colors]) =>
  renderCategoryRows(actions, colors)
);
showTab(location.hash === "#disclaimer" ? "disclaimer" : "categories");


const noticesContent = document.getElementById("thirdPartyNoticesContent");
if (noticesContent) {
  fetch(browser.runtime.getURL("/THIRD_PARTY_NOTICES.md"))
    .then((res) => res.text())
    .then((text) => { noticesContent.textContent = text; })
    .catch(() => { noticesContent.textContent = "Could not load THIRD_PARTY_NOTICES.md"; });
}


const licenseContent = document.getElementById("licenseContent");
if (licenseContent) {
  fetch(browser.runtime.getURL("/LICENSE"))
    .then((res) => res.text())
    .then((text) => { licenseContent.textContent = text; })
    .catch(() => { licenseContent.textContent = "Could not load LICENSE"; });
}


// ---- General settings (UI + storage only, not wired to playback) ----
const SETTINGS_KEY = "muxcutSettings";
const DEFAULT_SERVER = "https://sponsor.ajay.app";

const SETTING_IDS = [
  "supportThirdPartySites",
  "skipCountTracking",
  "skipCountTrackingIncognito",
  "storeDownvotes",
  "storeDownvotesIncognito",
  "betaTestingServer"
];

async function loadSettings(): Promise<Record<string, unknown>> {
  if (!storage?.sync) return {};
  const result = await storage.sync.get(SETTINGS_KEY);
  return (result[SETTINGS_KEY] as Record<string, unknown>) ?? {};
}

async function saveSetting(id: string, value: unknown) {
  if (!storage?.sync) return;
  const settings = await loadSettings();
  settings[id] = value;
  await storage.sync.set({ [SETTINGS_KEY]: settings });
}

async function initGeneralSettings() {
  const settings = await loadSettings();

  for (const id of SETTING_IDS) {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) continue;
    el.checked = Boolean(settings[id]);
    el.addEventListener("change", () => saveSetting(id, el.checked));
  }

  const serverInput = document.getElementById("serverAddress") as HTMLInputElement | null;
  const savedServer = settings["serverAddress"];
  if (serverInput) {
    serverInput.value = typeof savedServer === "string" && savedServer ? savedServer : DEFAULT_SERVER;
    document.getElementById("saveServerAddress")?.addEventListener("click", () =>
      saveSetting("serverAddress", serverInput.value.trim())
    );
    document.getElementById("resetServerAddress")?.addEventListener("click", () => {
      serverInput.value = DEFAULT_SERVER;
      saveSetting("serverAddress", DEFAULT_SERVER);
    });
  }

  document.getElementById("copyDebugInfo")?.addEventListener("click", async () => {
    const debugInfo = [
      `MuxCut version: ${MUXCUT_VERSION}`,
      `User agent: ${navigator.userAgent}`,
      `Platform: ${navigator.platform}`,
      `Language: ${navigator.language}`,
      `URL: ${location.href}`
    ].join("\n");
    try {
      await navigator.clipboard.writeText(debugInfo);
      const btn = document.getElementById("copyDebugInfo");
      if (btn) {
        const original = btn.textContent;
        btn.textContent = "Copied!";
        setTimeout(() => { if (btn) btn.textContent = original; }, 1500);
      }
    } catch {
      // Clipboard may be unavailable; ignore silently.
    }
  });
}

initGeneralSettings();

// ---- Version injection ----
const versionEl = document.getElementById("version");
if (versionEl) versionEl.textContent = MUXCUT_VERSION;
