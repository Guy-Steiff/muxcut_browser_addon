import { submitCanonicalRumbleSet } from "./lib/muxcut";
import { ensurePrivacyConsent } from "./lib/consent";
import {
  extractPageIdentity,
  isRumbleUrl,
  type RumbleVideoIdentity
} from "./lib/rumble";
import { openMuxCutSubmissionMenu } from "../sponsorblock-port";
import type { SponsorTime } from "../sponsorblock-port/sponsorblock-src/types";
import { CategorySkipOption } from "../sponsorblock-port/sponsorblock-src/types";
import Config from "../sponsorblock-port/sponsorblock-src/config";
import { ActionType, SponsorHideType } from "../sponsorblock-port/sponsorblock-src/types";
import "../sponsorblock-port/sponsorblock-public/content.css";
import "../sponsorblock-port/sponsorblock-public/shared.css";
import "./muxcut-overrides.css";

interface RenderableSegment {
  start: number;
  end: number | "end";
  category: string;
}

interface ActiveDraft {
  id: string;
  start: number;
  end: number | null;
  category: string;
  persisted: boolean;
}

const MARKER_CONTAINER_ID = "muxcut-rumble-progress-markers";
const FLOATING_BUTTON_ID = "muxcut-rumble-floating-button";
const CONTROLS_CONTAINER_ID = "muxcut-rumble-player-controls";
const START_SEGMENT_BUTTON_ID = "muxcut-start-segment-button";
const OPEN_SUBMISSION_BUTTON_ID = "muxcut-open-submission-button";
const DEFAULT_PREVIEW_LEAD_SECONDS = 2;
const REVIEW_OVERLAY_ID = "muxcut-rumble-draft-review";
const REVIEW_CATEGORIES = [
  "sponsor",
  "self_promotion",
  "interaction",
  "intro",
  "outro",
  "recap",
  "filler",
  "non_music",
  "preview",
  "note"
];

export default defineContentScript({
  matches: ["https://rumble.com/*", "https://www.rumble.com/*"],
  main() {
    let currentExternalId: string | null = null;
    let muxCutSegments: RenderableSegment[] = [];
    let attachedVideo: HTMLVideoElement | null = null;
    let lastAutoSkipKey: string | null = null;
    let lastTimeUpdateTime: number | null = null;
    let isSeeking = false;
    let activeDraftId: string | null = null;
    let previewSkipTarget: { start: number; end: number } | null = null;
    let muxCutDrafts: ActiveDraft[] = [];
    let draftReviewOpen = false;
    let hasPreviewedDraft = false;
    let submissionNotice: ReturnType<typeof openMuxCutSubmissionMenu> | null = null;
    const submissionDraftCache = new Map<string, SponsorTime>();

    const submissionDraftsArray: SponsorTime[] = [];

    const syncSubmissionDrafts = (): SponsorTime[] => {
      submissionDraftsArray.length = 0;
      const seen = new Set<string>();

      for (const draft of muxCutDrafts) {
        const uuid = draft.id;

        if (seen.has(uuid)) continue;
        seen.add(uuid);

        let sponsorTime = submissionDraftCache.get(uuid);

        if (!sponsorTime) {
          sponsorTime = {
            UUID: uuid,
            segment: [
              Number.isFinite(draft.start) ? draft.start : NaN,
              Number.isFinite(draft.end) ? draft.end : NaN
            ],
            category: draft.category,
            actionType: ActionType.Skip,
            description: "",
            hidden: SponsorHideType.Visible
          } as SponsorTime;

          submissionDraftCache.set(uuid, sponsorTime);
        }

        submissionDraftsArray.push(sponsorTime);
      }

      for (const uuid of Array.from(submissionDraftCache.keys())) {
        if (!muxCutDrafts.some((draft) => draft.id === uuid)) {
          submissionDraftCache.delete(uuid);
        }
      }

      const activeDraft = muxCutDrafts.find((d) => d.id === activeDraftId);
      if (activeDraft) {
        const cached = submissionDraftCache.get(activeDraft.id);
        const endVal = cached?.segment?.[1];
        const startVal = cached?.segment?.[0] ?? 0;
        if (typeof endVal === "number" && Number.isFinite(endVal) && endVal > startVal) {
          // Do not clear activeDraftId here. The review editor temporarily
          // fills an open draft with the video duration, and clearing it made
          // the next Start press create another draft instead of ending this one.
        }
      }

      return submissionDraftsArray;
    };

    const refreshSubmissionMenu = () => {
      syncSubmissionDrafts();

      if (!submissionNotice) return;

      requestAnimationFrame(() => {
        submissionNotice?.update();
      });
    };
    let observer: MutationObserver | null = null;
    let identityCache: {
      url: string;
      identity: RumbleVideoIdentity;
    } | null = null;
    let videoChangeTimer: number | undefined;
    let draftReviewKeydownHandler:
      | ((event: KeyboardEvent) => void)
      | null = null;

    const getVideo = (): HTMLVideoElement | null =>
      document.querySelector("video");

    const buildIdentity = (): RumbleVideoIdentity => {
      const currentUrl = location.href;

      if (identityCache?.url === currentUrl) {
        return identityCache.identity;
      }

      const identity = extractPageIdentity();
      const resolved: RumbleVideoIdentity = {
        url: identity.url ?? currentUrl,
        urlSlug: identity.urlSlug ?? null,
        externalId: identity.externalId ?? null,
        internalRumbleId: identity.internalRumbleId ?? null,
        externalIdSource: identity.externalIdSource ?? "none",
        title: identity.title ?? null
      };

      identityCache = {
        url: currentUrl,
        identity: resolved
      };

      return resolved;
    };

    const categoryColor = (category: string): string => {
      const value = category.toLowerCase();

      if (value.includes("sponsor")) return "#00d400";
      if (value.includes("self")) return "#ffff00";
      if (value.includes("interaction")) return "#cc00ff";
      if (value.includes("intro")) return "#00ffff";
      if (value.includes("outro")) return "#0202ed";
      if (value.includes("preview")) return "#008fd6";
      if (value.includes("filler")) return "#7300ff";
      if (value.includes("music")) return "#ff9900";
      if (value.includes("intermission")) return "#4c8dff";
      return "#a7b2c2";
    };

    const previewCategoryColor = (category: string): string => {
      // Darken the normal category color ~40% for draft previews,
      // matching SponsorBlock's "shaded preview" look for every category
      const base = categoryColor(category);
      const num = parseInt(base.slice(1), 16);
      const r = Math.round(((num >> 16) & 0xff) * 0.6);
      const g = Math.round(((num >> 8) & 0xff) * 0.6);
      const b = Math.round((num & 0xff) * 0.6);
      return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
    };

    const isSponsorCategory = (category: string): boolean =>
      category.toLowerCase().includes("sponsor");

    // Map MuxCut category names to SponsorBlock category names used in settings.
    const MUXCUT_TO_SPONSORBLOCK_CATEGORY: Record<string, string> = {
      sponsor: "sponsor",
      self_promotion: "selfpromo",
      interaction: "interaction",
      intro: "intro",
      intermission: "intermission",
      outro: "outro",
      filler: "filler",
      non_music: "music_offtopic"
    };

    const getCategorySkipOption = (category: string): CategorySkipOption => {
      const sbName =
        MUXCUT_TO_SPONSORBLOCK_CATEGORY[category.toLowerCase()] ??
        category.toLowerCase();
      const selection = Config.config?.categorySelections?.find(
        (s) => s.name === sbName
      );

      if (selection?.option !== undefined) {
        return selection.option;
      }

      // Intro and intermission should auto-skip by default.
      if (sbName === "intro" || sbName === "intermission") {
        return CategorySkipOption.AutoSkip;
      }

      return CategorySkipOption.ManualSkip;
    };

    const resolveSegmentEnd = (
      segment: RenderableSegment,
      duration: number
    ): number => (segment.end === "end" ? duration : segment.end);

    const handleTimeUpdate = () => {
      const video = getVideo();

      if (
        !video ||
        !Number.isFinite(video.duration) ||
        video.duration <= 0
      ) {
        return;
      }

      const currentTime = video.currentTime;
      const previousTime = lastTimeUpdateTime;
      lastTimeUpdateTime = currentTime;

      if (previewSkipTarget) {
        if (
          currentTime >= previewSkipTarget.start &&
          currentTime < previewSkipTarget.end - 0.05
        ) {
          video.currentTime = previewSkipTarget.end;
          previewSkipTarget = null;
          return;
        }
        if (currentTime >= previewSkipTarget.end) {
          previewSkipTarget = null;
        }
      }

      if (activeDraftId) renderMarkersWithRetry();

      for (const segment of muxCutSegments) {
        try {
          if (getCategorySkipOption(segment.category) !== CategorySkipOption.AutoSkip) {
            continue;
          }
        } catch {
          // Config not ready — fall back to old sponsor-only behavior
          if (!isSponsorCategory(segment.category)) continue;
        }

        const end = resolveSegmentEnd(segment, video.duration);
        const skipKey = `${segment.start}-${end}`;

        // Re-arm a segment after playback moves back before its start.
        if (lastAutoSkipKey === skipKey && currentTime < segment.start - 0.05) {
          lastAutoSkipKey = null;
        }

        const crossedStart =
          (previousTime === null &&
            Math.abs(currentTime - segment.start) <= 0.25) ||
          (previousTime !== null &&
            previousTime <= segment.start &&
            currentTime >= segment.start);

        // Special case: the video begins at 0 and the segment also begins at 0.
        // Some players never emit a normal "crossing" frame for this case.
        const startsAtVideoStart =
          segment.start <= 0.05 && currentTime <= 0.05;

        // Do not skip when the user seeks directly into the middle of a segment.
        if (
          !video.seeking &&
          (startsAtVideoStart || crossedStart) &&
          currentTime < end - 0.05
        ) {
          lastAutoSkipKey = skipKey;
          video.currentTime = Math.min(video.duration, end + 0.01);
          return;
        }
      }
    };

    const attachVideoListeners = () => {
      const video = getVideo();

      if (!video || video === attachedVideo) return;

      attachedVideo = video;
      lastTimeUpdateTime = video.currentTime;
      isSeeking = false;

      video.addEventListener("timeupdate", handleTimeUpdate);
      video.addEventListener("seeking", () => {
        isSeeking = true;
        lastTimeUpdateTime = video.currentTime;
      });
      video.addEventListener("seeked", () => {
        isSeeking = false;
        lastTimeUpdateTime = video.currentTime;
      });
      video.addEventListener("play", () => {
        // The taskbar may mount before or after playback begins, so retry
        // until it exists rather than depending on a later pause/play cycle.
        schedulePlayerControls();
      });

      schedulePlayerControls();
    };

    let playerResizeObserver: ResizeObserver | null = null;

    const watchPlayerResize = () => {
      const player = document.querySelector<HTMLElement>(
        ".videoPlayer-Rumble-cls"
      );
      if (!player || playerResizeObserver) return;
      playerResizeObserver = new ResizeObserver(() => {
        renderMarkers();
      });
      playerResizeObserver.observe(player);
    };

    const getProgressBar = (): HTMLElement | null => {
      const player = document.querySelector<HTMLElement>(
        ".videoPlayer-Rumble-cls"
      );

      if (!player) return null;

      const timelineContainer = [
        ...player.querySelectorAll<HTMLElement>("div")
      ].find((element) => {
        const style = getComputedStyle(element);
        return (
          (style.height === "12px" || style.height === "4px") &&
          (style.padding === "3px 0px" || style.padding === "0px") &&
          element.firstElementChild?.tagName === "DIV"
        );
      });

      return (timelineContainer?.firstElementChild as HTMLElement | null) ?? null;
    };

    const removeMarkers = () => {
      document.getElementById(MARKER_CONTAINER_ID)?.remove();
    };

    const renderMarkersWithRetry = (attempts = 0) => {
      renderMarkers();
      const bar = getProgressBar();
      const container = document.getElementById(MARKER_CONTAINER_ID);
      const barReady = !!bar && getComputedStyle(bar).position !== "static";
      const markersRendered = !!container && container.childElementCount > 0;
      const diagPlayer = document.querySelector<HTMLElement>(".videoPlayer-Rumble-cls");
      let diag = "player:false";
      if (diagPlayer) {
        const cands = [...diagPlayer.querySelectorAll<HTMLElement>("div")].filter(
          (el) => el.firstElementChild?.tagName === "DIV"
        );
        const match = cands.find((el) => {
          const cs = getComputedStyle(el);
          return (
            (cs.height === "12px" || cs.height === "4px") &&
            (cs.padding === "3px 0px" || cs.padding === "0px")
          );
        });
        const sample = cands.slice(0, 3).map(
          (el) => `${getComputedStyle(el).height}/${getComputedStyle(el).padding}`
        );
        diag = `player:true candidates:${cands.length} matched:${!!match} sample:${sample.join("|")}`;
      }
      if (!barReady || !markersRendered) {
        // Rumble builds its player chrome lazily and only reacts to viewport
        // changes. Nudge it with a synthetic resize every few attempts so the
        // timeline mounts without requiring the user to open DevTools.
        if (attempts < 240) {
          window.setTimeout(() => renderMarkersWithRetry(attempts + 1), 250);
        }
      }
    };

    // Rumble may mount the progress bar late (e.g., after a layout pass).
    // Watch for it and render markers the moment it appears — but only when
    // the marker count no longer matches the current segments/drafts, to
    // avoid an infinite render/mutation feedback loop.
    const getMarkerSignature = () => JSON.stringify({
      segments: muxCutSegments.map((segment) => [
        segment.start,
        segment.end,
        segment.category
      ]),
      drafts: muxCutDrafts.map((draft) => [
        draft.id,
        draft.start,
        draft.end,
        draft.category,
        submissionDraftCache.get(draft.id)?.category ?? draft.category
      ])
    });

    let lastMarkerSignature = "";
    const markerDomObserver = new MutationObserver(() => {
      watchPlayerResize();
      const bar = getProgressBar();
      if (!bar || getComputedStyle(bar).position === "static") return;
      const expected = muxCutSegments.length + muxCutDrafts.length;
      const container = document.getElementById(MARKER_CONTAINER_ID);
      const signature = getMarkerSignature();
      if (
        container &&
        container.childElementCount === expected &&
        signature === lastMarkerSignature
      ) {
        return;
      }
      if (expected === 0 && container) return;
      renderMarkers();
      lastMarkerSignature = signature;
    });
    markerDomObserver.observe(document.body, { childList: true, subtree: true });

    let isRenderingMarkers = false;

    const renderMarkers = () => {
      // Prevent both observers from reacting to DOM changes made by this
      // function. markerDomObserver must also be disconnected, otherwise a
      // skipped invalid draft keeps the child count below the expected count
      // and retriggers rendering forever.
      if (isRenderingMarkers) return;
      isRenderingMarkers = true;
      observer?.disconnect();
      markerDomObserver.disconnect();

      try {
        removeMarkers();

        const bar = getProgressBar();

        // Do not alter Rumble's player DOM or CSS. Only draw markers when the
        // timeline track already supports absolute positioning.
        if (!bar || getComputedStyle(bar).position === "static") return;
        if (muxCutSegments.length === 0 && muxCutDrafts.length === 0) return;

      const video = getVideo();
      const duration =
        video && Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : 0;

      if (!duration) return;

      console.log("[MuxCut markers]", {
        duration,
        segmentCount: muxCutSegments.length,
        draftCount: muxCutDrafts.length,
        drafts: muxCutDrafts.map((draft) => ({
          id: draft.id,
          start: draft.start,
          end: draft.end,
          category: draft.category
        }))
      });

      const container = document.createElement("div");
      container.id = MARKER_CONTAINER_ID;
      container.setAttribute("aria-hidden", "true");

      Object.assign(container.style, {
        position: "absolute",
        inset: "0",
        pointerEvents: "none",
        zIndex: "5"
      });

      for (const segment of muxCutSegments) {
        const start = Math.max(0, segment.start);
        const end = Math.min(duration, resolveSegmentEnd(segment, duration));

        if (end <= start) continue;

        const left = (start / duration) * 100;
        const width = ((end - start) / duration) * 100;

        const marker = document.createElement("div");
        marker.title = `${segment.category}: ${start}s–${end}s`;

        Object.assign(marker.style, {
          position: "absolute",
          left: `${left}%`,
          width: `${width}%`,
          top: "0",
          height: "100%",
          background: categoryColor(segment.category),
          opacity: "0.7",
          borderRadius: "2px"
        });

        container.appendChild(marker);
      }

      for (const draft of muxCutDrafts) {
        const cached = submissionDraftCache.get(draft.id);
        const cachedStart = cached?.segment?.[0];
        const cachedEnd = cached?.segment?.[1];

        // Review edits live in submissionDraftCache, while draft.start and
        // draft.end keep their original persisted values. Prefer the edited
        // values so the marker matches what the review UI displays.
        const draftStart =
          typeof cachedStart === "number" && Number.isFinite(cachedStart)
            ? cachedStart
            : draft.start;
        const start = Math.max(0, draftStart);

        let end: number;
        if (
          typeof cachedEnd === "number" &&
          Number.isFinite(cachedEnd) &&
          cachedEnd > start
        ) {
          end = Math.min(duration, cachedEnd);
        } else if (draft.end === null) {
          const now = getVideo()?.currentTime ?? draft.start;
          end = Math.max(start, Math.min(now, duration));
        } else {
          end = Math.min(duration, draft.end);
        }
        if (end <= start) continue;

        const left = (start / duration) * 100;
        const width = ((end - start) / duration) * 100;

        const marker = document.createElement("div");
        marker.title = `${draft.category} (draft): ${start}s–${end}s`;

        Object.assign(marker.style, {
          position: "absolute",
          left: `${left}%`,
          width: `${width}%`,
          top: "0",
          height: "100%",
          background: previewCategoryColor(
            submissionDraftCache.get(draft.id)?.category ?? draft.category
          ),
          opacity: "0.7",
          borderRadius: "2px"
        });

        container.appendChild(marker);
      }

        bar.appendChild(container);
        lastMarkerSignature = getMarkerSignature();
      } finally {
        isRenderingMarkers = false;

        if (observer) {
          observer.observe(document.body, {
            childList: true,
            subtree: true
          });
        }

        markerDomObserver.observe(document.body, {
          childList: true,
          subtree: true
        });
      }
    };

    const removeFloatingButton = () => {
      document.getElementById(FLOATING_BUTTON_ID)?.remove();
    };

    const getTaskbar = (): HTMLElement | null => {
      const playSvg = document.querySelector<SVGElement>(".RumbleSVG-play");
      const overlay =
        playSvg?.closest(".touched_overlay_item")?.parentElement ??
        document.querySelector<HTMLElement>(".touched_overlay_item")
          ?.parentElement ??
        null;

      if (!overlay) {
        if (playerControlsAttempts === 0) {
          console.warn("[MuxCut] getTaskbar: overlay chain failed (first attempt).", {
            playSvgFound: Boolean(playSvg),
            playSvgTag: playSvg?.tagName ?? null,
            touchedOverlayFound: Boolean(playSvg?.closest(".touched_overlay_item")),
            overlayParentFound: Boolean(
              playSvg?.closest(".touched_overlay_item")?.parentElement
            ),
            isTopFrame: window.self === window.top,
            href: location.href
          });
        }
        return null;
      }

      const overlayRect = overlay.getBoundingClientRect();
      const children = [...overlay.children].filter(
        (child): child is HTMLElement => child instanceof HTMLElement
      );

      const taskbar =
        children.find((child) => {
          const style = getComputedStyle(child);
          const rect = child.getBoundingClientRect();

          return (
            style.display !== "none" &&
            style.position === "absolute" &&
            style.bottom === "0px" &&
            rect.height > 0 &&
            rect.width > 0
          );
        }) ??
        children.find((child) => {
          const rect = child.getBoundingClientRect();

          return (
            rect.height > 0 &&
            rect.width > 0 &&
            Math.abs(rect.bottom - overlayRect.bottom) <= 8
          );
        });

      if (!taskbar) {
        console.warn(
          "[MuxCut] getTaskbar: no control bar matched. Children:",
          children.map((child) => {
            const style = getComputedStyle(child);
            const rect = child.getBoundingClientRect();
            return {
              tag: child.tagName,
              className: child.className,
              position: style.position,
              bottom: style.bottom,
              rectBottom: rect.bottom,
              overlayBottom: overlayRect.bottom,
              height: rect.height,
              width: rect.width
            };
          })
        );
      }

      return taskbar ?? null;
    };

    const createSvgIcon = (pathData: string): SVGSVGElement => {
      const svg = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "svg"
      );

      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("width", "16");
      svg.setAttribute("height", "16");
      svg.setAttribute("aria-hidden", "true");

      const path = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "path"
      );

      path.setAttribute("d", pathData);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-width", "2");
      path.setAttribute("stroke-linecap", "round");
      path.setAttribute("stroke-linejoin", "round");

      svg.appendChild(path);
      return svg;
    };

    const createControlButton = (
      id: string,
      title: string,
      pathData: string
    ): HTMLButtonElement => {
      const button = document.createElement("button");

      button.id = id;
      button.type = "button";
      button.title = title;
      button.setAttribute("aria-label", title);

      Object.assign(button.style, {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: "28px",
        height: "28px",
        padding: "0",
        border: "1px solid rgba(255, 255, 255, 0.2)",
        borderRadius: "6px",
        background: "rgba(18, 22, 28, 0.9)",
        color: "#f26d00",
        cursor: "pointer"
      });

      button.appendChild(createSvgIcon(pathData));
      return button;
    };

    let playerControlsAttempts = 0;
    let playerControlsRetryTimer: number | null = null;
    let playerControlsObserver: MutationObserver | null = null;

    const stopPlayerControlsRetry = () => {
      if (playerControlsRetryTimer !== null) {
        window.clearTimeout(playerControlsRetryTimer);
        playerControlsRetryTimer = null;
      }

      playerControlsAttempts = 0;
    };

    const schedulePlayerControls = () => {
      if (document.getElementById(CONTROLS_CONTAINER_ID)) return;
      if (playerControlsObserver) return;

      playerControlsAttempts = 0;

      const attempt = () => {
        createPlayerControls();

        if (document.getElementById(CONTROLS_CONTAINER_ID)) {
          // Keep the observer alive: Rumble removes and replaces its player
          // DOM after ads and playback starts.
          stopPlayerControlsRetry();
          return;
        }

        playerControlsAttempts += 1;
        playerControlsRetryTimer = window.setTimeout(attempt, 250);
      };

      // Rumble replaces its taskbar when ads start and end. Watching the DOM
      // catches the new taskbar without depending on another play event.
      playerControlsObserver = new MutationObserver(() => {
        createPlayerControls();

        if (document.getElementById(CONTROLS_CONTAINER_ID)) {
          stopPlayerControlsRetry();
        }
      });

      playerControlsObserver.observe(document.body, {
        childList: true,
        subtree: true
      });

      playerControlsRetryTimer = window.setTimeout(attempt, 0);
    };

    const createPlayerControls = () => {
      const taskbar = getTaskbar();
      const floating = !taskbar;
      const host = taskbar ?? document.body;

      let container = document.getElementById(CONTROLS_CONTAINER_ID);

      if (!container || !host.contains(container)) {
        container?.remove();

        container = document.createElement("div");
        container.id = CONTROLS_CONTAINER_ID;

        Object.assign(container.style, {
          float: floating ? "none" : "right",
          position: floating ? "fixed" : "",
          right: floating ? "16px" : "",
          bottom: floating ? "90px" : "",
          zIndex: floating ? "2147483647" : "",
          display: "flex",
          alignItems: "center",
          gap: "6px",
          height: "30px",
          margin: floating ? "0" : "0 8px 0 8px",
          padding: "4px",
          borderRadius: "8px",
          background: floating ? "rgba(0, 0, 0, 0.65)" : ""
        });

        const startButton = createControlButton(
          START_SEGMENT_BUTTON_ID,
          "Start segment",
          "M12 5v14M5 12h14"
        );

        const reviewButton = createControlButton(
          OPEN_SUBMISSION_BUTTON_ID,
          "Review MuxCut drafts",
          "M4 6h16M4 12h16M4 18h10"
        );

        startButton.addEventListener("click", () => {
          startButton.blur();
          void startOrEndTimingNewSegment();
        });

        reviewButton.addEventListener("click", () => {
          void toggleDraftReview();
        });

        container.append(startButton, reviewButton);
        host.appendChild(container);
      }
    };


browser.runtime.onMessage.addListener((message: unknown) => {
  const msg = message as { type?: string } | null;

  if (msg?.type === "MUXCUT_POPUP_START_SEGMENT") {
    void startOrEndTimingNewSegment(true);
    return;
  }

  if (msg?.type === "MUXCUT_POPUP_OPEN_SUBMISSION") {
    void (async () => {
      await loadLocalDrafts();

      if (!isSubmissionMenuOpen()) {
        await toggleDraftReview();
      }
    })();
    return;
  }
});

    const scheduleMarkerRetry = () => {
      let attempts = 0;

      const retry = () => {
        if (document.getElementById(MARKER_CONTAINER_ID)) return;
        if (attempts >= 40) return;

        attempts += 1;
        renderMarkersWithRetry();
        window.setTimeout(retry, 250);
      };

      retry();
    };

    const SEGMENT_FETCH_TOAST_ID = "muxcut-segment-fetch-toast";

    const showSegmentFetchNotice = () => {
      if (document.getElementById(SEGMENT_FETCH_TOAST_ID)) return;

      const toast = document.createElement("div");
      toast.id = SEGMENT_FETCH_TOAST_ID;
      toast.textContent = "Waking MuxCut and fetching segments…";
      toast.style.cssText = [
        "position:fixed",
        "right:20px",
        "bottom:20px",
        "z-index:2147483647",
        "display:flex",
        "align-items:center",
        "gap:10px",
        "padding:10px 14px",
        "border-radius:10px",
        "background:rgba(20,20,24,0.92)",
        "color:#fff",
        "font:13px/1.4 system-ui,sans-serif",
        "box-shadow:0 6px 24px rgba(0,0,0,0.35)",
        "pointer-events:none"
      ].join(";");

      const spinner = document.createElement("span");
      spinner.style.cssText = [
        "width:14px",
        "height:14px",
        "border:2px solid rgba(255,255,255,0.25)",
        "border-top-color:#3998E8",
        "border-radius:50%",
        "animation:muxcut-spin 0.8s linear infinite"
      ].join(";");
      toast.prepend(spinner);

      const styleId = "muxcut-spin-style";
      if (!document.getElementById(styleId)) {
        const style = document.createElement("style");
        style.id = styleId;
        style.textContent =
          "@keyframes muxcut-spin{to{transform:rotate(360deg)}}";
        document.head.appendChild(style);
      }

      document.body.appendChild(toast);
    };

    const hideSegmentFetchNotice = () => {
      document.getElementById(SEGMENT_FETCH_TOAST_ID)?.remove();
    };

    const loadMuxCutSegments = (externalId: string) =>
      loadMuxCutSegmentsInner(externalId).finally(hideSegmentFetchNotice);

    const loadMuxCutSegmentsInner = async (externalId: string) => {
      showSegmentFetchNotice();
      const response = await browser.runtime.sendMessage({
        type: "MUXCUT_FETCH_SEGMENTS",
        externalId,
        sourceUrl: location.href
      });

      if (!response?.ok) {
        console.warn(
          "[MuxCut browser addon] MuxCut fetch failed:",
          response?.error ?? "Unknown error"
        );
        muxCutSegments = [];
        renderMarkersWithRetry();
        return;
      }

      muxCutSegments = (response.segments ?? []).map(
        (segment: RenderableSegment) => ({
          start: segment.start,
          end: segment.end,
          category: segment.category
        })
      );

      renderMarkersWithRetry();
      scheduleMarkerRetry();
    };

    const checkForVideoChange = async () => {
      const identity = buildIdentity();
      const externalId = identity.externalId;

      attachVideoListeners();
      removeFloatingButton();
      createPlayerControls();

      if (!externalId) {
        // Rumble sometimes hydrates the canonical video ID after the player
        // mounts. Keep polling instead of permanently skipping drafts.
        window.setTimeout(() => void checkForVideoChange(), 500);
        return;
      }

      if (externalId === currentExternalId) return;

      currentExternalId = externalId;
      hasPreviewedDraft = false;

      try {
        await loadMuxCutSegments(externalId);
      } catch (error) {
        console.warn(
          "[MuxCut browser addon] Could not auto-load segments",
          error
        );
      }

      try {
        await loadLocalDrafts(externalId);
      } catch (error) {
        console.warn(
          "[MuxCut browser addon] Could not auto-load local drafts",
          error
        );
      }
    };

    const previewSegment = (message: {
      start: number;
      end: number;
      mode: "start" | "end";
    }) => {
      const video = getVideo();

      if (!video || !Number.isFinite(video.duration)) return;

      const playbackRate = Number.isFinite(video.playbackRate)
        ? video.playbackRate || 1
        : 1;
      const lead = DEFAULT_PREVIEW_LEAD_SECONDS / playbackRate;

      const target =
        message.mode === "end"
          ? Math.min(video.duration, message.end + lead)
          : message.start === 0
            ? Math.min(video.duration, message.end)
            : Math.max(0, message.start - lead);

      video.currentTime = target;

      if (video.paused) {
        void video.play();
      }
    };

    async function startOrEndTimingNewSegment(forceStart = false): Promise<void> {
      // Only close a draft that is genuinely still recording. A stale
      // activeDraftId pointing at an already completed draft must not be
      // "completed" again, or its saved end would be replaced with now.
      const openDraft =
        activeDraftId !== null
          ? muxCutDrafts.find(
              (draft) => draft.id === activeDraftId && draft.end === null
            )
          : null;

      if (forceStart) {
        console.log("[MuxCut] force-start path", { activeDraftId, openDraft });
      }

      // The popup's "Add segment" action must always create a new draft.
      // It must never close or rewrite the previous draft, even if that
      // draft is still open.
      if (openDraft && !forceStart) {
        await completeActiveDraft();
        return;
      }

      // Drop any stale pointer before starting a fresh segment.
      if (activeDraftId !== null) {
        activeDraftId = null;
        updateEditButtonsOnPlayer();
      }

      const video = getVideo();

      if (!video || !Number.isFinite(video.currentTime)) return;

      const currentTime =
        Math.round((video.currentTime + Number.EPSILON) * 1000) / 1000;
      const identity = buildIdentity();

      if (!identity.externalId) {
        console.warn(
          "[MuxCut browser addon] Cannot create a draft without a canonical external ID."
        );
        return;
      }

      // Starting a new segment must never modify a completed draft.
      // Only the new draft's start is set from the current video time.
      const draftId = typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `muxcut-${Date.now()}-${Math.random().toString(16).slice(2)}`;

      muxCutDrafts.push({
        id: draftId,
        start: currentTime,
        end: null,
        category: "chooseACategory",
        persisted: false
      });

      activeDraftId = draftId;
      refreshSubmissionMenu();
      updateEditButtonsOnPlayer();

      if (!submissionNotice) {
        toggleDraftReview();
      }
    };

    async function completeActiveDraft(): Promise<void> {
      const video = getVideo();

      if (!video || !Number.isFinite(video.currentTime)) return;

      const draft = muxCutDrafts.find(
        (candidate) => candidate.id === activeDraftId
      );

      if (!draft) {
        if (activeDraftId) {
          activeDraftId = null;
          refreshSubmissionMenu();
          updateEditButtonsOnPlayer();
        }
        return;
      }

      if (draft.end !== null) {
        if (activeDraftId === draft.id) {
          activeDraftId = null;
          updateEditButtonsOnPlayer();
        }
        return;
      }

      const identity = buildIdentity();

      if (!identity.externalId) {
        console.warn(
          "[MuxCut browser addon] Cannot save a draft without a canonical external ID."
        );
        return;
      }

      const cachedDraft = submissionDraftCache.get(draft.id);
      const editedStart = cachedDraft?.segment?.[0];
      const editedEnd = cachedDraft?.segment?.[1];
      const currentTime = getVideo()?.currentTime ?? draft.start;

      const startTime =
        typeof editedStart === "number" &&
        Number.isFinite(editedStart) &&
        editedStart >= 0
          ? editedStart
          : draft.start;

      // Prefer an end the user already typed or set. Only fall back to the
      // playback position when the draft truly has no end yet. Without this,
      // pressing start/stop again silently replaced a valid end with "now".
      const endTime =
        typeof editedEnd === "number" &&
        Number.isFinite(editedEnd) &&
        editedEnd > startTime
          ? editedEnd
          : currentTime;

      draft.start = startTime;
      draft.end = endTime;
      draft.category = cachedDraft?.category ?? draft.category;

      // Release the draft so the next button press starts a new segment
      // instead of repeatedly trying to complete this one.
      if (activeDraftId === draft.id) {
        activeDraftId = null;
      }

      refreshSubmissionMenu();
      renderMarkersWithRetry();

      try {
        const response = await browser.runtime.sendMessage({
          type: "MUXCUT_SAVE_DRAFT_SEGMENT",
          draftId: draft.id,
          externalId: identity.externalId,
          rumbleSlug: identity.urlSlug,
          rumbleUrl: identity.url,
          startSeconds: draft.start,
          endSeconds: draft.end,
          category: draft.category,
          action: "skip",
          label: "",
          notes: ""
        });

        if (!response?.ok) {
          console.warn(
            "[MuxCut browser addon] Could not save local draft:",
            response?.error ?? "Unknown error"
          );
        } else if (response.segment?.id) {
          draft.id = response.segment.id;
          draft.persisted = true;
          refreshSubmissionMenu();
        }
      } catch (error) {
        console.warn(
          "[MuxCut browser addon] Could not save local draft:",
          error
        );
      }

      activeDraftId = null;
      updateEditButtonsOnPlayer();
    };

    const updateEditButtonsOnPlayer = () => {
      const button = document.getElementById(START_SEGMENT_BUTTON_ID);

      if (!button) return;

      const creating = activeDraftId !== null;

      button.title = creating ? "End segment" : "Start segment";
      button.setAttribute(
        "aria-label",
        creating ? "End segment" : "Start segment"
      );

      const icon = button.querySelector("svg path");

      icon?.setAttribute(
        "d",
        creating ? "M7 7h10v10H7z" : "M12 5v14M5 12h14"
      );
    };

    const loadLocalDrafts = async (externalId?: string | null) => {
      const identity = buildIdentity();
      const targetExternalId = externalId ?? identity.externalId;

      if (!targetExternalId) {
        muxCutDrafts = [];
        refreshSubmissionMenu();
        return;
      }

      try {
        const response = await browser.runtime.sendMessage({
          type: "MUXCUT_GET_ALL_LOCAL_DRAFTS"
        });

        if (!response?.ok) {
          console.warn(
            "[MuxCut browser addon] Could not load local drafts:",
            response?.error ?? "Unknown error"
          );
          return;
        }

        const slug = identity.urlSlug;

        // Canonical IDs can differ between the popup, the importer, and a
        // freshly loaded content script. Match on the stable Rumble slug too.
        const relevantDrafts = (response.drafts ?? []).filter(
          (draft: any) =>
            draft.externalId === targetExternalId ||
            (slug && draft.rumbleSlug === slug)
        );

        const loadedDrafts = relevantDrafts.map((draft: any) => ({
          id: draft.id,
          start: Number(draft.startSeconds),
          end: Number(draft.endSeconds),
          category: draft.category ?? "sponsor",
          persisted: true
        }));

        // Keep every unsaved draft, not just open-ended ones. A draft that
        // was stopped locally but not yet persisted must survive reloads.
        const unsavedDrafts = muxCutDrafts.filter((draft) => !draft.persisted);

        const seenDraftIds = new Set<string>();
        muxCutDrafts = [...loadedDrafts, ...unsavedDrafts]
          .filter((draft: any) => {
            if (seenDraftIds.has(draft.id)) return false;
            seenDraftIds.add(draft.id);
            return true;
          })
          .sort((a: any, b: any) => a.start - b.start);

        refreshSubmissionMenu();

        // Drafts are loaded after the player mounts, so the initial marker
        // render sees an empty list. Rerender explicitly once persistence has
        // populated muxCutDrafts.
        renderMarkersWithRetry();
      } catch (error) {
        console.warn(
          "[MuxCut browser addon] Could not load local drafts:",
          error
        );
      }
    };

    const isSubmissionMenuOpen = () => {
      const container = document.getElementById("submissionNoticeContainer");
      return Boolean(container && submissionNotice);
    };

    const closeDraftReview = () => {
      if (submissionNotice) {
        try {
          submissionNotice.close(false);
        } catch (error) {
          console.warn(
            "[MuxCut browser addon] Could not close submission menu:",
            error
          );
        }
      }

      document
        .querySelectorAll("#submissionNoticeContainer")
        .forEach((element) => element.remove());

      submissionNotice = null;
      draftReviewOpen = false;

      // Closing the review ends the recording session. Keep an already
      // completed draft untouched, but never leave a pointer that would make
      // the next Start press rewrite an existing segment.
      if (activeDraftId !== null) {
        const draft = muxCutDrafts.find(
          (candidate) => candidate.id === activeDraftId
        );
        if (!draft || draft.end !== null) {
          activeDraftId = null;
        }
      }

      updateEditButtonsOnPlayer();
    };

    const renderDraftReview = () => {
      // Intentionally empty while the submission menu is being rebuilt.
    };

    const createDraftReview = () => {
      // Intentionally empty while the submission menu is being rebuilt.
    };

    const validateMuxCutSubmission = (): string | null => {
      const draftSegments = syncSubmissionDrafts();

      if (draftSegments.length === 0) {
        return "Add at least one segment before submitting.";
      }

      if (!hasPreviewedDraft) {
        return "Preview at least one segment before submitting.";
      }

      for (const draftSegment of draftSegments) {
        const start = draftSegment.segment[0] ?? 0;
        const end = draftSegment.segment[1];

        if (
          typeof end !== "number" ||
          !Number.isFinite(start) ||
          !Number.isFinite(end) ||
          end <= start
        ) {
          return "Fix the highlighted segment times before submitting.";
        }

        if (draftSegment.category === "chooseACategory") {
          return "Choose a category for each segment.";
        }

        const overlaps = muxCutSegments.some((segment) => {
          const segmentEnd = segment.end === "end"
            ? Number.MAX_SAFE_INTEGER
            : segment.end;

          return start < segmentEnd && end > segment.start;
        });

        if (overlaps) {
          return "One or more drafts overlap an existing MuxCut segment.";
        }
      }

      return null;
    };

    const toggleDraftReview = () => {
      if (submissionNotice && document.getElementById("submissionNoticeContainer")) {
        closeDraftReview();
        return;
      }

      document
        .querySelectorAll("#submissionNoticeContainer")
        .forEach((element) => element.remove());

      const identity = buildIdentity();

      const contentContainer = () => ({
        sponsorTimes: [],
        sponsorTimesSubmitting: syncSubmissionDrafts(),
        sponsorVideoID: identity.externalId,
        videoInfo: null,
        onMobileYouTube: false,
        sponsorSubmissionNotice: submissionNotice,
        resetSponsorSubmissionNotice: () => {
          submissionNotice = null;
        },
        updateEditButtonsOnPlayer,
        previewTime: (time: number) => {
          hasPreviewedDraft = true;

          const video = getVideo();

          if (video) {
            video.currentTime = Math.max(0, time);

            if (video.paused) {
              void video.play();
            }
          }
        },
        getRealCurrentTime: () => {
          const video = getVideo();

          return video?.currentTime ?? 0;
        },
        updatePreviewBar: () => {
          // MuxCut does not render a SponsorBlock-style preview bar.
        },
                deleteSponsorTime: (index: number) => {
          const draft = muxCutDrafts[index];
          if (!draft) return;
          const wasActive = activeDraftId === draft.id;
          muxCutDrafts.splice(index, 1);
          submissionDraftCache.delete(draft.id);
          if (wasActive) {
            activeDraftId = null;
            // Deleting the open draft cancels recording, so the toolbar must
            // immediately return to "Start segment".
            updateEditButtonsOnPlayer();
          }
          refreshSubmissionMenu();
        },
        lockedCategories: [],
        refreshSubmissionMenu: () => {
          refreshSubmissionMenu();
        },
        previewSegmentRange: (start: number, end: number) => {
          const video = getVideo();
          if (!video) return;
          const rate = Number.isFinite(video.playbackRate) && video.playbackRate > 0 ? video.playbackRate : 1;
          const lead = DEFAULT_PREVIEW_LEAD_SECONDS / rate;
          previewSkipTarget = { start, end };
          hasPreviewedDraft = true;
          video.currentTime = Math.max(0, start - lead);
          if (video.paused) {
            void video.play();
          }
        },
        updateDraftTimes: (start: number, end: number, index: number) => {
          // A start-only edit leaves the draft incomplete, matching
          // SponsorBlock's isSegmentCreationInProgress(). Only a committed
          // end finishes the recording session, handled below.
          const draft = muxCutDrafts[index];
          if (!draft) return;

          const previousEnd = draft.end;

          if (Number.isFinite(start) && start >= 0) {
            draft.start = start;
          }
          if (Number.isFinite(end) && end > draft.start) {
            draft.end = end;
          }

          // Only end the recording session when the END value itself was
          // committed. Editing the start timestamp must not flip the toolbar
          // from "stop segment" to "start new segment".
          const endWasCommitted =
            draft.id === activeDraftId &&
            draft.end !== null &&
            draft.end !== previousEnd;

          if (endWasCommitted) {
            activeDraftId = null;
            updateEditButtonsOnPlayer();
          }

          // Keep the editor cache in lockstep with the draft. This cache is
          // what syncSubmissionDrafts() returns to the editor, so a stale
          // entry here makes other drafts inherit this draft's timestamps.
          const cached = submissionDraftCache.get(draft.id);
          if (cached) {
            cached.segment[0] = draft.start;
            cached.segment[1] = draft.end ?? NaN;
          }

          renderMarkersWithRetry();

          if (draft.persisted && draft.id) {
            void browser.runtime.sendMessage({
              type: "MUXCUT_UPDATE_LOCAL_DRAFT",
              id: draft.id,
              startSeconds: draft.start,
              endSeconds: draft.end
            }).catch((error) =>
              console.warn("[MuxCut] time update failed:", error)
            );
          }
        },
        updateDraftCategory: (
          category: string,
          index: number,
          hadEndBeforeCategory?: boolean
        ) => {
          const draft = muxCutDrafts[index];
          if (draft) {
            draft.category = category;
            const cached = submissionDraftCache.get(draft.id);
            if (cached) cached.category = category as never;

            // Category changes can implicitly fill an end (Intermission is
            // Full Video, Outro previously used the video duration). That is
            // not a user end-commit, so restore the open draft.
            if (hadEndBeforeCategory === false) {
              draft.end = null;
              if (cached) cached.segment[1] = NaN;
              if (activeDraftId === null) {
                activeDraftId = draft.id;
              }
              updateEditButtonsOnPlayer();
            }
            renderMarkersWithRetry();
            if (draft.persisted && draft.id) {
              void browser.runtime.sendMessage({
                type: "MUXCUT_UPDATE_LOCAL_DRAFT",
                id: draft.id,
                category
              }).catch((error) => console.warn("[MuxCut] category update failed:", error));
            }
          }
        }
      }) as never;

      const referenceNode = getTaskbar()?.parentElement ?? document.body;

      const notice = openMuxCutSubmissionMenu(
        contentContainer,
        async () => {
          const validationError = validateMuxCutSubmission();

          if (validationError) {
            alert(validationError);
            return false;
          }

          syncSubmissionDrafts();

          const submissionSegments = submissionDraftsArray
            .filter(
              (sponsorTime) =>
                typeof sponsorTime.segment[1] === "number" &&
                sponsorTime.segment[1] > 0 &&
                sponsorTime.category !== "chooseACategory"
            )
            .map((sponsorTime) => ({
              category: sponsorTime.category,
              start: sponsorTime.segment[0],
              end: sponsorTime.segment[1]
            }));

          if (submissionSegments.length === 0) {
            alert("No complete segments to submit. Set a category and end time first.");
            return false;
          }

          const sourceUrl = window.location.href;
          const durationSeconds =
            attachedVideo && Number.isFinite(attachedVideo.duration)
              ? attachedVideo.duration
              : undefined;

          if (!(await ensurePrivacyConsent())) {
            alert(
              "Submission cancelled. Privacy consent is required before sending data to MuxCut."
            );
            return false;
          }

          const wakeUpTimer = setTimeout(() => {
            alert("Hold while the MuxCut service wakes up...");
          }, 5000);

          chrome.runtime.sendMessage(
            {
              type: "MUXCUT_SUBMIT_SEGMENT_SET",
              payload: {
                sourceUrl,
                durationSeconds,
                segments: submissionSegments
              }
            },
            (response) => {
              clearTimeout(wakeUpTimer);
              if (chrome.runtime.lastError) {
                alert(chrome.runtime.lastError.message);
                return;
              }
              if (response?.error) {
                alert(response.error);
                return;
              }
              alert(`MuxCut submission ${response.status}: ${response.message}`);

              void (async () => {
                const submittedDrafts = [...muxCutDrafts];

                muxCutDrafts.length = 0;
                submissionDraftCache.clear();
                submissionDraftsArray.length = 0;
                activeDraftId = null;
                hasPreviewedDraft = false;

                updateEditButtonsOnPlayer();
                renderMarkersWithRetry();

                // Rebuild the visible review rows from the now-empty draft
                // list. Clearing the arrays alone leaves the old rows mounted
                // until the menu is refreshed or closed.
                refreshSubmissionMenu();

                for (const draft of submittedDrafts) {
                  if (!draft.persisted || !draft.id) continue;

                  try {
                    await browser.runtime.sendMessage({
                      type: "MUXCUT_DELETE_LOCAL_DRAFT",
                      id: draft.id
                    });
                  } catch (error) {
                    console.warn(
                      "[MuxCut] Could not delete submitted draft:",
                      error
                    );
                  }
                }

                // Pull the freshly submitted segments so the progress bar
                // shows their markers immediately instead of after a reload.
                const refreshedIdentity = buildIdentity();
                if (refreshedIdentity.externalId) {
                  try {
                    await loadMuxCutSegments(refreshedIdentity.externalId);
                  } catch (error) {
                    console.warn(
                      "[MuxCut] Could not refresh segments after submit:",
                      error
                    );
                  }
                }

                closeDraftReview();
                refreshSubmissionMenu();
              })();
            }
          );

          return false;
        },
        referenceNode
      );

      submissionNotice = notice ?? null;
      draftReviewOpen = isSubmissionMenuOpen();
    };

    const scheduleVideoChangeCheck = () => {
      window.clearTimeout(videoChangeTimer);
      videoChangeTimer = window.setTimeout(() => {
        void checkForVideoChange();
      }, 250);
    };

    observer = new MutationObserver(() => {
      scheduleVideoChangeCheck();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    window.addEventListener("resize", renderMarkers);
    document.addEventListener("fullscreenchange", renderMarkers);

    const attachMarkerRenderListeners = () => {
      const video = getVideo();
      if (!video) return;
      video.addEventListener("loadedmetadata", renderMarkers);
      video.addEventListener("durationchange", renderMarkers);
    };
    attachMarkerRenderListeners();

    browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type === "MUXCUT_GET_RUMBLE_VIDEO") {
        const video = getVideo();

        sendResponse({
          isRumble: isRumbleUrl(location.href),
          hasVideo: Boolean(video),
          currentTime: video?.currentTime ?? null,
          duration:
            video && Number.isFinite(video.duration) ? video.duration : null,
          identity: buildIdentity(),
          segments: muxCutSegments
        });

        return true;
      }

      if (message?.type === "MUXCUT_SET_SEGMENTS") {
        muxCutSegments = Array.isArray(message.segments)
          ? message.segments.map((segment: RenderableSegment) => ({
              start: segment.start,
              end: segment.end,
              category: segment.category
            }))
          : [];

        renderMarkersWithRetry();
        sendResponse({ ok: true });
        return true;
      }

      if (message?.type === "MUXCUT_PREVIEW_SEGMENT") {
        previewSegment(message);
        sendResponse({ ok: true });
        return true;
      }

      return false;
    });

    void checkForVideoChange();
    console.debug(
      "[MuxCut browser addon] Content script active",
      buildIdentity()
    );
  }
});
