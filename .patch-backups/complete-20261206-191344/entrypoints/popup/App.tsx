import { useEffect, useMemo, useState } from "react";

import {
  CANONICAL_RUMBLE_VARIANT,
  SEGMENT_CATEGORIES,
  deleteSegment,
  exportSegments,
  listLocalDrafts,
  listSegments,
  saveSegment,
  setSegmentEnabled,
  isSameSecond,
  type Segment,
  type SegmentAction
} from "../lib/segments";
import {
  MuxCutVariantConflictError,
  submitCanonicalRumbleSet,
  type MuxCutSubmissionSegment
} from "../lib/muxcut";
import { formatSeconds, parseTimeInput } from "../lib/format";
import {
  isRumbleUrl,
  normalizeExternalId,
  type RumbleVideoIdentity
} from "../lib/rumble";
import "./App.css";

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

function formatMuxCutTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const wholeSeconds = Math.floor(safe % 60);
  const milliseconds = Math.round((safe - Math.floor(safe)) * 1000);

  return [
    String(hours).padStart(2, "0"),
    String(minutes).padStart(2, "0"),
    String(wholeSeconds).padStart(2, "0")
  ].join(":") + `.${String(milliseconds).padStart(3, "0")}`;
}

function parseMuxCutSegmentsText(value: string): {
  segments: { category: string; start: number; end: number }[];
  errors: string[];
} {
  const segments: { category: string; start: number; end: number }[] = [];
  const errors: string[] = [];

  value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line, index) => {
      const match = line.match(/^(.+?)\s+-\s+(.+?)\s+(.+)$/);
      const where = `Line ${index + 1}`;

      if (!match) {
        errors.push(
          `${where} must use: START - END Category.`
        );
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

export default function App() {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [video, setVideo] = useState<VideoInfoResponse | null>(null);
  const [canonicalSegments, setCanonicalSegments] = useState<ContentSegment[]>([]);
  const [canonicalSet, setCanonicalSet] = useState<CanonicalSetInfo | null>(null);
  const [segments, setSegments] = useState<Segment[]>([]);

  const [startInput, setStartInput] = useState("");
  const [endInput, setEndInput] = useState("");
  const [category, setCategory] = useState<string>(SEGMENT_CATEGORIES[0]);
  const [action, setAction] = useState<SegmentAction>("skip");
  const [label, setLabel] = useState("");
  const [notes, setNotes] = useState("");

  const [clipboardStatus, setClipboardStatus] = useState<string | null>(null);
  const [submissionStatus, setSubmissionStatus] = useState<
    "idle" | "working" | "success" | "error"
  >("idle");
  const [submissionMessage, setSubmissionMessage] = useState<string | null>(null);

  const externalId = normalizeExternalId(video?.identity.externalId ?? "");
  const duration = video?.duration ?? null;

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

  const loadCanonicalSegments = async (id: string) => {
    if (!id) {
      setCanonicalSegments([]);
      setCanonicalSet(null);
      return;
    }

    const response = await browser.runtime.sendMessage({
      type: "MUXCUT_FETCH_SEGMENTS",
      externalId: id,
      sourceUrl: video?.identity.url ?? ""
    });

    if (!response?.ok) {
      throw new Error(response?.error ?? "Could not load MuxCut segments.");
    }

    setCanonicalSet(response.canonicalSet ?? null);
    setCanonicalSegments(response.segments ?? []);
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

          await delay(500);
        }

        if (cancelled || !response) {
          throw new Error("Could not detect the Rumble video player.");
        }

        setVideo(response);

        const id = normalizeExternalId(response.identity.externalId ?? "");

        if (id) {
          await loadCanonicalSegments(id);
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
      plan.blockers.push("A Rumble video and MuxCut external ID are required.");
      return plan;
    }

    if (localDrafts.length === 0) {
      plan.blockers.push("Add at least one local draft segment before submitting.");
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
            )} and ${formatSeconds(second.start)}–${formatSeconds(second.end)}`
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

  const handleImportFromClipboard = async () => {
    if (!externalId || !video) return;

    try {
      const text = await navigator.clipboard.readText();
      const { segments: parsed, errors } = parseMuxCutSegmentsText(text);

      if (errors.length > 0) {
        const firstError = errors[0] ?? "Could not parse the clipboard segments.";
        setClipboardStatus(firstError);
        return;
      }

      let imported = 0;

      for (const segment of parsed) {
        await saveSegment({
          externalId,
          rumbleSlug: video.identity.urlSlug,
          rumbleUrl: video.identity.url,
          startSeconds: segment.start,
          endSeconds: segment.end,
          category: segment.category,
          action: "skip",
          label: segment.category,
          notes: "",
          variant: CANONICAL_RUMBLE_VARIANT,
          segmentSetId: canonicalSet?.id ?? null,
          submissionStatus: "local"
        });

        imported += 1;
      }

      await loadSegments(externalId);
      setClipboardStatus(`Imported ${imported} draft segment(s).`);
    } catch (caught) {
      setClipboardStatus(
        caught instanceof Error
          ? caught.message
          : "Could not import segments from the clipboard."
      );
    }
  };

  const handleExportToClipboard = async () => {
    if (!externalId) return;

    try {
      const segments = await listSegments(externalId);
      const payload = {
        format: "muxcut-rumble-segments",
        version: 2,
        externalId,
        segments
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json"
      });
      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = url;
      link.download = `${externalId}.segments.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);

      setClipboardStatus(`Exported ${segments.length} segment(s).`);
    } catch (caught) {
      setClipboardStatus(
        caught instanceof Error
          ? caught.message
          : "Could not export segments."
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

  const handleExportFile = async () => {
    if (!externalId) return;

    const json = await exportSegments(externalId);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = `muxcut-rumble-${externalId}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmit = async () => {
    if (!video || !externalId || !canSubmit) return;

    setSubmissionStatus("working");
    setSubmissionMessage(null);
    setError(null);

    try {
      const result = await submitCanonicalRumbleSet({
        sourceUrl: video.identity.url,
        durationSeconds: duration ?? undefined,
        submittedBy: "GSM",
        segments: buildSubmissionPlan.segments
      });

      setSubmissionStatus("success");
      setSubmissionMessage(result.message);
      await loadSegments(externalId);
      await loadCanonicalSegments(externalId);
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
    <li key={key} className="segment-row">
      <details>
        <summary className="segment-summary">
          <span className="segment-category">
            <span
              className="category-dot"
              style={{ backgroundColor: categoryColor(category) }}
            />
            <span className="summary-label">{category}</span>
          </span>

          <span className="time">
            {formatSeconds(start)} – {formatSeconds(end)}
          </span>
        </summary>

        <div className="segment-actions">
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
    <main className="app">
      <header className="app-header">
        <div className="header-title">
          <p className="eyebrow">MuxCut</p>
          <h1>Rumble Segments</h1>
        </div>

        <div className="header-actions">
          <button
            type="button"
            title="Import MuxCut segment text from the clipboard"
            onClick={() => void handleImportFromClipboard()}
          >
            Import
          </button>

          <button
            type="button"
            aria-label="Export segments"
            title="Export segments"
            className="icon-button export-button"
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
              className="icon"
              aria-hidden="true"
            >
              <path d="M4 10v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9"></path>
              <path d="M12 15V3"></path>
              <path d="M8 7l4-4 4 4"></path>
            </svg>
          </button>
        </div>
      </header>

      {clipboardStatus && <p className="clipboard-status">{clipboardStatus}</p>}

      {status === "loading" && <p className="status">Loading Rumble video…</p>}

      {status === "error" && (
        <div className="card error-card">
          <h2>Connection issue</h2>
          <p>{error}</p>
          <p className="hint">
            Open a Rumble video page, then reopen this popup.
          </p>
        </div>
      )}

      {status === "ready" && video && (
        <>
          <section className="card">
            <div className="field-row">
              <span className="label">Rumble page</span>
              <span className={video.isRumble ? "badge ok" : "badge warn"}>
                {video.isRumble ? "Detected" : "Not Rumble"}
              </span>
            </div>

            <div className="field-row">
              <span className="label">Video</span>
              <span className="value">{video.identity.title ?? "Untitled"}</span>
            </div>

            <div className="field-row">
              <span className="label">MuxCut ID</span>
              <span className="value mono">
                {video.identity.externalId ?? "Not detected"}
              </span>
            </div>

            <div className="field-row">
              <span className="label">Canonical variant</span>
              <span className="value mono">
                {canonicalSet ? `1 · ${canonicalSet.id}` : "Not found"}
              </span>
            </div>

            <div className="field-row">
              <span className="label">Playback</span>
              <span className="value mono">
                {video.currentTime === null
                  ? "Player not detected"
                  : `${formatSeconds(video.currentTime)} / ${
                      video.duration === null
                        ? "unknown"
                        : formatSeconds(video.duration)
                    }`}
              </span>
            </div>
          </section>

          <section className="card">
            <h2>Canonical MuxCut variant 1</h2>

            {canonicalSegments.length === 0 ? (
              <p className="empty">
                No canonical MuxCut segment set exists for this video yet.
              </p>
            ) : (
              <ul className="segment-list">
                {canonicalSegments.map((segment, index) =>
                  renderSegmentRow(
                    `canonical-${index}`,
                    segment.category,
                    segment.start,
                    segment.end
                  )
                )}
              </ul>
            )}
          </section>

          <section className="card submission-controls">
            <h2>Create segment</h2>

            <div className="capture-row">
              <button
                type="button"
                className="capture-button"
                onClick={() => void captureCurrentTime(setStartInput)}
              >
                Start segment now
              </button>

              <button
                type="button"
                className="capture-button"
                onClick={() => void captureCurrentTime(setEndInput)}
              >
                End segment now
              </button>
            </div>

            <div className="time-row">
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

            <div className="select-row">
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

            <label className="field">
              <span>Notes</span>
              <textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Optional local notes"
                rows={2}
              />
            </label>

            <div className="actions">
              <button
                type="button"
                className="primary"
                disabled={!canSave}
                onClick={() => void handleSave()}
              >
                Save draft
              </button>

              <button
                type="button"
                className="secondary"
                disabled={!externalId}
                onClick={() => void handleExportFile()}
              >
                Export JSON
              </button>
            </div>
          </section>

          <section className="card">
            <h2>Local drafts</h2>

            {segments.length === 0 ? (
              <p className="empty">No local segments for this external ID.</p>
            ) : (
              <ul className="segment-list">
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
            )}
          </section>

          <section className="card">
            <h2>Submission review</h2>

            {buildSubmissionPlan.notices.length > 0 && (
              <ul className="notice-list">
                {buildSubmissionPlan.notices.map((notice, index) => (
                  <li key={`notice-${index}`}>{notice}</li>
                ))}
              </ul>
            )}

            {buildSubmissionPlan.blockers.length > 0 && (
              <ul className="blocker-list">
                {buildSubmissionPlan.blockers.map((blocker, index) => (
                  <li key={`blocker-${index}`}>{blocker}</li>
                ))}
              </ul>
            )}

            {canonicalSet ? (
              <p className="hint">
                MuxCut already has a canonical variant 1 segment set for this
                video. The current MuxCut API does not support appending new
                segments to an existing canonical set.
              </p>
            ) : (
              <p className="hint">
                Submitting will create canonical MuxCut variant 1 for this
                Rumble video.
              </p>
            )}

            <button
              type="button"
              className="primary full"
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
                    ? "error-message"
                    : "success-message"
                }
              >
                {submissionMessage}
              </p>
            )}
          </section>
        </>
      )}

      <footer className="app-footer">
        <span>Local-first · Canonical MuxCut variant 1</span>
      </footer>
    </main>
  );
}
