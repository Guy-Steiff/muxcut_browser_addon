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
  constructor(message = "A canonical variant 1 segment set already exists for this Rumble video.") {
    super(message);
    this.name = "MuxCutVariantConflictError";
  }
}

function assertOk(response: Response, action: string): void {
  if (response.ok) return;

  throw new Error(`MuxCut API returned HTTP ${response.status} while trying to ${action}.`);
}

/**
 * Finds the single canonical MuxCut segment set for a Rumble video.
 *
 * Rumble uses variant 1 as its canonical variant. Matching is always based on
 * the MuxCut externalId, never the Rumble URL slug or internal player ID.
 */
export async function findCanonicalRumbleVariantOne(
  externalId: string
): Promise<MuxCutSegmentSetSummary | null> {
  const url =
    `${MUXCUT_API_BASE}/api/segment-sets/variants` +
    `?platform=rumble&externalId=${encodeURIComponent(externalId)}`;

  const response = await fetch(url);
  assertOk(response, "find the canonical Rumble segment set");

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

/**
 * Submits a new canonical Rumble segment set.
 *
 * The current MuxCut API creates a new segment_sets row. If variant 1 already
 * exists for the same platform and externalId, PostgreSQL rejects the insert
 * and MuxCut returns HTTP 409.
 */
export async function submitCanonicalRumbleSet(
  input: MuxCutSubmissionInput
): Promise<MuxCutSubmissionResult> {
  const response = await fetch(`${MUXCUT_API_BASE}/api/segment-sets`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      platform: "rumble",
      variant: CANONICAL_RUMBLE_VARIANT,
      sourceUrl: input.sourceUrl,
      durationSeconds: input.durationSeconds,
      submittedBy: input.submittedBy,
      segments: input.segments
    })
  });

  if (response.status === 409) {
    throw new MuxCutVariantConflictError();
  }

  assertOk(response, "submit the canonical Rumble segment set");

  const result = (await response.json()) as MuxCutSubmissionResult;

  if (
    !result ||
    typeof result.id !== "string" ||
    (result.status !== "approved" && result.status !== "pending") ||
    typeof result.message !== "string"
  ) {
    throw new Error("MuxCut returned an unexpected submission response.");
  }

  return result;
}

export function mapMuxCutSegments(
  set: MuxCutSegmentSet
): SegmentInput[] {
  return (set.segments ?? []).map((segment) => ({
    externalId: set.externalId ?? "",
    rumbleSlug: null,
    rumbleUrl: set.sourceUrl ?? "",
    startSeconds: segment.start,
    endSeconds: segment.end === "end" ? Number.MAX_SAFE_INTEGER : segment.end,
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
