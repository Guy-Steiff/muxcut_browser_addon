# MuxCut browser addon

A browser extension for Rumble that lets users create, manage, import, export, and submit video segments using MuxCut-compatible data.

The MuxCut Browser Add-on is built with WXT and React, and adapts parts of SponsorBlock's segment workflow for Rumble. It is an independent project and is not affiliated with, endorsed by, or sponsored by Rumble or SponsorBlock.

---

## What it does

MuxCut adds segment controls to Rumble video pages:

- Mark segment start and end times while watching.
- Assign categories such as Sponsor, Intro, Outro, Filler, or Highlight.
- Render draft and canonical segments on the Rumble progress bar.
- Import timestamp lists from plain text.
- Export local segments as MuxCut-compatible JSON.
- Submit completed segment sets to the MuxCut API.
- Skip selected categories during playback.
- Store local drafts in IndexedDB across reloads.
- Clear submitted drafts after a successful submission.

The extension only acts when the user opens its controls, imports data, or submits a segment set. It does not bulk-scrape Rumble pages, download videos, block ads, bypass paywalls, or automate browsing.

### How MuxCut interacts with Rumble

MuxCut does not send additional requests to Rumble's servers. It operates only
on page content already loaded in the user's browser. It does not crawl, scrape,
automate navigation, access private APIs, download or re-host video, or bypass
access controls.

Segment skipping is a local playback action controlled by the user's settings.
This description is factual and does not claim that Rumble has authorized or
approved MuxCut.

---

## Installation

### Chrome / Chromium

```bash
npm install
npm run build
```

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select `.output/chrome-mv3`.
5. Open a Rumble video and refresh the page.

### Firefox

```bash
npm install
npm run build:firefox
```

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on**.
3. Select `.output/firefox-mv2/manifest.json`.
4. Open a Rumble video and refresh the page.

Firefox temporary installs grant install-time permissions silently. The normal permission prompt only appears for a signed package or a build installed with the required signing settings.

---

## First install

On first install, the extension opens:

```text
options.html#disclaimer
```

The **Disclaimer** tab explains that the extension changes the rumble.com viewing experience and that the user is responsible for complying with Rumble's Terms of Service.

There is no consent checkbox and no acceptance gate. The disclaimer is informational and serves as the project's behavior notice.

The disclaimer does not open on normal browser starts. It opens only when the extension is installed.

---

## Usage

### Create a segment

1. Open a Rumble video.
2. Click **Start segment**.
3. Let the video play to the end of the segment.
4. Click **End segment**.
5. Choose a category.
6. Preview the segment if required.
7. Submit or keep it as a local draft.

A new draft starts with the current video time. The end timestamp stays blank until set. Blank timestamps are treated as unset, not as `0:00`.

### Import segments

Open the popup and use the import control. Paste lines in this format:

```text
0:00.000 - 0:58.287 Intermission
1:25.820 - 1:49.393 Sponsor
26:34.340 - 29:00.480 Sponsor
```

Rules:

- Start must be before end.
- The end may be `end` for an open-ended segment.
- The category must be present.
- Invalid lines are rejected in the preview.
- Reversed ranges such as `39:23.597 - 38:04.710 Sponsor` are rejected.
- Saving a valid import opens the submission menu automatically.

### Export segments

Use the popup's export action to copy or save local segments in MuxCut-compatible JSON. Export includes the external video ID, source URL, segment times, categories, and metadata.

### Submit segments

Submission sends a `POST` request to:

```text
[https://megacut-web.onrender.com/api/segment-sets](https://megacut-web.onrender.com/api/segment-sets)
```

The payload includes:

- `platform: "rumble"`
- `variant`
- `sourceUrl`
- `durationSeconds`
- `submittedBy`
- `segments`

After a successful submission, the extension clears the submitted local drafts, removes their timeline markers, closes the submission menu, and refreshes the view.

A failed submission leaves the drafts in place.

---

## Default category behavior

Auto-skip categories:

- Sponsor
- Self-promotion
- Interaction reminder
- Intro
- Outro
- Filler
- Music: Off topic

Show-overlay categories:

- Highlight
- Exclusive access
- Chapter

Preview is omitted from the default category list. Per-category behavior can be changed from the options page.

---

## Development

### Commands

```bash
npm run dev            # Chrome development build
npm run dev:firefox    # Firefox development build
npm run build          # Chrome production build
npm run build:firefox  # Firefox production build
npm run zip            # Chrome package
npm run zip:firefox    # Firefox package
npm run compile        # TypeScript check
```

### Output directories

```text
.output/chrome-mv3/
.output/firefox-mv2/
```

Reload the extension from `chrome://extensions` or `about:debugging` after each build, then refresh the Rumble page.

---

## Disclaimer and compliance

This extension changes how rumble.com behaves in the browser. It reads and modifies page content on Rumble video pages and sends user-created segments to the MuxCut API.

Users are responsible for complying with Rumble's Terms of Service and applicable law. The extension is intended for user-initiated annotation of content the user has the right to annotate or submit.

The extension does not:

- Download or redistribute Rumble videos.
- Block ads or bypass paywalls.
- Bypass DRM, login controls, or geographic restrictions.
- Scrape Rumble pages or automate browsing.

For public distribution, review Rumble's current Terms of Service. The safest compliance position is to keep every action user-initiated and avoid automated access.

---

## Repository structure

```text
.
├── entrypoints/
│   ├── background.ts              # Service worker, API calls, storage messages
│   ├── content.ts                 # Rumble page integration, drafts, markers, menu
│   ├── muxcut-overrides.css       # Page-level UI overrides
│   ├── lib/
│   │   ├── format.ts              # Timestamp parsing and formatting
│   │   ├── muxcut.ts              # MuxCut API submission client
│   │   ├── rumble.ts              # Rumble URL and video identity helpers
│   │   └── segments.ts            # IndexedDB schema, validation, CRUD
│   ├── options/
│   │   ├── index.html             # Options page and Disclaimer tab
│   │   ├── main.ts                # Options behavior and settings
│   │   ├── options.css            # Options styling
│   │   └── version.ts             # Injected version string
│   └── popup/
│       ├── App.tsx                # Popup UI, import/export, submission actions
│       ├── App.css
│       ├── index.html
│       ├── main.tsx
│       └── style.css
├── sponsorblock-port/
│   ├── ci/
│   │   └── invidiouslist.json     # SponsorBlock reference data
│   ├── config.json                # Port compile-time config
│   ├── index.ts                   # SponsorBlock port entry
│   ├── maze-utils/
│   │   └── src/
│   │       ├── video.ts           # Video detection adapted for Rumble
│   │       ├── config.ts          # Port config helpers
│   │       ├── formating.ts       # Timestamp formatting utilities
│   │       └── ...                # Shared maze-utils modules
│   ├── sponsorblock-src/
│   │   ├── background.ts          # SponsorBlock background port
│   │   ├── config.ts              # Defaults and category selections
│   │   ├── content.ts             # Segment timing and alerts
│   │   ├── types.ts               # Category and segment types
│   │   ├── components/
│   │   │   ├── SponsorTimeEditComponent.tsx
│   │   │   ├── SubmissionNoticeComponent.tsx
│   │   │   └── options/
│   │   │       └── CategoryChooserComponent.tsx
│   │   ├── popup/                 # SponsorBlock popup components
│   │   ├── render/                # Notice and category renderers
│   │   ├── js-components/         # Preview bar and control-bar helpers
│   │   ├── svg-icons/
│   │   └── utils/                 # Category, formatting, request helpers
│   └── sponsorblock-public/
│       ├── _locales/en/messages.json
│       ├── help/index.html
│       ├── icons/
│       ├── libs/
│       ├── options/
│       ├── permissions/
│       └── res/
├── public/
│   ├── _locales/en/messages.json  # Copied into the WXT build
│   ├── content.css
│   ├── shared.css
│   ├── LICENSE
│   ├── THIRD_PARTY_NOTICES.md
│   ├── icon/
│   └── icons/
├── .output/
│   ├── chrome-mv3/                # Chrome production build
│   └── firefox-mv2/               # Firefox MV2 production build
├── .patch-backups/                # Historical patch backups, not runtime source
├── .wxt/                          # Generated WXT type and config files
├── assets/
│   └── react.svg
├── wxt.config.ts                  # Manifest, permissions, Firefox Gecko ID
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

Files ending in `.bak` and the `.patch-backups/` directory are historical artifacts. They are not part of the active runtime.

---

## Troubleshooting

### The extension does not appear on Rumble

- Confirm the extension is enabled.
- Refresh the Rumble tab after loading or reloading the extension.
- Confirm the page is `https://rumble.com/*` or `https://www.rumble.com/*`.

### Import saves but the menu does not open

The import handler sends `MUXCUT_POPUP_OPEN_SUBMISSION` after saving. The content script reloads local drafts before opening the menu. If the menu does not open, check that the content script is responding in the active tab.

### The page freezes after play/pause

This was caused by a MutationObserver feedback loop when an invalid draft was present. The marker observers now disconnect during rendering. If it returns, inspect `renderMarkersWithRetry()` and `markerDomObserver` in `entrypoints/content.ts`.

### The end timestamp becomes `0:00`

Blank timestamps are parsed as `null`, not `0`. Only an explicitly typed `0:00` should produce a zero timestamp.

### Firefox says data collection permissions are required

New Firefox extensions submitted after November 3, 2025 require a `data_collection_permissions` declaration under `browser_specific_settings.gecko`. Add it before AMO submission. Do not suppress the warning as a substitute for the declaration.

---

## License

The **MuxCut Browser Add-on** is licensed under AGPL-3.0-or-later. Portions of its segment workflow are adapted from SponsorBlock, which is GPL-3.0-or-later. See `LICENSE` and `THIRD_PARTY_NOTICES.md`.

The MuxCut umbrella brand and the flagship MuxCut application are separate from this repository. Their licensing is not determined by this repository unless they reuse code from it.
