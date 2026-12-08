import Dexie, { type Table } from "dexie";

export type SegmentAction = "skip" | "note";
export type SegmentSource = "manual" | "imported" | "muxcut";

export interface Segment {
  id: string;
  /** Canonical MuxCut/Rumble external ID. Preferred matching key. */
  externalId: string;
  /** Rumble URL slug, retained as a non-canonical fallback hint. */
  rumbleSlug: string | null;
  /** Canonical Rumble URL associated with the segment. */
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
}

export const SEGMENT_SCHEMA_VERSION = 1;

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
      segments: "id, externalId, rumbleSlug, category, enabled, updatedAt"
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
    schemaVersion: SEGMENT_SCHEMA_VERSION
  };

  await db.segments.put(segment);
  return segment;
}

export async function listSegments(externalId: string): Promise<Segment[]> {
  if (!externalId) return [];
  return db.segments.where("externalId").equals(externalId).toArray();
}

export async function setSegmentEnabled(id: string, enabled: boolean): Promise<void> {
  await db.segments.update(id, {
    enabled,
    updatedAt: new Date().toISOString()
  });
}

export async function deleteSegment(id: string): Promise<void> {
  await db.segments.delete(id);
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
        Math.abs(segment.startSeconds - input.startSeconds) < 0.001 &&
        Math.abs(segment.endSeconds - input.endSeconds) < 0.001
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

function roundSeconds(value: number): number {
  return Math.round(value * 1000) / 1000;
}
