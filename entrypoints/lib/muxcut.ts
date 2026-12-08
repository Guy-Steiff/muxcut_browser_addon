import type { SegmentInput } from "./segments";

export const MUXCUT_API_BASE = "https://megacut-web.onrender.com";
export const CANONICAL_RUMBLE_VARIANT = 1;

export interface MuxCutSegmentSetSummary {
  id: string;
  title?: string;
  platform?: string;
  sourceUrl?: string;
  externalId?: string;
  durationSeconds?: number;
  segmentCount?: number;
  status?: string;
  variant?: number;
}

export interface MuxCutSegment {
  start: number;
  end: number | "end";
  category: string;
}

export interface MuxCutSegmentSet extends MuxCutSegmentSetSummary {
  segments?: MuxCutSegment[];
}

export interface MuxCutSubmissionSegment {
  category: string;
  start: number;
  end: number;
}

export interface MuxCutSubmissionInput {
  sourceUrl: string;
  durationSeconds?: number;
  submittedBy?: string;
  segments: MuxCutSubmissionSegment[];
}

export interface MuxCutSubmissionResult {
  id: string;
  status: "approved" | "pending";
  message: string;
}

export class MuxCutVariantConflictError extends Error {
  constructor(
    message = "A canonical variant 1 segment set already exists for this Rumble video."
  ) {
    super(message);
    this.name = "MuxCutVariantConflictError";
  }
}

async function assertOk(response: Response, action: string): Promise<void> {
  if (response.ok) return;

  let detail = "";
  try {
    detail = await response.text();
  } catch {
    detail = "";
  }

  throw new Error(
    `MuxCut API returned HTTP ${response.status} while trying to ${action}.` +
    (detail ? ` Server said: ${detail}` : "")
  );
}

export async function findCanonicalRumbleVariantOne(
  externalId: string
): Promise<MuxCutSegmentSetSummary | null> {
  const url =
    `${MUXCUT_API_BASE}/api/segment-sets/variants` +
    `?platform=rumble&externalId=${encodeURIComponent(externalId)}`;

  const response = await fetch(url);
  await assertOk(response, "find the canonical Rumble segment set");

  const summaries = (await response.json()) as MuxCutSegmentSetSummary[];
  const canonical = summaries.filter(
    (summary) => summary.variant === CANONICAL_RUMBLE_VARIANT
  );

  if (canonical.length > 1) {
    throw new Error(
      "MuxCut returned more than one canonical variant 1 segment set for this Rumble video."
    );
  }

  return canonical[0] ?? null;
}

export async function fetchMuxCutSet(id: string): Promise<MuxCutSegmentSet> {
  const response = await fetch(
    `${MUXCUT_API_BASE}/api/segment-sets/${encodeURIComponent(id)}`
  );
  assertOk(response, "load the canonical segment set");

  return (await response.json()) as MuxCutSegmentSet;
}


// ---------- Ported from megacut_web segmentApiClient.ts ----------
// Same timeout/retry/error logic as the tested web submission path.

const REQUEST_TIMEOUT_MS = 90000; // 90s — covers Render's 30-60s cold start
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

export async function submitCanonicalRumbleSet(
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

export function mapMuxCutSegments(set: MuxCutSegmentSet): SegmentInput[] {
  return (set.segments ?? []).map((segment) => ({
    externalId: set.externalId ?? "",
    rumbleSlug: null,
    rumbleUrl: set.sourceUrl ?? "",
    startSeconds: segment.start,
    endSeconds:
      segment.end === "end" ? Number.MAX_SAFE_INTEGER : segment.end,
    category: segment.category,
    action: "skip",
    label: segment.category,
    notes: "",
    source: "muxcut",
    variant: CANONICAL_RUMBLE_VARIANT,
    segmentSetId: set.id,
    submissionStatus: "approved"
  }));
}

export function formatMuxCutTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const wholeSeconds = Math.floor(safe % 60);
  const milliseconds = Math.round((safe - Math.floor(safe)) * 1000);

  return (
    [
      String(hours).padStart(2, "0"),
      String(minutes).padStart(2, "0"),
      String(wholeSeconds).padStart(2, "0")
    ].join(":") + `.${String(milliseconds).padStart(3, "0")}`
  );
}

export function segmentSetToText(segments: MuxCutSegment[]): string {
  return segments
    .map((segment) => {
      const end =
        segment.end === "end" ? "end" : formatMuxCutTimestamp(segment.end);

      return `${formatMuxCutTimestamp(segment.start)} - ${end} ${segment.category}`;
    })
    .join("\n");
}
