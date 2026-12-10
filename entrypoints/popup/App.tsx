import { useEffect, useMemo, useState } from "react";

import {
  CANONICAL_RUMBLE_VARIANT,
  SEGMENT_CATEGORIES,
  deleteSegment,
  listSegments,
  saveSegment,
  setSegmentEnabled,
  isSameSecond,
  type Segment,
  type SegmentAction
} from "../lib/segments";
import {
  MuxCutVariantConflictError,
  segmentSetToText,
  submitCanonicalRumbleSet,
  type MuxCutSegment,
  type MuxCutSubmissionSegment
} from "../lib/muxcut";
import { formatSeconds, parseTimeInput } from "../lib/format";
import { ensurePrivacyConsent } from "../lib/consent";
import {
  isRumbleUrl,
  normalizeExternalId,
  type RumbleVideoIdentity
} from "../lib/rumble";
import "./App.css";

const sendPopupCommand = async (type: string) => {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true
  });

  if (!tab?.id) {
    console.warn("[MuxCut] popup: no active tab found.");
    return;
  }

  try {
    await chrome.tabs.sendMessage(tab.id, { type });
  } catch (error) {
    console.warn("[MuxCut] popup command failed:", error);
  }
};

interface ContentSegment {
  start: number;
  end: number;
  category: string;
}

interface CanonicalSetInfo {
  id: string;
  externalId: string;
  variant: number;
  durationSeconds: number | null;
  sourceUrl: string;
}

interface VideoInfoResponse {
  isRumble: boolean;
  hasVideo: boolean;
  currentTime: number | null;
  duration: number | null;
  identity: RumbleVideoIdentity;
  segments: ContentSegment[];
}

interface SubmissionPlan {
  segments: MuxCutSubmissionSegment[];
  notices: string[];
  blockers: string[];
}

interface ParsedClipboardSegment {
  category: string;
  start: number;
  end: number;
}

const delay = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

const categoryColor = (category: string): string => {
  const value = category.toLowerCase();

  if (value.includes("sponsor")) return "#00d400";
  if (value.includes("self")) return "#ffff00";
  if (value.includes("interaction")) return "#cc00ff";
  if (value.includes("intro")) return "#00ffff";
  if (value.includes("outro")) return "#0202ed";
  if (value.includes("preview")) return "#008fd6";
  if (value.includes("filler")) return "#7300ff";
  if (value.includes("music")) return "#ff9900";
  if (value.includes("intermission")) return "#4c8dff";
  return "#a7b2c2";
};

function parseMuxCutSegmentsText(value: string): {
  segments: ParsedClipboardSegment[];
  errors: string[];
} {
  const segments: ParsedClipboardSegment[] = [];
  const errors: string[] = [];

  value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line, index) => {
      const match = line.match(/^(.+?)\s+-\s+(.+?)\s+(.+)$/);
      const where = `Line ${index + 1}`;

      if (!match) {
        errors.push(`${where} must use: START - END Category.`);
        return;
      }

      const rawStart = match[1] ?? "";
      const rawEnd = (match[2] ?? "").trim().toLowerCase();
      const category = (match[3] ?? "").trim();
      const start = parseTimeInput(rawStart);

      if (start === null) {
        errors.push(`${where}: invalid start timestamp.`);
        return;
      }

      const end = rawEnd === "end" ? null : parseTimeInput(rawEnd);

      if (rawEnd !== "end" && end === null) {
        errors.push(`${where}: invalid end timestamp.`);
        return;
      }

      const resolvedEnd = end ?? Number.MAX_SAFE_INTEGER;

      if (resolvedEnd <= start) {
        errors.push(`${where}: end must be later than start.`);
        return;
      }

      segments.push({
        category,
        start,
        end: resolvedEnd
      });
    });

  return { segments, errors };
}

interface ImportPreviewSegment {
  category: string;
  start: number;
  end: number | null;
}

interface ImportPreview {
  segments: ImportPreviewSegment[];
  warnings: string[];
  errors: string[];
}

function parseSponsorCutTime(value: string): number | null {
  const raw = value.trim();

  if (raw.toLowerCase() === "end") {
    return -1;
  }

  const parts = raw.split(":");
  const timeComponent = /^\d+(?:[.,]\d+)?$/;

  if (parts.length > 3 || parts.some((part) => !timeComponent.test(part))) {
    return null;
  }

  const parseSeconds = (input: string): number | null => {
    const seconds = Number.parseFloat(input.replace(",", "."));

    if (!Number.isFinite(seconds) || seconds >= 60) {
      return null;
    }

    return seconds;
  };

  const parseInteger = (input: string): number | null => {
    if (!/^\d+$/.test(input)) {
      return null;
    }

    const parsed = Number.parseInt(input, 10);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const first = parts[0];
  const second = parts[1];
  const third = parts[2];

  if (parts.length === 1 && first !== undefined) {
    const seconds = parseSeconds(first);
    return seconds === null ? null : seconds;
  }

  if (
    parts.length === 2 &&
    first !== undefined &&
    second !== undefined
  ) {
    const minutes = parseInteger(first);
    const seconds = parseSeconds(second);

    if (minutes === null || seconds === null) {
      return null;
    }

    return minutes * 60 + seconds;
  }

  if (
    parts.length === 3 &&
    first !== undefined &&
    second !== undefined &&
    third !== undefined
  ) {
    const hours = parseInteger(first);
    const minutes = parseInteger(second);
    const seconds = parseSeconds(third);

    if (
      hours === null ||
      minutes === null ||
      seconds === null ||
      minutes >= 60
    ) {
      return null;
    }

    return hours * 3600 + minutes * 60 + seconds;
  }

  return null;
}

function buildImportPreview(
  value: string,
  duration: number | null
): ImportPreview {
  const warnings: string[] = [];
  const errors: string[] = [];
  const parsed: ImportPreviewSegment[] = [];
  const seen = new Set<string>();

  value
    .split("\n")
    .forEach((rawLine, index) => {
      const lineNumber = index + 1;
      const line = rawLine.trim();

      if (!line || line.startsWith("#")) {
        return;
      }

      const match = line.match(/^\s*(\S+)\s*-\s*(\S+)(?:\s+(.*?))?\s*$/);

      if (!match) {
        errors.push(
          `Line ${lineNumber}: use START - END Category (for example, 0:00 - 8:50 Intermission).`
        );
        return;
      }

      const start = parseSponsorCutTime(match[1] ?? "");
      const endValue = parseSponsorCutTime(match[2] ?? "");
      const category = (match[3] ?? "").trim();

      if (start === null) {
        errors.push(`Line ${lineNumber}: invalid start timestamp.`);
        return;
      }

      if (endValue === null) {
        errors.push(`Line ${lineNumber}: invalid end timestamp.`);
        return;
      }

      if (!category) {
        errors.push(`Line ${lineNumber}: segment category is required.`);
        return;
      }

      if (start < 0) {
        errors.push(`Line ${lineNumber}: start time cannot be negative.`);
        return;
      }

      const endIsOpen = endValue < 0;
      let end: number | null = endIsOpen ? null : endValue;

      if (!endIsOpen && end !== null && end <= start) {
        errors.push(`Line ${lineNumber}: end must be greater than start.`);
        return;
      }

      if (duration !== null) {
        if (start >= duration) {
          errors.push(
            `Line ${lineNumber}: start is at or after the video duration.`
          );
          return;
        }

        if (end !== null && end > duration) {
          end = duration;
          warnings.push(
            `Line ${lineNumber}: end was clamped to the video duration.`
          );
        }

        if (end !== null && end <= start) {
          errors.push(
            `Line ${lineNumber}: segment becomes empty after duration clamping.`
          );
          return;
        }
      }

      const dedupeKey = `${start}|${end ?? "open"}|${category.toLowerCase()}`;

      if (seen.has(dedupeKey)) {
        return;
      }

      seen.add(dedupeKey);
      parsed.push({ category, start, end });
    });

  parsed.sort(
    (a, b) =>
      a.start - b.start ||
      (a.end ?? Number.POSITIVE_INFINITY) -
        (b.end ?? Number.POSITIVE_INFINITY)
  );

  const merged: ImportPreviewSegment[] = [];
  const mergedCategoryKeys: Set<string>[] = [];

  for (const segment of parsed) {
    const previous = merged[merged.length - 1];
    const previousKeys = mergedCategoryKeys[mergedCategoryKeys.length - 1];

    if (
      !previous ||
      !previousKeys ||
      segment.start > (previous.end ?? Number.POSITIVE_INFINITY)
    ) {
      merged.push({ ...segment });
      mergedCategoryKeys.push(new Set([segment.category.toLowerCase()]));
      continue;
    }

    if (segment.start < (previous.end ?? Number.POSITIVE_INFINITY)) {
      warnings.push(
        `Merging overlapping segments ${previous.start}–${previous.end ?? "end"} (${previous.category}) and ${segment.start}–${segment.end ?? "end"} (${segment.category}).`
      );
    }

    let category = previous.category;

    if (!previousKeys.has(segment.category.toLowerCase())) {
      category = `${category}+${segment.category}`;
      previousKeys.add(segment.category.toLowerCase());
    }

    merged[merged.length - 1] = {
      category,
      start: previous.start,
      end:
        previous.end === null || segment.end === null
          ? null
          : Math.max(previous.end, segment.end)
    };
  }

  return { segments: merged, warnings, errors };
}

export default function App() {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [video, setVideo] = useState<VideoInfoResponse | null>(null);
  const [canonicalSegments, setCanonicalSegments] = useState<ContentSegment[]>([]);
  const [canonicalSet, setCanonicalSet] = useState<CanonicalSetInfo | null>(null);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const [startInput, setStartInput] = useState("");
  const [endInput, setEndInput] = useState("");
  const [category, setCategory] = useState<string>(SEGMENT_CATEGORIES[0]);
  const [action, setAction] = useState<SegmentAction>("skip");
  const [label, setLabel] = useState("");
  const [notes, setNotes] = useState("");

  const [clipboardStatus, setClipboardStatus] = useState<string | null>(null);
  const [importEditorOpen, setImportEditorOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importing, setImporting] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(
    null
  );
  const [submissionStatus, setSubmissionStatus] = useState<
    "idle" | "working" | "success" | "error"
  >("idle");
  const [submissionMessage, setSubmissionMessage] = useState<string | null>(null);

  const externalId = normalizeExternalId(video?.identity.externalId ?? "");
  const duration = video?.duration ?? null;
  const segmentsLoaded = canonicalSegments.length > 0 || canonicalSet !== null;

  const requestVideoInfo = async (): Promise<VideoInfoResponse> => {
    const [tab] = await browser.tabs.query({
      active: true,
      currentWindow: true
    });

    const tabId = tab?.id;

    if (!tabId) throw new Error("No active tab available.");

    const response = await browser.tabs.sendMessage(tabId, {
      type: "MUXCUT_GET_RUMBLE_VIDEO"
    });

    if (!response) {
      throw new Error("MuxCut content script is not responding.");
    }

    return response as VideoInfoResponse;
  };

  const applyCanonicalResponse = (response: {
    canonicalSet: CanonicalSetInfo | null;
    segments: ContentSegment[];
  }) => {
    setCanonicalSet(response.canonicalSet);
    setCanonicalSegments(response.segments);
  };

  const loadCachedSegments = async (id: string) => {
    const response = await browser.runtime.sendMessage({
      type: "MUXCUT_GET_CACHED_SEGMENTS",
      externalId: id
    });

    if (response?.ok) {
      applyCanonicalResponse(response);
    }
  };

  const loadFreshSegments = async (id: string) => {
    setRefreshing(true);

    try {
      const response = await browser.runtime.sendMessage({
        type: "MUXCUT_FETCH_SEGMENTS",
        externalId: id,
        sourceUrl: video?.identity.url ?? ""
      });

      if (!response?.ok) {
        throw new Error(response?.error ?? "Could not load MuxCut segments.");
      }

      applyCanonicalResponse(response);
    } finally {
      setRefreshing(false);
    }
  };

  const loadSegments = async (id: string) => {
    if (!id) {
      setSegments([]);
      return;
    }

    setSegments(await listSegments(id));
  };

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        let response: VideoInfoResponse | null = null;

        for (let attempt = 0; attempt < 5; attempt += 1) {
          response = await requestVideoInfo();

          if (response.hasVideo) {
            break;
          }

          await delay(400);
        }

        if (cancelled || !response) {
          throw new Error("Could not detect the Rumble video player.");
        }

        setVideo(response);

        const id = normalizeExternalId(response.identity.externalId ?? "");

        if (id) {
          await loadCachedSegments(id);
          await loadSegments(id);
        }

        setStatus("ready");
      } catch (caught) {
        if (cancelled) return;

        setError(
          caught instanceof Error
            ? caught.message
            : "Could not communicate with the Rumble page."
        );
        setStatus("error");
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, []);

  const localDrafts = useMemo(
    () =>
      segments.filter(
        (segment) =>
          segment.enabled &&
          (segment.submissionStatus === "local" ||
            segment.submissionStatus === "rejected")
      ),
    [segments]
  );

  const buildSubmissionPlan = useMemo((): SubmissionPlan => {
    const plan: SubmissionPlan = {
      segments: [],
      notices: [],
      blockers: []
    };

    if (!externalId || !video) {
      plan.blockers.push(
        "A Rumble video and MuxCut external ID are required."
      );
      return plan;
    }

    if (localDrafts.length === 0) {
      plan.blockers.push(
        "Add at least one local draft segment before submitting."
      );
      return plan;
    }

    const working = localDrafts.map((draft) => ({
      category: draft.category,
      start: draft.startSeconds,
      end:
        duration !== null && draft.endSeconds > duration
          ? duration
          : draft.endSeconds
    }));

    for (const draft of localDrafts) {
      if (duration !== null && draft.endSeconds > duration) {
        plan.notices.push(
          `Clamped ${draft.category} ending from ${formatSeconds(
            draft.endSeconds
          )} to the video end, ${formatSeconds(duration)}.`
        );
      }
    }

    const exactDuplicate = working.some((draft) =>
      canonicalSegments.some(
        (canonical) =>
          canonical.category === draft.category &&
          isSameSecond(canonical.start, draft.start) &&
          isSameSecond(canonical.end, draft.end)
      )
    );

    if (exactDuplicate) {
      plan.blockers.push(
        "This exact segment already exists in the canonical MuxCut variant 1 set. Please reconsider the timing or submit a corrected range instead."
      );
    }

    const sameCategoryOverlaps: string[] = [];
    const differentCategoryOverlaps: string[] = [];

    for (let a = 0; a < working.length; a += 1) {
      for (let b = a + 1; b < working.length; b += 1) {
        const first = working[a];
        const second = working[b];

        if (!first || !second) continue;

        const overlaps =
          first.start < second.end && second.start < first.end;

        if (!overlaps) continue;

        if (first.category === second.category) {
          sameCategoryOverlaps.push(
            `${first.category}: ${formatSeconds(first.start)}–${formatSeconds(
              first.end
            )} and ${formatSeconds(second.start)}–${formatSeconds(
              second.end
            )}`
          );
        } else {
          differentCategoryOverlaps.push(
            `${first.category} overlaps ${second.category}.`
          );
        }
      }
    }

    if (sameCategoryOverlaps.length > 0) {
      plan.notices.push(
        `Overlapping same-category draft ranges will be merged into one range: ${sameCategoryOverlaps.join(
          "; "
        )}.`
      );
    }

    if (differentCategoryOverlaps.length > 0) {
      plan.notices.push(
        `Different-category segments overlap and will both remain active: ${differentCategoryOverlaps.join(
          " "
        )}`
      );
    }

    const merged: MuxCutSubmissionSegment[] = [];

    for (const draft of [...working].sort((a, b) => a.start - b.start)) {
      const previous = merged[merged.length - 1];

      if (
        previous &&
        previous.category === draft.category &&
        draft.start <= previous.end
      ) {
        previous.end = Math.max(previous.end, draft.end);
        continue;
      }

      merged.push({
        category: draft.category,
        start: draft.start,
        end: draft.end
      });
    }

    plan.segments = merged;
    return plan;
  }, [canonicalSegments, duration, externalId, localDrafts, video]);

  const canSave = useMemo(() => {
    return Boolean(
      externalId &&
        video?.isRumble &&
        parseTimeInput(startInput) !== null &&
        parseTimeInput(endInput) !== null
    );
  }, [externalId, video?.isRumble, startInput, endInput]);

  const canSubmit = useMemo(() => {
    return (
      !canonicalSet &&
      submissionStatus !== "working" &&
      buildSubmissionPlan.blockers.length === 0
    );
  }, [buildSubmissionPlan.blockers.length, canonicalSet, submissionStatus]);

  const previewSegment = async (
    start: number,
    end: number,
    mode: "start" | "end"
  ) => {
    const [tab] = await browser.tabs.query({
      active: true,
      currentWindow: true
    });

    const tabId = tab?.id;
    if (!tabId) return;

    await browser.tabs.sendMessage(tabId, {
      type: "MUXCUT_PREVIEW_SEGMENT",
      start,
      end,
      mode
    });
  };

  const captureCurrentTime = async (
    setter: (value: string) => void
  ): Promise<void> => {
    const response = await requestVideoInfo();

    if (response.currentTime === null) {
      setClipboardStatus("Could not read the current playback time.");
      return;
    }

    setter(formatSeconds(response.currentTime));
  };

  const buildAndShowImportPreview = () => {
    setImportPreview(buildImportPreview(importText, duration));
    setClipboardStatus(null);
  };

  const handleSaveImportedDrafts = async () => {
    if (!externalId || !video || !importPreview) return;

    const firstError = importPreview.errors[0];

    if (importPreview.errors.length > 0 && firstError !== undefined) {
      setClipboardStatus(firstError);
      return;
    }

    if (
      importPreview.segments.some(
        (segment) => segment.end === null && duration === null
      )
    ) {
      setClipboardStatus(
        "Resolve the Rumble video duration before saving open-ended segments."
      );
      return;
    }

    setImporting(true);

    try {
      let imported = 0;

      for (const segment of importPreview.segments) {
        const end = segment.end ?? duration;

        if (end === null) {
          continue;
        }

        await saveSegment({
          externalId,
          rumbleSlug: video.identity.urlSlug,
          rumbleUrl: video.identity.url,
          startSeconds: segment.start,
          endSeconds: end,
          category: segment.category,
          action: "skip",
          label: segment.category,
          notes: "",
          source: "imported",
          variant: CANONICAL_RUMBLE_VARIANT,
          segmentSetId: canonicalSet?.id ?? null,
          submissionStatus: "local"
        });

        imported += 1;
      }

      await loadSegments(externalId);
      setImportText("");
      setImportPreview(null);
      setImportEditorOpen(false);
      setClipboardStatus(`Saved ${imported} local draft segment(s).`);

      if (imported > 0) {
        await sendPopupCommand("MUXCUT_POPUP_OPEN_SUBMISSION");
      }
    } catch (caught) {
      setClipboardStatus(
        caught instanceof Error
          ? caught.message
          : "Could not save the imported drafts."
      );
    } finally {
      setImporting(false);
    }
  };

  const handleExportToClipboard = async () => {
    if (!externalId) return;

    try {
      const exportSegments: MuxCutSegment[] = canonicalSegments.map(
        (segment) => ({
          start: segment.start,
          end: segment.end,
          category: segment.category
        })
      );

      const text = segmentSetToText(exportSegments);

      await navigator.clipboard.writeText(text);
      setClipboardStatus(
        `Copied ${exportSegments.length} canonical segment(s).`
      );
    } catch (caught) {
      setClipboardStatus(
        caught instanceof Error
          ? caught.message
          : "Could not copy segments to the clipboard."
      );
    }
  };

  const handleSave = async () => {
    const start = parseTimeInput(startInput);
    const end = parseTimeInput(endInput);

    if (start === null || end === null || !video || !externalId) return;

    try {
      await saveSegment({
        externalId,
        rumbleSlug: video.identity.urlSlug,
        rumbleUrl: video.identity.url,
        startSeconds: start,
        endSeconds: end,
        category,
        action,
        label,
        notes,
        variant: CANONICAL_RUMBLE_VARIANT,
        segmentSetId: canonicalSet?.id ?? null,
        submissionStatus: "local"
      });

      setStartInput("");
      setEndInput("");
      setLabel("");
      setNotes("");
      await loadSegments(externalId);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save segment."
      );
    }
  };

  const handleSubmit = async () => {
    if (!video || !externalId || !canSubmit) return;

    if (!(await ensurePrivacyConsent())) {
      setSubmissionStatus("error");
      setSubmissionMessage(
        "Submission cancelled. Privacy consent is required before sending data to MuxCut."
      );
      return;
    }

    setSubmissionStatus("working");
    setSubmissionMessage(null);
    setError(null);

    try {
      const result = await submitCanonicalRumbleSet({
        sourceUrl: video.identity.url,
        durationSeconds: duration ?? undefined,
        segments: buildSubmissionPlan.segments
      });

      setSubmissionStatus("success");
      setSubmissionMessage(result.message);
      await loadSegments(externalId);
      await loadFreshSegments(externalId);
    } catch (caught) {
      setSubmissionStatus("error");

      if (caught instanceof MuxCutVariantConflictError) {
        setSubmissionMessage(
          "MuxCut already has a canonical variant 1 segment set for this video. Appending new segments requires a MuxCut append-submission API."
        );
        return;
      }

      setSubmissionMessage(
        caught instanceof Error ? caught.message : "Could not submit segments."
      );
    }
  };

  const renderSegmentRow = (
    key: string,
    category: string,
    start: number,
    end: number,
    actions?: React.ReactNode
  ) => (
    <li key={key} className="segmentWrapper">
      <details className="votingButtons">
        <summary className="segmentSummary">
          <div>
            <span
              className="sponsorTimesCategoryColorCircle dot"
              style={{ backgroundColor: categoryColor(category) }}
            />
            <span className="summaryLabel">{category}</span>
          </div>

          <span className="time">
            {formatSeconds(start)} – {formatSeconds(end)}
          </span>
        </summary>

        <div className="segmentActions">
          <button
            type="button"
            onClick={() => void previewSegment(start, end, "start")}
          >
            Preview start
          </button>

          <button
            type="button"
            onClick={() => void previewSegment(start, end, "end")}
          >
            Preview end
          </button>

          {actions}
        </div>
      </details>
    </li>
  );

  return (
    <div id="muxcutPopup">
      <header className="sbPopupHeader">
        <div className="sbPopupLogo">MuxCut</div>
        
      </header>

      <p id="videoFound">
        {status === "error"
          ? (error ?? "Could not detect a Rumble video.")
          : video?.identity.title
            ? `Video found: ${video.identity.title}`
            : "Looking for a Rumble video…"}
      </p>

      {status === "error" && (
        <div className="noVideoState">
          <img src="/icons/sponsorcut.svg" alt="" width="48" height="48" />
          <h2>No Rumble video detected</h2>
          <p>Open a Rumble video to create and manage segments.</p>
          <button
            type="button"
            className="sbMediumButton"
            onClick={() => chrome.tabs.create({ url: chrome.runtime.getURL("options.html") })}
          >
            Open Settings
          </button>
        </div>
      )}

      {externalId && video && (
        <>
        <div className="issueReporterImportExport">
          <button
            type="button"
            title="Import segments"
            aria-label="Import segments"
            aria-expanded={importEditorOpen}
            className="rounded-md border border-transparent p-1.5 transition duration-150 ease-out hover:scale-105 hover:brightness-110 disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:hover:brightness-100"
            style={{
              backgroundColor: "var(--accent-bg, var(--accent, #f97316))",
              color: "var(--accent-contrast, white)"
            }}
            onClick={() => setImportEditorOpen((open) => !open)}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="import-icon"
              width="16"
              height="16"
              aria-hidden="true"
            >
              <path d="M12 3v12"></path>
              <path d="M8 11l4 4 4-4"></path>
              <path d="M4 19h16"></path>
            </svg>
          </button>

          <button
            type="button"
            aria-label="Export segments"
            title="Export segments"
            className="rounded-md border border-transparent p-1.5 transition duration-150 ease-out hover:scale-105 hover:brightness-110 disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:hover:brightness-100"
            style={{
              backgroundColor: "var(--accent-bg, var(--accent, #f97316))",
              color: "var(--accent-contrast, white)"
            }}
            onClick={() => void handleExportToClipboard()}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="export-icon"
              width="16"
              height="16"
              aria-hidden="true"
            >
              <path d="M4 10v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9"></path>
              <path d="M12 15V3"></path>
              <path d="M8 7l4-4 4 4"></path>
            </svg>
          </button>
        </div>

        {importEditorOpen && (
          <div className="importSegmentsMenu">
            <textarea
              rows={5}
              value={importText}
              placeholder={"0:00 - 8:50 Intermission\n51:52 - 54:44 Sponsor\n1:47:08 - end Sponsor"}
              onChange={(event) => {
                setImportText(event.target.value);
                setImportPreview(null);
              }}
            />

            <button
              type="button"
              onClick={buildAndShowImportPreview}
            >
              Review paste
            </button>

            {importPreview && (
              <div className="importPreview">
                {importPreview.errors.length > 0 && (
                  <ul className="importErrors">
                    {importPreview.errors.map((error, index) => (
                      <li key={`error-${index}`}>{error}</li>
                    ))}
                  </ul>
                )}

                {importPreview.warnings.length > 0 && (
                  <ul className="importWarnings">
                    {importPreview.warnings.map((warning, index) => (
                      <li key={`warning-${index}`}>{warning}</li>
                    ))}
                  </ul>
                )}

                {importPreview.errors.length === 0 && (
                  <>
                    <p className="importPreviewSummary">
                      {importPreview.segments.length} draft segment(s) ready
                      for review.
                    </p>

                    <div className="importPreviewActions">
                      <button
                        type="button"
                        disabled={
                          importing ||
                          importPreview.segments.length === 0 ||
                          importPreview.segments.some(
                            (segment) =>
                              segment.end === null && duration === null
                          )
                        }
                        onClick={() => void handleSaveImportedDrafts()}
                      >
                        {importing
                          ? "Saving…"
                          : `Save ${importPreview.segments.length} draft segment(s)`}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setImportPreview(null);
                          setImportEditorOpen(false);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
        </>
      )}

      {clipboardStatus && (
        <p className="clipboardStatus">{clipboardStatus}</p>
      )}

      {status === "loading" && <p className="status">Loading Rumble video…</p>}

      {status === "error" && (
        <div className="errorCard">
          <p>{error}</p>
          <p className="hint">
            Open a Rumble video page, then reopen this popup.
          </p>
        </div>
      )}

      {status === "ready" && video && (
        <>
          <button
            id="refreshSegmentsButton"
            type="button"
            disabled={refreshing || !externalId}
            onClick={() => {
              if (externalId) void loadFreshSegments(externalId);
            }}
          >
            {refreshing ? "Refreshing…" : "Refresh segments"}
          </button>

          <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "8px", width: "fit-content", margin: "8px auto" }}>
<button
            type="button"
            title="Add segment"
            aria-label="Add segment"
            onClick={() => void sendPopupCommand("MUXCUT_POPUP_START_SEGMENT")}
            className="rounded-md border border-transparent p-1.5 transition duration-150 ease-out hover:scale-105 hover:brightness-110 disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:hover:brightness-100"
            style={{
              backgroundColor: "var(--accent-bg, var(--accent, #f97316))",
              color: "var(--accent-contrast, white)"
            }}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              width="18"
              height="18"
              aria-hidden="true"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>

          <button
          type="button"
          title="Settings"
          aria-label="Settings"
          onClick={() => chrome.tabs.create({ url: chrome.runtime.getURL("options.html") })}
          className="rounded-md border border-transparent p-1.5 transition duration-150 ease-out hover:scale-105 hover:brightness-110 disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:hover:brightness-100"
          style={{
            backgroundColor: "var(--accent-bg, var(--accent, #f97316))",
            color: "var(--accent-contrast, white)"
          }}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            width="18"
            height="18"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="3"></circle>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
          </svg>
        </button>

          <button
            type="button"
            title="Review drafts"
            aria-label="Review drafts"
            onClick={() => void sendPopupCommand("MUXCUT_POPUP_OPEN_SUBMISSION")}
            className="rounded-md border border-transparent p-1.5 transition duration-150 ease-out hover:scale-105 hover:brightness-110 disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:hover:brightness-100"
            style={{
              backgroundColor: "var(--accent-bg, var(--accent, #f97316))",
              color: "var(--accent-contrast, white)"
            }}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              width="18"
              height="18"
              aria-hidden="true"
            >
              <path d="M4 6h16M4 12h16M4 18h10" />
            </svg>
          </button>
          </div>

          <section id="issueReporterContainer">
            <h2>Canonical MuxCut variant 1</h2>

            {canonicalSegments.length === 0 ? (
              <p className="empty">
                No canonical MuxCut segment set exists for this video yet.
              </p>
            ) : (
              <div id="issueReporterTimeButtons">
                <ul className="segmentList">
                  {canonicalSegments.map((segment, index) =>
                    renderSegmentRow(
                      `canonical-${index}`,
                      segment.category,
                      segment.start,
                      segment.end
                    )
                  )}
                </ul>
              </div>
            )}
          </section>

          <section className="sbControlsMenu">
            <h2>Create segment</h2>

            <div className="captureRow">
              <button
                type="button"
                className="sbMediumButton"
                onClick={() => void captureCurrentTime(setStartInput)}
              >
                Start segment now
              </button>

              <button
                type="button"
                className="sbMediumButton"
                onClick={() => void captureCurrentTime(setEndInput)}
              >
                End segment now
              </button>
            </div>

            <div className="timeRow">
              <label className="field">
                <span>Start</span>
                <input
                  value={startInput}
                  onChange={(event) => setStartInput(event.target.value)}
                  placeholder="1:23 or 83"
                />
              </label>

              <label className="field">
                <span>End</span>
                <input
                  value={endInput}
                  onChange={(event) => setEndInput(event.target.value)}
                  placeholder="2:05 or 125"
                />
              </label>
            </div>

            <div className="selectRow">
              <label className="field">
                <span>Category</span>
                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                >
                  {SEGMENT_CATEGORIES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Action</span>
                <select
                  value={action}
                  onChange={(event) =>
                    setAction(event.target.value as SegmentAction)
                  }
                >
                  <option value="skip">Skip</option>
                  <option value="note">Note</option>
                </select>
              </label>
            </div>

            <label className="field">
              <span>Label</span>
              <input
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder="Optional short label"
              />
            </label>

            <button
              type="button"
              className="sbMediumButton full"
              disabled={!canSave}
              onClick={() => void handleSave()}
            >
              Save draft
            </button>
          </section>

          <section id="issueReporterContainer">
            <h2>Local drafts</h2>

            {segments.length === 0 ? (
              <p className="empty">
                No local segments for this external ID.
              </p>
            ) : (
              <div id="issueReporterTimeButtons">
                <ul className="segmentList">
                  {segments.map((segment) =>
                    renderSegmentRow(
                      segment.id,
                      segment.category,
                      segment.startSeconds,
                      segment.endSeconds,
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await setSegmentEnabled(
                              segment.id,
                              !segment.enabled
                            );
                            await loadSegments(externalId ?? "");
                          }}
                        >
                          {segment.enabled ? "Disable" : "Enable"}
                        </button>

                        {segment.submissionStatus === "local" ||
                        segment.submissionStatus === "rejected" ? (
                          <button
                            type="button"
                            className="danger"
                            onClick={async () => {
                              await deleteSegment(segment.id);
                              await loadSegments(externalId ?? "");
                            }}
                          >
                            Delete
                          </button>
                        ) : null}
                      </>
                    )
                  )}
                </ul>
              </div>
            )}
          </section>

          <section id="mainControls">
            <h2 className="sbHeader">Submission</h2>

            {buildSubmissionPlan.notices.length > 0 && (
              <ul className="noticeList">
                {buildSubmissionPlan.notices.map((notice, index) => (
                  <li key={`notice-${index}`}>{notice}</li>
                ))}
              </ul>
            )}

            {buildSubmissionPlan.blockers.length > 0 && (
              <ul className="blockerList">
                {buildSubmissionPlan.blockers.map((blocker, index) => (
                  <li key={`blocker-${index}`}>{blocker}</li>
                ))}
              </ul>
            )}

            {canonicalSet ? (
              <p className="sponsorStartHint">
                MuxCut already has a canonical variant 1 segment set for this
                video. The current MuxCut API does not support appending new
                segments to an existing canonical set.
              </p>
            ) : (
              <p className="sponsorStartHint">
                Submitting will create canonical MuxCut variant 1 for this
                Rumble video.
              </p>
            )}

            <button
              id="submitTimes"
              type="button"
              className="sbMediumButton"
              disabled={!canSubmit}
              onClick={() => void handleSubmit()}
            >
              {submissionStatus === "working"
                ? "Submitting…"
                : "Submit to MuxCut variant 1"}
            </button>

            {submissionMessage && (
              <p
                className={
                  submissionStatus === "error"
                    ? "errorMessage"
                    : "successMessage"
                }
              >
                {submissionMessage}
              </p>
            )}
          </section>
        </>
      )}

      <footer id="sbFooter">
        <span>Local-first · Canonical MuxCut variant 1</span>
      </footer>
    </div>
  );
}
