import {
  findCanonicalRumbleVariantOne,
  fetchMuxCutSet,
  MuxCutVariantConflictError
} from "./lib/muxcut";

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
              error: "This browser does not support opening the extension popup programmatically."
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
            segments: []
          });
          return;
        }

        const canonicalSet = await findCanonicalRumbleVariantOne(externalId);

        if (!canonicalSet) {
          sendResponse({
            ok: true,
            canonicalSet: null,
            segments: []
          });
          return;
        }

        const detail = await fetchMuxCutSet(canonicalSet.id);

        sendResponse({
          ok: true,
          canonicalSet: {
            id: detail.id,
            externalId: detail.externalId ?? externalId,
            variant: detail.variant ?? 1,
            durationSeconds: detail.durationSeconds ?? null,
            sourceUrl: detail.sourceUrl ?? ""
          },
          segments: detail.segments ?? []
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
