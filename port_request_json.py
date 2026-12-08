from pathlib import Path
import re

muxcut_path = Path("entrypoints/lib/muxcut.ts")
text = muxcut_path.read_text(encoding="utf-8")

# ---------- 1. Insert ported requestJson + helpers before submitCanonicalRumbleSet ----------
helpers = '''
// ---------- Ported from megacut_web segmentApiClient.ts ----------
// Same timeout/retry/error logic as the tested web submission path.

const REQUEST_TIMEOUT_MS = 20000;
const RETRY_WAIT_MS = 5000;
const MAX_REQUEST_ATTEMPTS = 3;
const RETRYABLE_STATUS_CODES = new Set([502, 503, 504]);

export class SegmentApiError extends Error {
  readonly status?: number;
  readonly details?: unknown;

  constructor(message: string, status?: number, details?: unknown) {
    super(message);
    this.name = "SegmentApiError";
    this.status = status;
    this.details = details;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function requestJson(
  path: string,
  params: Record<string, string | number | undefined> = {},
  signal?: AbortSignal,
  init?: RequestInit,
  onStatus?: (message: string) => void
): Promise<unknown> {
  const url = new URL(`${MUXCUT_API_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  }

  let lastError: unknown;

  for (let attempt = 0; attempt < MAX_REQUEST_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort);

    try {
      if (attempt > 0) {
        onStatus?.("Hold while the MuxCut service wakes up");
        await new Promise((resolve) => setTimeout(resolve, RETRY_WAIT_MS));
      }

      const response = await fetch(url, {
        signal: controller.signal,
        ...init
      });

      if (!response.ok) {
        let message = `Segment API request failed with status ${response.status}.`;
        let details: unknown;

        try {
          const body = await response.json();
          if (isPlainObject(body) && typeof body.error === "string") {
            message = body.error;
            details = body.details;
          }
        } catch {
          // Ignore bodies that are not valid JSON; keep the generic message.
        }

        const error = new SegmentApiError(message, response.status, details);

        if (
          RETRYABLE_STATUS_CODES.has(response.status) &&
          attempt < MAX_REQUEST_ATTEMPTS - 1
        ) {
          lastError = error;
          continue;
        }

        throw error;
      }

      return await response.json();
    } catch (error) {
      if (signal?.aborted) {
        throw new DOMException("The request was aborted.", "AbortError");
      }

      const isTimeout =
        error instanceof DOMException && error.name === "AbortError";
      const isNetworkError = error instanceof TypeError;

      if (
        (isTimeout || isNetworkError) &&
        attempt < MAX_REQUEST_ATTEMPTS - 1
      ) {
        lastError = error;
        continue;
      }

      if (error instanceof SegmentApiError) {
        throw error;
      }

      throw new SegmentApiError("Could not reach the segment API.");
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
    }
  }

  if (lastError instanceof SegmentApiError) {
    throw lastError;
  }

  throw new SegmentApiError("Could not reach the segment API.");
}

// ---------- End ported requestJson ----------

'''

if "Ported from megacut_web segmentApiClient.ts" in text:
    print("requestJson already ported.")
else:
    anchor = "export async function submitCanonicalRumbleSet("
    if anchor in text:
        text = text.replace(anchor, helpers + anchor, 1)
        print("Inserted ported requestJson + helpers.")
    else:
        print("SKIPPED: could not find submitCanonicalRumbleSet anchor.")

# ---------- 2. Rewrite submitCanonicalRumbleSet to use requestJson ----------
new_fn = '''export async function submitCanonicalRumbleSet(
  input: MuxCutSubmissionInput
): Promise<MuxCutSubmissionResult> {
  try {
    const body = await requestJson("/api/segment-sets", {}, undefined, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        platform: "rumble",
        variant: CANONICAL_RUMBLE_VARIANT, // enforced: always 1 for Rumble
        sourceUrl: input.sourceUrl,
        durationSeconds: input.durationSeconds,
        submittedBy: input.submittedBy,
        segments: input.segments
      })
    });

    const result = body as MuxCutSubmissionResult;

    if (
      !result ||
      typeof result.id !== "string" ||
      (result.status !== "approved" && result.status !== "pending") ||
      typeof result.message !== "string"
    ) {
      throw new SegmentApiError(
        "Received an unexpected submission response from the API."
      );
    }

    return result;
  } catch (caught) {
    if (caught instanceof SegmentApiError && caught.status === 409) {
      throw new MuxCutVariantConflictError();
    }
    throw caught;
  }
}
'''

pattern = re.compile(
    r'export async function submitCanonicalRumbleSet\(.*?\n\}\n',
    re.DOTALL
)
if pattern.search(text):
    text = pattern.sub(new_fn, text, count=1)
    print("Rewrote submitCanonicalRumbleSet to use ported requestJson (variant enforced to 1).")
else:
    print("SKIPPED: could not match old submitCanonicalRumbleSet for rewrite.")

muxcut_path.write_text(text, encoding="utf-8")
print("\nDone. Run: npm run build")
