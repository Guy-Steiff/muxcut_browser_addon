import {
  extractPageIdentity,
  isRumbleUrl,
  type RumbleVideoIdentity
} from "./lib/rumble";

interface RenderableSegment {
  start: number;
  end: number | "end";
  category: string;
}

const MARKER_CONTAINER_ID = "muxcut-rumble-progress-markers";
const FLOATING_BUTTON_ID = "muxcut-rumble-floating-button";
const DEFAULT_PREVIEW_LEAD_SECONDS = 2;

export default defineContentScript({
  matches: ["https://rumble.com/*", "https://www.rumble.com/*"],
  main() {
    let currentExternalId: string | null = null;
    let muxCutSegments: RenderableSegment[] = [];
    let attachedVideo: HTMLVideoElement | null = null;
    let lastAutoSkipKey: string | null = null;
    let observer: MutationObserver | null = null;
    let identityCache: {
      url: string;
      identity: RumbleVideoIdentity;
    } | null = null;
    let videoChangeTimer: number | undefined;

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

    const isSponsorCategory = (category: string): boolean =>
      category.toLowerCase().includes("sponsor");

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

      for (const segment of muxCutSegments) {
        if (!isSponsorCategory(segment.category)) continue;

        const end = resolveSegmentEnd(segment, video.duration);

        if (currentTime >= segment.start && currentTime < end - 0.05) {
          const skipKey = `${segment.start}-${end}`;

          if (lastAutoSkipKey === skipKey) return;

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
      video.addEventListener("timeupdate", handleTimeUpdate);
    };

    const getProgressBar = (externalId: string | null): HTMLElement | null => {
      const player = externalId
        ? document.querySelector<HTMLElement>(`#vid_${CSS.escape(externalId)}`)
        : document.querySelector<HTMLElement>(".videoPlayer-Rumble-cls");

      if (!player) return null;

      const timelineContainer = [
        ...player.querySelectorAll<HTMLElement>("div")
      ].find(
        (element) =>
          element.style.height === "12px" &&
          element.style.padding === "3px 0px" &&
          element.firstElementChild?.tagName === "DIV"
      );

      return (timelineContainer?.firstElementChild as HTMLElement | null) ?? null;
    };

    const removeMarkers = () => {
      document.getElementById(MARKER_CONTAINER_ID)?.remove();
    };

    const renderMarkers = () => {
      // Prevent the observer from reacting to DOM changes made by this
      // function. Removing and re-adding the marker container otherwise
      // creates an endless MutationObserver feedback loop.
      observer?.disconnect();

      try {
        removeMarkers();

        const bar = getProgressBar(currentExternalId);

        // Do not alter Rumble's player DOM or CSS. Only draw markers when the
        // timeline track already supports absolute positioning.
        if (!bar || getComputedStyle(bar).position === "static") return;
        if (muxCutSegments.length === 0) return;

      const video = getVideo();
      const duration =
        video && Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : Math.max(
              ...muxCutSegments.map((segment) =>
                segment.end === "end" ? Number.MAX_SAFE_INTEGER : segment.end
              ),
              1
            );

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

        bar.appendChild(container);
      } finally {
        if (observer) {
          observer.observe(document.body, {
            childList: true,
            subtree: true
          });
        }
      }
    };

    const createFloatingButton = () => {
      const video = getVideo();

      if (!video) {
        document.getElementById(FLOATING_BUTTON_ID)?.remove();
        return;
      }

      if (document.getElementById(FLOATING_BUTTON_ID)) return;

      const button = document.createElement("button");
      button.id = FLOATING_BUTTON_ID;
      button.type = "button";
      button.textContent = "MuxCut";
      button.title = "Open the MuxCut submission dashboard";
      button.setAttribute(
        "aria-label",
        "Open the MuxCut submission dashboard"
      );

      Object.assign(button.style, {
        position: "fixed",
        left: "12px",
        bottom: "12px",
        zIndex: "2147483000",
        padding: "6px 10px",
        borderRadius: "8px",
        border: "1px solid rgba(255, 255, 255, 0.2)",
        background: "rgba(18, 22, 28, 0.9)",
        color: "#f26d00",
        font: "700 12px ui-sans-serif, system-ui, sans-serif",
        cursor: "pointer",
        boxShadow: "0 2px 8px rgba(0, 0, 0, 0.4)"
      });

      button.addEventListener("click", () => {
        void browser.runtime.sendMessage({
          type: "MUXCUT_OPEN_POPUP"
        });
      });

      document.body.appendChild(button);
    };

    const loadMuxCutSegments = async (externalId: string) => {
      const response = await browser.runtime.sendMessage({
        type: "MUXCUT_FETCH_SEGMENTS",
        externalId,
        sourceUrl: location.href
      });

      if (!response?.ok) {
        console.warn(
          "[MuxCut Rumble Segments] MuxCut fetch failed:",
          response?.error ?? "Unknown error"
        );
        muxCutSegments = [];
        renderMarkers();
        return;
      }

      muxCutSegments = (response.segments ?? []).map(
        (segment: RenderableSegment) => ({
          start: segment.start,
          end: segment.end,
          category: segment.category
        })
      );

      renderMarkers();
    };

    const checkForVideoChange = async () => {
      const identity = buildIdentity();
      const externalId = identity.externalId;

      attachVideoListeners();
      createFloatingButton();

      if (!externalId || externalId === currentExternalId) return;

      currentExternalId = externalId;

      try {
        await loadMuxCutSegments(externalId);
      } catch (error) {
        console.warn(
          "[MuxCut Rumble Segments] Could not auto-load segments",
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

        renderMarkers();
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
      "[MuxCut Rumble Segments] Content script active",
      buildIdentity()
    );
  }
});
