import type { SegmentInput } from "./segments";

export const MUXCUT_API_BASE = "https://megacut-web.onrender.com";

export interface MuxCutSegmentSetSummary {
  id: string;
  title?: string;
  platform?: string;
  sourceUrl?: string;
  externalId?: string;
  durationSeconds?: number;
  segmentCount?: number;
  status?: string;
}

export interface MuxCutSegment {
  start: number;
  end: number;
  category: string;
}

export interface MuxCutSegmentSet extends MuxCutSegmentSetSummary {
  segments?: MuxCutSegment[];
}

function normalizeUrl(value: string | null | undefined): string {
  try {
    const url = new URL(value ?? "");
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return (value ?? "").trim();
  }
}

export async function findMuxCutSet(input: {
  externalId: string | null;
  sourceUrl: string;
}): Promise<MuxCutSegmentSetSummary | null> {
  const response = await fetch(`${MUXCUT_API_BASE}/api/segment-sets`);

  if (!response.ok) {
    throw new Error(`MuxCut API returned HTTP ${response.status}`);
  }

  const sets: MuxCutSegmentSetSummary[] = await response.json();
  const normalizedSourceUrl = normalizeUrl(input.sourceUrl);

  return (
    sets.find((set) => {
      if (input.externalId && set.externalId === input.externalId) {
        return true;
      }

      return normalizeUrl(set.sourceUrl) === normalizedSourceUrl;
    }) ?? null
  );
}

export async function fetchMuxCutSet(id: string): Promise<MuxCutSegmentSet> {
  const response = await fetch(
    `${MUXCUT_API_BASE}/api/segment-sets/${encodeURIComponent(id)}`
  );

  if (!response.ok) {
    throw new Error(`MuxCut API returned HTTP ${response.status}`);
  }

  return response.json();
}

export function mapMuxCutSegments(
  set: MuxCutSegmentSet
): SegmentInput[] {
  return (set.segments ?? []).map((segment) => ({
    externalId: set.externalId ?? "",
    rumbleSlug: null,
    rumbleUrl: set.sourceUrl ?? "",
    startSeconds: segment.start,
    endSeconds: segment.end,
    category: segment.category,
    action: "skip",
    label: segment.category,
    notes: "",
    source: "muxcut"
  }));
}
