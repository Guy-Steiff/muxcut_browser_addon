import {
  findMuxCutSet,
  fetchMuxCutSet
} from "./lib/muxcut";

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "MUXCUT_FETCH_SEGMENTS") {
      return false;
    }

    void (async () => {
      try {
        const externalId = message.externalId ?? null;
        const sourceUrl = message.sourceUrl ?? "";

        const summary = await findMuxCutSet({ externalId, sourceUrl });

        if (!summary) {
          sendResponse({ ok: true, segments: [] });
          return;
        }

        const detail = await fetchMuxCutSet(summary.id);

        sendResponse({
          ok: true,
          segments: detail.segments ?? [],
          externalId: detail.externalId ?? externalId
        });
      } catch (error) {
        sendResponse({
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : "Could not load MuxCut segments."
        });
      }
    })();

    return true;
  });
});
