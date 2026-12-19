import Dexie, { type Table } from "dexie";

export type SegmentAction = "skip" | "note";
export type SegmentSource = "manual" | "imported" | "muxcut";
export type SubmissionStatus =
  | "local"
  | "approved"
  | "submitted"
  | "rejected";

export interface Segment {
  id: string;
  externalId: string;
  rumbleSlug: string | null;
  rumbleUrl: string;
  startSeconds: number;
  endSeconds: number;
  category: string;
  action: SegmentAction;
  label: string;
  notes: string;
  source: SegmentSource;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
  variant: number;
  segmentSetId: string | null;
  submissionStatus: SubmissionStatus;
}

export const SEGMENT_SCHEMA_VERSION = 2;
export const CANONICAL_RUMBLE_VARIANT = 1;

export const SEGMENT_CATEGORIES = [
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
] as const;

export type SegmentCategory = (typeof SEGMENT_CATEGORIES)[number];

class MuxCutRumbleDatabase extends Dexie {
  segments!: Table<Segment, string>;

  constructor() {
    super("muxcut_rumble_segments");

    this.version(1).stores({
      segments:
        "id, externalId, rumbleSlug, category, enabled, updatedAt"
    });

    this.version(2)
      .stores({
        segments:
          "id, externalId, rumbleSlug, category, enabled, updatedAt, variant, submissionStatus"
      })
      .upgrade(async (transaction) => {
        await transaction
          .table("segments")
          .toCollection()
          .modify((segment) => {
            segment.variant = CANONICAL_RUMBLE_VARIANT;
            segment.segmentSetId = null;
            segment.submissionStatus =
              segment.source === "muxcut" ? "approved" : "local";
          });
      });
  }
}

export const db = new MuxCutRumbleDatabase();

export function createSegmentId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `seg_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export interface SegmentInput {
  externalId: string;
  rumbleSlug: string | null;
  rumbleUrl: string;
  startSeconds: number;
  endSeconds: number;
  category: string;
  action: SegmentAction;
  label: string;
  notes: string;
  source?: SegmentSource;
  variant?: number;
  segmentSetId?: string | null;
  submissionStatus?: SubmissionStatus;
}

export function validateSegmentInput(input: SegmentInput): string[] {
  const errors: string[] = [];

  if (!input.externalId.trim()) {
    errors.push("A MuxCut external ID is required.");
  }

  if (!input.rumbleUrl.trim()) {
    errors.push("A Rumble URL is required.");
  }

  if (!Number.isFinite(input.startSeconds) || input.startSeconds < 0) {
    errors.push("Start time must be a non-negative number.");
  }

  if (!Number.isFinite(input.endSeconds) || input.endSeconds < 0) {
    errors.push("End time must be a non-negative number.");
  }

  if (input.endSeconds <= input.startSeconds) {
    errors.push("End time must be after start time.");
  }

  if (!input.category.trim()) {
    errors.push("A category is required.");
  }

  return errors;
}

export async function saveSegment(input: SegmentInput): Promise<Segment> {
  const errors = validateSegmentInput(input);

  if (errors.length > 0) {
    throw new Error(errors.join(" "));
  }

  const now = new Date().toISOString();

  const segment: Segment = {
    id: createSegmentId(),
    externalId: input.externalId.trim(),
    rumbleSlug: input.rumbleSlug,
    rumbleUrl: input.rumbleUrl.trim(),
    startSeconds: roundSeconds(input.startSeconds),
    endSeconds: roundSeconds(input.endSeconds),
    category: input.category.trim(),
    action: input.action,
    label: input.label.trim(),
    notes: input.notes.trim(),
    source: input.source ?? "manual",
    enabled: true,
    createdAt: now,
    updatedAt: now,
    schemaVersion: SEGMENT_SCHEMA_VERSION,
    variant: input.variant ?? CANONICAL_RUMBLE_VARIANT,
    segmentSetId: input.segmentSetId ?? null,
    submissionStatus: input.submissionStatus ?? "local"
  };

  await db.segments.put(segment);
  return segment;
}

export async function listSegments(externalId: string): Promise<Segment[]> {
  if (!externalId) return [];

  const segments = await db.segments
    .where("externalId")
    .equals(externalId)
    .toArray();

  return segments.sort((a, b) => a.startSeconds - b.startSeconds);
}

export async function listLocalDrafts(
  externalId: string
): Promise<Segment[]> {
  const segments = await listSegments(externalId);

  return segments.filter(
    (segment) =>
      segment.submissionStatus === "local" ||
      segment.submissionStatus === "rejected"
  );
}

export async function listAllLocalDrafts(): Promise<Segment[]> {
  const segments = await db.segments.toArray();

  return segments.filter(
    (segment) =>
      segment.submissionStatus === "local" ||
      segment.submissionStatus === "rejected"
  );
}

export async function setSegmentEnabled(
  id: string,
  enabled: boolean
): Promise<void> {
  await db.segments.update(id, {
    enabled,
    updatedAt: new Date().toISOString()
  });
}

export async function deleteSegment(id: string): Promise<void> {
  await db.segments.delete(id);
}

export interface SegmentUpdate {
  category?: string;
  startSeconds?: number;
  endSeconds?: number;
  label?: string;
  notes?: string;
  enabled?: boolean;
}

export async function updateSegment(
  id: string,
  changes: SegmentUpdate
): Promise<Segment> {
  const existing = await db.segments.get(id);

  if (!existing) {
    throw new Error("Local draft not found.");
  }

  if (
    existing.submissionStatus !== "local" &&
    existing.submissionStatus !== "rejected"
  ) {
    throw new Error("Only local or rejected drafts can be edited.");
  }

  const next: Segment = {
    ...existing,
    ...changes,
    updatedAt: new Date().toISOString()
  };

  const errors = validateSegmentInput({
    externalId: next.externalId,
    rumbleSlug: next.rumbleSlug,
    rumbleUrl: next.rumbleUrl,
    startSeconds: next.startSeconds,
    endSeconds: next.endSeconds,
    category: next.category,
    action: next.action,
    label: next.label,
    notes: next.notes,
    source: next.source,
    variant: next.variant,
    segmentSetId: next.segmentSetId,
    submissionStatus: next.submissionStatus
  });

  if (errors.length > 0) {
    throw new Error(errors.join(" "));
  }

  next.startSeconds = roundSeconds(next.startSeconds);
  next.endSeconds = roundSeconds(next.endSeconds);

  await db.segments.update(id, {
    category: next.category,
    startSeconds: next.startSeconds,
    endSeconds: next.endSeconds,
    label: next.label,
    notes: next.notes,
    enabled: next.enabled,
    updatedAt: next.updatedAt
  });

  return next;
}

export async function importMuxCutSegments(
  inputs: SegmentInput[]
): Promise<{ imported: number; skipped: number }> {
  let imported = 0;
  let skipped = 0;

  for (const input of inputs) {
    const errors = validateSegmentInput(input);

    if (errors.length > 0) {
      skipped += 1;
      continue;
    }

    const existing = await db.segments
      .where("externalId")
      .equals(input.externalId.trim())
      .toArray();

    const duplicate = existing.some(
      (segment) =>
        segment.category === input.category.trim() &&
        isSameSecond(segment.startSeconds, input.startSeconds) &&
        isSameSecond(segment.endSeconds, input.endSeconds)
    );

    if (duplicate) {
      skipped += 1;
      continue;
    }

    await saveSegment(input);
    imported += 1;
  }

  return { imported, skipped };
}

export async function exportSegments(externalId: string): Promise<string> {
  const segments = await listSegments(externalId);

  return JSON.stringify(
    {
      format: "muxcut-rumble-segments",
      version: SEGMENT_SCHEMA_VERSION,
      externalId,
      segments
    },
    null,
    2
  );
}

export function isSameSecond(a: number, b: number): boolean {
  return Math.round(a * 1000) === Math.round(b * 1000);
}

function roundSeconds(value: number): number {
  return Math.round(value * 1000) / 1000;
}
