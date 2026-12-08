import {
  findCanonicalRumbleVariantOne,
  fetchMuxCutSet,
  MuxCutVariantConflictError
} from "./lib/muxcut";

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
    if (message?.type === "MUXCUT_OPEN_POPUP") {
      void (async () => {
        try {
          if ("openPopup" in browser.action) {
            await browser.action.openPopup();
            sendResponse({ ok: true });
          } else {
            sendResponse({
              ok: false,
              error:
                "This browser does not support opening the extension popup programmatically."
            });
          }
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
