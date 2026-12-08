import { useEffect, useMemo, useState } from "react";

import {
  SEGMENT_CATEGORIES,
  deleteSegment,
  exportSegments,
  listSegments,
  saveSegment,
  setSegmentEnabled,
  type Segment,
  type SegmentAction
} from "../lib/segments";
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

interface VideoInfoResponse {
  isRumble: boolean;
  hasVideo: boolean;
  currentTime: number | null;
  duration: number | null;
  identity: RumbleVideoIdentity;
  segments: ContentSegment[];
}

const delay = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

export default function App() {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [video, setVideo] = useState<VideoInfoResponse | null>(null);
  const [segments, setSegments] = useState<Segment[]>([]);

  const [externalId, setExternalId] = useState("");
  const [startInput, setStartInput] = useState("");
  const [endInput, setEndInput] = useState("");
  const [category, setCategory] = useState<string>(SEGMENT_CATEGORIES[0]);
  const [action, setAction] = useState<SegmentAction>("skip");
  const [label, setLabel] = useState("");
  const [notes, setNotes] = useState("");

  const activeExternalId = normalizeExternalId(externalId);

  const requestVideoInfo = async (): Promise<VideoInfoResponse> => {
    const [tab] = await browser.tabs.query({
      active: true,
      currentWindow: true
    });

    if (!tab.id) throw new Error("No active tab available.");

    const response = await browser.tabs.sendMessage(tab.id, {
      type: "MUXCUT_GET_RUMBLE_VIDEO"
    });

    if (!response) {
      throw new Error("MuxCut content script is not responding.");
    }

    return response as VideoInfoResponse;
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
        setExternalId(response.identity.externalId ?? "");
        await loadSegments(response.identity.externalId ?? "");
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

  const canSave = useMemo(() => {
    return Boolean(
      activeExternalId &&
      video?.isRumble &&
      parseTimeInput(startInput) !== null &&
      parseTimeInput(endInput) !== null
    );
  }, [activeExternalId, video?.isRumble, startInput, endInput]);

  const handleSave = async () => {
    const start = parseTimeInput(startInput);
    const end = parseTimeInput(endInput);

    if (start === null || end === null || !video || !activeExternalId) return;

    try {
      await saveSegment({
        externalId: activeExternalId,
        rumbleSlug: video.identity.urlSlug,
        rumbleUrl: video.identity.url,
        startSeconds: start,
        endSeconds: end,
        category,
        action,
        label,
        notes
      });

      setStartInput("");
      setEndInput("");
      setLabel("");
      setNotes("");
      await loadSegments(activeExternalId);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save segment.");
    }
  };

  const handleExport = async () => {
    if (!activeExternalId) return;

    const json = await exportSegments(activeExternalId);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = `muxcut-rumble-${activeExternalId}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="app">
      <header className="app-header">
        <div>
          <p className="eyebrow">MuxCut</p>
          <h1>Rumble Segments</h1>
        </div>
      </header>

      {status === "loading" && <p className="status">Loading Rumble video…</p>}

      {status === "error" && (
        <div className="card error-card">
          <h2>Connection issue</h2>
          <p>{error}</p>
          <p className="hint">Open a Rumble video page, then reopen this popup.</p>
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
              <span className="label">Playback</span>
              <span className="value mono">
                {video.currentTime === null
                  ? "Player not detected"
                  : `${formatSeconds(video.currentTime)} / ${
                      video.duration === null ? "unknown" : formatSeconds(video.duration)
                    }`}
              </span>
            </div>
          </section>

          <section className="card">
            <h2>MuxCut segments</h2>

            {video.segments.length === 0 ? (
              <p className="empty">No MuxCut segments available for this video.</p>
            ) : (
              <ul className="segment-list">
                {video.segments.map((segment, index) => (
                  <li key={`${segment.start}-${segment.end}-${index}`}>
                    <div className="segment-main">
                      <span className="category">{segment.category}</span>
                      <span className="time">
                        {formatSeconds(segment.start)} –{" "}
                        {formatSeconds(segment.end)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <h2>New segment</h2>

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
                  onChange={(event) => setAction(event.target.value as SegmentAction)}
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
                onClick={handleSave}
              >
                Save segment
              </button>

              <button
                type="button"
                className="secondary"
                disabled={!activeExternalId}
                onClick={handleExport}
              >
                Export JSON
              </button>
            </div>
          </section>

          <section className="card">
            <h2>Local segments</h2>

            {segments.length === 0 ? (
              <p className="empty">No local segments for this external ID.</p>
            ) : (
              <ul className="segment-list">
                {segments.map((segment) => (
                  <li key={segment.id} className={segment.enabled ? "" : "disabled"}>
                    <div className="segment-main">
                      <span className="category">{segment.category}</span>
                      <span className="time">
                        {formatSeconds(segment.startSeconds)} –{" "}
                        {formatSeconds(segment.endSeconds)}
                      </span>
                    </div>

                    {segment.label && (
                      <p className="segment-label">{segment.label}</p>
                    )}

                    <div className="segment-actions">
                      <button
                        type="button"
                        onClick={async () => {
                          await setSegmentEnabled(segment.id, !segment.enabled);
                          await loadSegments(activeExternalId);
                        }}
                      >
                        {segment.enabled ? "Disable" : "Enable"}
                      </button>

                      <button
                        type="button"
                        className="danger"
                        onClick={async () => {
                          await deleteSegment(segment.id);
                          await loadSegments(activeExternalId);
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <footer className="app-footer">
        <span>Local-first · MuxCut segments load automatically</span>
      </footer>
    </main>
  );
}
