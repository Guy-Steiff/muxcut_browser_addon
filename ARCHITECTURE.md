# MuxCut browser addon — Architecture

This document describes the runtime structure, storage model, submission pipeline, SponsorBlock adaptation, and browser build differences.

---

## System overview

MuxCut has three runtime surfaces:

- A **content script** injected into Rumble video pages.
- A **background service worker** for API calls and IndexedDB access.
- Extension pages: the **popup** for quick actions and the **options page** for settings and the disclaimer.

The project is a WXT-based extension using React for interface components. It adapts SponsorBlock's segment workflow but modifies video detection, category behavior, and submission for Rumble and MuxCut.

---

## High-level flow

```text
Rumble video page
      │
      ▼
entrypoints/content.ts
  ├── detect video identity
  ├── load local drafts from IndexedDB
  ├── fetch canonical segments from MuxCut API
  ├── render markers on the progress bar
  ├── handle start/end timing
  └── open submission menu
      │
      ▼
entrypoints/background.ts
  ├── fetch canonical segment sets
  ├── save/update/delete local drafts
  └── submit segment sets to MuxCut
      │
      ▼
MuxCut API
  [https://megacut-web.onrender.com/api/segment-sets](https://megacut-web.onrender.com/api/segment-sets)
```

---

## Build targets

| Target | Command | Output | Manifest |
|---|---|---|---|
| Chrome | `npm run build` | `.output/chrome-mv3/` | MV3 |
| Firefox | `npm run build:firefox` | `.output/firefox-mv2/` | MV2 |

Firefox builds use MV2 by default. WXT merges host patterns into `permissions` for Firefox.

The Firefox manifest includes:

```json
"browser_specific_settings": {
  "gecko": {
    "id": "muxcut-rumble@megacut-web.onrender.com",
    "strict_min_version": "127.0"
  }
}
```

---

## Entrypoints

### `entrypoints/content.ts`

The Rumble integration layer. Responsibilities:

- Detect the current Rumble video and canonical external ID.
- Fetch MuxCut segments through the background worker.
- Load persisted local drafts from IndexedDB.
- Render segment and draft markers on the progress bar.
- Handle start/end timing for new drafts.
- Maintain in-memory draft and submission state.
- Open and refresh the submission menu.
- Clear submitted drafts after a successful submission.
- Render the player controls for starting, ending, and reviewing segments.

Key state:

```ts
let muxCutDrafts: RenderableDraft[] = [];
let activeDraftId: string | null = null;
let submissionNotice: ReturnType<typeof openMuxCutSubmissionMenu> | null = null;
const submissionDraftCache = new Map<string, SponsorTime>();
const submissionDraftsArray: SponsorTime[] = [];
```

### `entrypoints/background.ts`

The background worker handles:

- `MUXCUT_FETCH_SEGMENTS`
- `MUXCUT_GET_CACHED_SEGMENTS`
- `MUXCUT_GET_LOCAL_DRAFTS`
- `MUXCUT_SAVE_DRAFT_SEGMENT`
- `MUXCUT_UPDATE_LOCAL_DRAFT`
- `MUXCUT_DELETE_LOCAL_DRAFT`
- `MUXCUT_SUBMIT_SEGMENT_SET`

It also opens the disclaimer tab once on install:

```ts
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.tabs.create({
      url: chrome.runtime.getURL("options.html#disclaimer")
    });
  }
});
```

### `entrypoints/popup/App.tsx`

The popup provides:

- Current video identity and duration.
- Manual segment creation controls.
- Import preview and validation.
- Export to clipboard or file.
- Submission menu trigger.
- Links to the options page.

Import flow:

1. User pastes timestamp lines.
2. `buildImportPreview()` parses and validates each line.
3. Invalid lines block saving.
4. Valid segments are saved to IndexedDB through `saveSegment()`.
5. The popup sends `MUXCUT_POPUP_OPEN_SUBMISSION`.
6. The content script reloads local drafts and opens the menu.

### `entrypoints/options/`

The options page includes settings, category behavior, legal notices, and the Disclaimer tab.

The Disclaimer tab is informational only. It has no checkbox and no acceptance gate. On install, the extension opens `options.html#disclaimer`.

---

## SponsorBlock port

The port lives under `sponsorblock-port/` and is adapted, not copied wholesale.

### `maze-utils/src/video.ts`

Handles video detection. Two Rumble-specific fixes are applied:

- Null-safe config access:

  ```ts
  (typeof getConfig === "function" ? getConfig() : null)?.isReady?.() ?? false
  ```

- Invidious delayed retry removed because Rumble never makes the config ready in the same way:

  ```ts
  // Rumble port: skip Invidious delayed retry (config never ready here)
  ```

### `sponsorblock-src/config.ts`

Holds the default category selections:

- Auto-skip: sponsor, selfpromo, interaction, intro, outro, filler, music_offtopic.
- Show overlay: poi_highlight, exclusive_access, chapter.
- Preview is omitted.

### `SponsorTimeEditComponent.tsx`

Contains the timestamp editor. Rumble-specific changes:

- Missing timestamps render as blank, not `00:00:00.000`.
- Blank timestamps parse as `null`, not `0`.
- The category-enable gate was removed because submission must not depend on the options page.

### `SubmissionNoticeComponent.tsx`

Renders the submission menu and coordinates category selection, validation, preview, and submit actions.

---

## Storage model

### IndexedDB

Database: `muxcut_rumble_segments`

Table: `segments`

Each segment contains:

```ts
{
  id: string;
  externalId: string;
  rumbleSlug: string | null;
  rumbleUrl: string;
  startSeconds: number;
  endSeconds: number;
  category: string;
  action: "skip" | "note";
  label: string;
  notes: string;
  source: "manual" | "imported" | "muxcut";
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
  variant: number;
  segmentSetId: string | null;
  submissionStatus: "local" | "approved" | "submitted" | "rejected";
}
```

Validation rules:

- `externalId` is required.
- `rumbleUrl` is required.
- Start and end must be finite and non-negative.
- End must be greater than start.
- Category is required.

### Browser storage

`chrome.storage` / `browser.storage` holds:

- Category behavior settings.
- UI preferences.
- SponsorBlock-port configuration.
- Any future disclaimer state.

---

## Marker rendering

Markers are absolutely positioned elements inside the Rumble progress bar.

Two observers are involved:

- `observer`: watches page changes and re-renders markers.
- `markerDomObserver`: watches marker container changes and retries rendering.

A feedback loop occurred when an invalid draft was skipped during rendering but still counted in the expected marker total. The fix is:

```ts
if (isRenderingMarkers) return;
isRenderingMarkers = true;
observer?.disconnect();
markerDomObserver.disconnect();
```

Both observers reconnect in `finally`. This prevents the render from retriggering itself.

---

## Submission pipeline

### Request

The content script sends:

```ts
{
  type: "MUXCUT_SUBMIT_SEGMENT_SET",
  payload: {
    sourceUrl,
    durationSeconds,
    submittedBy,
    segments: [
      { category, start, end }
    ]
  }
}
```

### Background

`entrypoints/lib/muxcut.ts` posts to:

```text
POST /api/segment-sets
```

Key behavior:

- Platform is `"rumble"`.
- Variant is `CANONICAL_RUMBLE_VARIANT`.
- HTTP 409 is treated as a variant conflict.
- Timeout is 90 seconds to accommodate Render cold starts.

### Success cleanup

After a confirmed successful submission, the content script:

1. Copies the submitted drafts.
2. Clears `muxCutDrafts`.
3. Clears `submissionDraftCache`.
4. Clears `submissionDraftsArray`.
5. Resets `activeDraftId` and preview state.
6. Removes timeline markers.
7. Deletes persisted local drafts through `MUXCUT_DELETE_LOCAL_DRAFT`.
8. Closes the submission menu and refreshes it.

A failed submission leaves all drafts intact.

---

## Import and export

### Import

The parser accepts lines in this form:

```text
START - END Category
```

It rejects:

- Missing start or end.
- Non-numeric timestamps.
- End before start.
- Empty categories.
- Starts at or after the video duration.
- Segments that become empty after duration clamping.

Open-ended segments use `end` as the end token.

### Export

Export produces MuxCut-compatible JSON containing the video identity and segment list. The popup can copy the JSON to the clipboard or download it.

---

## Firefox considerations

- Firefox output is MV2.
- Host permissions are merged into `permissions`.
- `browser_specific_settings.gecko.id` is required for signing and updates.
- Firefox 127 and later display host permissions in the install prompt.
- New Firefox extensions require a `data_collection_permissions` declaration before AMO submission.
- `chrome.*` APIs are used throughout the port. Firefox supports the `chrome` namespace for callback-style APIs, but new code should prefer the `browser` namespace where practical.

---

## Security and compliance boundaries

The extension is designed for user-initiated annotation:

- No background crawling.
- No automatic submission.
- No video downloading or re-hosting.
- No ad blocking or paywall bypass.
- No DRM or login bypass.
- No scraping beyond the current page's video identity and metadata.
- No automated retry storms against Rumble or the MuxCut API.

Permissions are limited to:

- `https://rumble.com/*`
- `https://www.rumble.com/*`
- `https://megacut-web.onrender.com/*`

---

## Repository structure

```text
.
├── entrypoints/
│   ├── background.ts              # Service worker and message router
│   ├── content.ts                 # Rumble integration and marker rendering
│   ├── muxcut-overrides.css
│   ├── lib/
│   │   ├── format.ts
│   │   ├── muxcut.ts
│   │   ├── rumble.ts
│   │   └── segments.ts
│   ├── options/
│   │   ├── index.html
│   │   ├── main.ts
│   │   ├── options.css
│   │   └── version.ts
│   └── popup/
│       ├── App.tsx
│       ├── App.css
│       ├── index.html
│       ├── main.tsx
│       └── style.css
├── sponsorblock-port/
│   ├── ci/
│   │   └── invidiouslist.json
│   ├── config.json
│   ├── index.ts
│   ├── maze-utils/
│   │   └── src/
│   │       ├── video.ts
│   │       ├── config.ts
│   │       ├── formating.ts
│   │       └── ...
│   ├── sponsorblock-src/
│   │   ├── background.ts
│   │   ├── config.ts
│   │   ├── content.ts
│   │   ├── types.ts
│   │   ├── components/
│   │   │   ├── SponsorTimeEditComponent.tsx
│   │   │   ├── SubmissionNoticeComponent.tsx
│   │   │   └── options/
│   │   │       └── CategoryChooserComponent.tsx
│   │   ├── popup/
│   │   ├── render/
│   │   ├── js-components/
│   │   ├── svg-icons/
│   │   └── utils/
│   └── sponsorblock-public/
│       ├── _locales/en/messages.json
│       ├── help/index.html
│       ├── icons/
│       ├── libs/
│       ├── options/
│       ├── permissions/
│       └── res/
├── public/
│   ├── _locales/en/messages.json
│   ├── content.css
│   ├── shared.css
│   ├── LICENSE
│   ├── THIRD_PARTY_NOTICES.md
│   ├── icon/
│   └── icons/
├── .output/
│   ├── chrome-mv3/
│   └── firefox-mv2/
├── .patch-backups/
├── .wxt/
├── assets/
│   └── react.svg
├── wxt.config.ts
├── package.json
├── package-lock.json
├── tsconfig.json
├── tsconfig.check.json
├── .gitignore
├── LICENSE
├── README.md
├── ARCHITECTURE.md
└── THIRD_PARTY_NOTICES.md
```

Files ending in `.bak` and the `.patch-backups/` directory are historical artifacts, not active runtime source.

---

## Known operational notes

- Rumble's own `AbortError: play() interrupted by pause()` messages are page noise.
- The `invidiouslist.json` import warning is unrelated port noise.
- Render cold starts can take 30–60 seconds; the submission timeout is 90 seconds.
- The disclaimer opens only on install, not on every browser start.
- Submitted drafts are deleted from IndexedDB after a successful submission.
- The add-on directory is a Git repository; `megacut_web` is a separate repository for the API and web UI.
