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
const DEFAULT_PREVIEW_LEAD_SECONDS = 2;

export default defineContentScript({
  matches: ["https://rumble.com/*", "https://www.rumble.com/*"],
  main() {
    let currentExternalId: string | null = null;
    let muxCutSegments: RenderableSegment[] = [];

    const getVideo = (): HTMLVideoElement | null =>
      document.querySelector("video");

    const buildIdentity = (): RumbleVideoIdentity => {
      const identity = extractPageIdentity();

      return {
        url: identity.url ?? location.href,
        urlSlug: identity.urlSlug ?? null,
        externalId: identity.externalId ?? null,
        internalRumbleId: identity.internalRumbleId ?? null,
        externalIdSource: identity.externalIdSource ?? "none",
        title: identity.title ?? null
      };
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

    let observer: MutationObserver | null = null;

    const removeMarkers = () => {
      document.getElementById(MARKER_CONTAINER_ID)?.remove();
    };

    const renderMarkers = () => {
      observer?.disconnect();

      try {
        removeMarkers();

        const bar = getProgressBar(currentExternalId);
        if (!bar || muxCutSegments.length === 0) return;

        const video = getVideo();
        const resolveEnd = (value: number | "end"): number =>
          value === "end" ? Number.MAX_SAFE_INTEGER : value;

        const duration =
          video && Number.isFinite(video.duration) && video.duration > 0
            ? video.duration
            : Math.max(
                ...muxCutSegments.map((segment) => resolveEnd(segment.end)),
                1
              );

        const position = getComputedStyle(bar).position;

        if (position === "static") {
          bar.style.position = "relative";
        }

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
          const end = Math.min(
            duration,
            segment.end === "end" ? duration : segment.end
          );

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
        observer?.observe(document.body, {
          childList: true,
          subtree: true
        });
      }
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
          end: segment.end === "end" ? Number.MAX_SAFE_INTEGER : segment.end,
          category: segment.category
        })
      );

      renderMarkers();
    };

    const checkForVideoChange = async () => {
      const identity = buildIdentity();
      const externalId = identity.externalId;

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

    observer = new MutationObserver(() => {
      void checkForVideoChange();
      renderMarkers();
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
