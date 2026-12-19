import {
  deleteSegment,
  listAllLocalDrafts,
  listLocalDrafts,
  saveSegment,
  updateSegment
} from "./lib/segments";
import {
  findCanonicalRumbleVariantOne,
  fetchMuxCutSet,
  MuxCutVariantConflictError,
  submitCanonicalRumbleSet} from "./lib/muxcut";

interface CachedCanonicalSegments {
  externalId: string;
  canonicalSet: {
    id: string;
    externalId: string;
    variant: number;
    durationSeconds: number | null;
    sourceUrl: string;
  } | null;
  segments: {
    start: number;
    end: number;
    category: string;
  }[];
  loadedAt: string;
}

async function readCache(
  externalId: string
): Promise<CachedCanonicalSegments | null> {
  const key = `muxcutCanonical:${externalId}`;
  const result = await browser.storage.session.get(key);
  return (result[key] as CachedCanonicalSegments | undefined) ?? null;
}

async function writeCache(
  externalId: string,
  value: CachedCanonicalSegments
): Promise<void> {
  const key = `muxcutCanonical:${externalId}`;
  await browser.storage.session.set({ [key]: value });
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "MUXCUT_SAVE_DRAFT_SEGMENT") {
      void (async () => {
        try {
          const segment = await saveSegment({
            externalId: message.externalId,
            rumbleSlug: message.rumbleSlug ?? null,
            rumbleUrl: message.rumbleUrl,
            startSeconds: message.startSeconds,
            endSeconds: message.endSeconds,
            category: message.category ?? "sponsor",
            action: message.action ?? "skip",
            label: message.label ?? "",
            notes: message.notes ?? "",
            variant: 1,
            segmentSetId: message.segmentSetId ?? null,
            submissionStatus: "local"
          });

          sendResponse({ ok: true, segment });
        } catch (error) {
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : "Could not save the local draft segment."
          });
        }
      })();

      return true;
    }

    if (message?.type === "MUXCUT_OPEN_POPUP") {
      void (async () => {
        try {
          await browser.tabs.create({
            url: browser.runtime.getURL("options.html")
          });
          sendResponse({ ok: true });
        } catch (error) {
          sendResponse({
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : "Could not open the MuxCut popup."
          });
        }
      })();

      return true;
    }

    if (message?.type === "MUXCUT_GET_LOCAL_DRAFTS") {
      void (async () => {
        try {
          const externalId = message.externalId ?? "";

          if (!externalId) {
            sendResponse({ ok: true, drafts: [] });
            return;
          }

          const drafts = await listLocalDrafts(externalId);

          sendResponse({ ok: true, drafts });
        } catch (error) {
          sendResponse({
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : "Could not load local drafts."
          });
        }
      })();

      return true;
    }

    if (message?.type === "MUXCUT_GET_ALL_LOCAL_DRAFTS") {
      void (async () => {
        try {
          const drafts = await listAllLocalDrafts();
          sendResponse({ ok: true, drafts });
        } catch (error) {
          sendResponse({
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : "Could not load local drafts."
          });
        }
      })();

      return true;
    }

    if (message?.type === "MUXCUT_UPDATE_LOCAL_DRAFT") {
      void (async () => {
        try {
          const id = message.id ?? "";

          if (!id) {
            sendResponse({ ok: false, error: "Missing draft ID." });
            return;
          }

          const changes: Record<string, unknown> = {};
          if (message.category !== undefined) changes.category = message.category;
          if (message.startSeconds !== undefined) changes.startSeconds = message.startSeconds;
          if (message.endSeconds !== undefined) changes.endSeconds = message.endSeconds;
          if (message.label !== undefined) changes.label = message.label;
          if (message.notes !== undefined) changes.notes = message.notes;
          if (message.enabled !== undefined) changes.enabled = message.enabled;
          const segment = await updateSegment(id, changes as any);

          sendResponse({ ok: true, segment });
        } catch (error) {
          sendResponse({
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : "Could not update the local draft."
          });
        }
      })();

      return true;
    }

    if (message?.type === "MUXCUT_DELETE_LOCAL_DRAFT") {
      void (async () => {
        try {
          const id = message.id ?? "";

          if (!id) {
            sendResponse({ ok: false, error: "Missing draft ID." });
            return;
          }

          await deleteSegment(id);

          sendResponse({ ok: true });
        } catch (error) {
          sendResponse({
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : "Could not delete the local draft."
          });
        }
      })();

      return true;
    }

    if (message?.type === "MUXCUT_GET_CACHED_SEGMENTS") {
      void (async () => {
        const externalId = message.externalId ?? "";

        if (!externalId) {
          sendResponse({
            ok: true,
            canonicalSet: null,
            segments: [],
            cached: false
          });
          return;
        }

        const cached = await readCache(externalId);

        sendResponse({
          ok: true,
          canonicalSet: cached?.canonicalSet ?? null,
          segments: cached?.segments ?? [],
          cached: Boolean(cached)
        });
      })();

      return true;
    }

    if (message?.type !== "MUXCUT_FETCH_SEGMENTS") {
      return false;
    }

    void (async () => {
      try {
        const externalId = message.externalId ?? null;

        if (!externalId) {
          sendResponse({
            ok: true,
            canonicalSet: null,
            segments: [],
            cached: false
          });
          return;
        }

        const canonicalSet = await findCanonicalRumbleVariantOne(externalId);

        if (!canonicalSet) {
          const cached: CachedCanonicalSegments = {
            externalId,
            canonicalSet: null,
            segments: [],
            loadedAt: new Date().toISOString()
          };

          await writeCache(externalId, cached);

          sendResponse({
            ok: true,
            canonicalSet: null,
            segments: [],
            cached: false
          });
          return;
        }

        const detail = await fetchMuxCutSet(canonicalSet.id);
        const segments = detail.segments ?? [];

        const cached: CachedCanonicalSegments = {
          externalId,
          canonicalSet: {
            id: detail.id,
            externalId: detail.externalId ?? externalId,
            variant: detail.variant ?? 1,
            durationSeconds: detail.durationSeconds ?? null,
            sourceUrl: detail.sourceUrl ?? ""
          },
          segments: segments.map((segment) => ({
            start: segment.start,
            end: segment.end === "end" ? Number.MAX_SAFE_INTEGER : segment.end,
            category: segment.category
          })),
          loadedAt: new Date().toISOString()
        };

        await writeCache(externalId, cached);

        sendResponse({
          ok: true,
          canonicalSet: cached.canonicalSet,
          segments: cached.segments,
          cached: false
        });
      } catch (error) {
        sendResponse({
          ok: false,
          error:
            error instanceof MuxCutVariantConflictError
              ? error.message
              : error instanceof Error
                ? error.message
                : "Could not load MuxCut segments."
        });
      }
    })();

    return true;
  });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "MUXCUT_SUBMIT_SEGMENT_SET") return;

  submitCanonicalRumbleSet(message.payload)
    .then((result) => sendResponse({ ...result }))
    .catch((caught) =>
      sendResponse({
        error:
          caught instanceof Error
            ? caught.message
            : "MuxCut submission failed."
      })
    );

  return true; // keeps the channel open for the async response
});

// MuxCut: open consent/onboarding page on first install.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.tabs.create({ url: chrome.runtime.getURL("options.html#disclaimer") });
  }
});
