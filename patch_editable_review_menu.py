from pathlib import Path
import shutil


def replace_once(path: Path, old: str, new: str, label: str) -> None:
    text = path.read_text(encoding="utf-8")
    count = text.count(old)

    if count != 1:
        raise SystemExit(
            f"Expected exactly one occurrence of {label!r} in {path}, found {count}."
        )

    path.write_text(text.replace(old, new, 1), encoding="utf-8")
    print(f"Applied: {label}")


def replace_between_once(
    path: Path,
    start_marker: str,
    end_marker: str,
    replacement: str,
    label: str,
) -> None:
    text = path.read_text(encoding="utf-8")
    start = text.find(start_marker)
    end = text.find(end_marker, start + len(start_marker))

    if start == -1 or end == -1:
        raise SystemExit(f"Could not locate markers for {label!r} in {path}.")

    updated = text[:start] + replacement + text[end:]
    path.write_text(updated, encoding="utf-8")
    print(f"Applied: {label}")


background = Path("entrypoints/background.ts")
segments = Path("entrypoints/lib/segments.ts")
content = Path("entrypoints/content.ts")

for path in (background, segments, content):
    if not path.exists():
        raise SystemExit(f"Missing required file: {path}")

    backup = path.with_suffix(path.suffix + ".editable-review.bak")

    if not backup.exists():
        shutil.copy2(path, backup)

# 1. Add a partial-update function to the local segment store.
replace_once(
    segments,
    '''export async function deleteSegment(id: string): Promise<void> {
  await db.segments.delete(id);
}''',
    '''export async function deleteSegment(id: string): Promise<void> {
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
}''',
    "segments updateSegment",
)

# 2. Import the update helper in the background script.
replace_once(
    background,
    '''import {
  deleteSegment,
  listLocalDrafts,
  saveSegment
} from "./lib/segments";''',
    '''import {
  deleteSegment,
  listLocalDrafts,
  saveSegment,
  updateSegment
} from "./lib/segments";''',
    "background update import",
)

# 3. Add the update-draft message handler.
replace_once(
    background,
    '''    if (message?.type === "MUXCUT_DELETE_LOCAL_DRAFT") {''',
    '''    if (message?.type === "MUXCUT_UPDATE_LOCAL_DRAFT") {
      void (async () => {
        try {
          const id = message.id ?? "";

          if (!id) {
            sendResponse({ ok: false, error: "Missing draft ID." });
            return;
          }

          const segment = await updateSegment(id, {
            category: message.category,
            startSeconds: message.startSeconds,
            endSeconds: message.endSeconds,
            label: message.label,
            notes: message.notes,
            enabled: message.enabled
          });

          sendResponse({ ok: true, segment });
        } catch (error) {
          sendResponse({
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : "Could not update the local draft."
          });
        }
      })();

      return true;
    }

    if (message?.type === "MUXCUT_DELETE_LOCAL_DRAFT") {''',
    "background update handler",
)

# 4. Add MuxCut review categories to the content script.
replace_once(
    content,
    'const REVIEW_OVERLAY_ID = "muxcut-rumble-draft-review";',
    '''const REVIEW_OVERLAY_ID = "muxcut-rumble-draft-review";
const REVIEW_CATEGORIES = [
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
];''',
    "content review categories",
)

# 5. Replace the read-only draft list with an editable one.
replace_between_once(
    content,
    '    const refreshDraftReview = async () => {',
    '    const createDraftReview = () => {',
    '''    const formatReviewTime = (seconds: number): string => {
      const total = Math.max(0, Math.floor(seconds));
      const minutes = Math.floor(total / 60);
      const remaining = total % 60;

      return `${minutes}:${remaining.toString().padStart(2, "0")}`;
    };

    const refreshDraftReview = async () => {
      const overlay = document.getElementById(REVIEW_OVERLAY_ID);

      if (!overlay) return;

      const identity = buildIdentity();

      if (!identity.externalId) {
        const body = overlay.querySelector<HTMLElement>(
          "[data-muxcut-review-body]"
        );

        if (body) {
          body.textContent = "No canonical Rumble video ID was found.";
        }

        return;
      }

      const response = await browser.runtime.sendMessage({
        type: "MUXCUT_GET_LOCAL_DRAFTS",
        externalId: identity.externalId
      });

      const body = overlay.querySelector<HTMLElement>(
        "[data-muxcut-review-body]"
      );

      if (!body) return;

      if (!response?.ok) {
        body.textContent = response?.error ?? "Could not load local drafts.";
        return;
      }

      const drafts = (response.drafts ?? []) as ReviewDraft[];
      const sorted = [...drafts].sort((a, b) => a.start - b.start);

      body.textContent = "";

      if (sorted.length === 0) {
        body.textContent = "No local drafts for this video.";
        return;
      }

      for (const draft of sorted) {
        const row = document.createElement("div");

        Object.assign(row.style, {
          display: "flex",
          flexDirection: "column",
          gap: "8px",
          padding: "10px",
          border: "1px solid rgba(255, 255, 255, 0.15)",
          borderRadius: "6px",
          background: "rgba(255, 255, 255, 0.05)"
        });

        const topRow = document.createElement("div");

        Object.assign(topRow.style, {
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px"
        });

        const categorySelect = document.createElement("select");
        categorySelect.setAttribute("aria-label", "Draft category");

        Object.assign(categorySelect.style, {
          padding: "4px",
          fontSize: "12px",
          borderRadius: "4px",
          border: "1px solid rgba(255, 255, 255, 0.25)",
          background: "#12161c",
          color: "#fff"
        });

        for (const category of REVIEW_CATEGORIES) {
          const option = document.createElement("option");
          option.value = category;
          option.textContent = category.replace(/_/g, " ");
          option.selected = category === draft.category;
          categorySelect.appendChild(option);
        }

        const timeLabel = document.createElement("span");
        timeLabel.textContent =
          draft.end === "end"
            ? `${formatReviewTime(draft.start)}–end`
            : `${formatReviewTime(draft.start)}–${formatReviewTime(draft.end)}`;

        Object.assign(timeLabel.style, {
          color: "#fff",
          fontSize: "12px"
        });

        topRow.append(categorySelect, timeLabel);

        const editRow = document.createElement("div");

        Object.assign(editRow.style, {
          display: "none",
          alignItems: "center",
          gap: "6px",
          flexWrap: "wrap"
        });

        const startInput = document.createElement("input");
        startInput.type = "text";
        startInput.value = formatReviewTime(draft.start);
        startInput.setAttribute("aria-label", "Draft start time");

        const endInput = document.createElement("input");
        endInput.type = "text";
        endInput.value = draft.end === "end" ? "" : formatReviewTime(draft.end);
        endInput.placeholder = "end";
        endInput.setAttribute("aria-label", "Draft end time");

        for (const input of [startInput, endInput]) {
          Object.assign(input.style, {
            width: "72px",
            padding: "4px",
            fontSize: "12px",
            borderRadius: "4px",
            border: "1px solid rgba(255, 255, 255, 0.25)",
            background: "#12161c",
            color: "#fff"
          });
        }

        const nowStartButton = document.createElement("button");
        nowStartButton.type = "button";
        nowStartButton.textContent = "Start now";

        const nowEndButton = document.createElement("button");
        nowEndButton.type = "button";
        nowEndButton.textContent = "End now";

        for (const button of [nowStartButton, nowEndButton]) {
          Object.assign(button.style, {
            padding: "4px 6px",
            fontSize: "11px",
            border: "1px solid rgba(255, 255, 255, 0.25)",
            borderRadius: "4px",
            background: "transparent",
            color: "#fff",
            cursor: "pointer"
          });
        }

        nowStartButton.addEventListener("click", () => {
          const video = getVideo();

          if (video) {
            startInput.value = formatReviewTime(video.currentTime);
          }
        });

        nowEndButton.addEventListener("click", () => {
          const video = getVideo();

          if (video) {
            endInput.value = formatReviewTime(video.currentTime);
          }
        });

        editRow.append(
          startInput,
          nowStartButton,
          endInput,
          nowEndButton
        );

        const actions = document.createElement("div");

        Object.assign(actions.style, {
          display: "flex",
          alignItems: "center",
          gap: "6px",
          flexWrap: "wrap"
        });

        const makeButton = (
          text: string,
          color: string,
          disabled = false
        ) => {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = text;
          button.disabled = disabled;

          Object.assign(button.style, {
            padding: "4px 8px",
            fontSize: "11px",
            border: `1px solid ${color}`,
            borderRadius: "4px",
            background: "transparent",
            color,
            cursor: disabled ? "not-allowed" : "pointer"
          });

          return button;
        };

        const previewButton = makeButton(
          "Preview",
          "#f26d00",
          draft.end === "end"
        );
        const previewEndButton = makeButton(
          "Preview end",
          "#f26d00",
          draft.end === "end"
        );
        const inspectButton = makeButton("Inspect", "#8ab4ff");
        const editButton = makeButton("Edit", "#fff");
        const saveButton = makeButton("Save", "#4ade80", true);
        const deleteButton = makeButton("Delete", "#ff6b6b");

        previewButton.addEventListener("click", () => {
          if (draft.end === "end") return;

          previewSegment({
            start: draft.start,
            end: draft.end,
            mode: "start"
          });
        });

        previewEndButton.addEventListener("click", () => {
          if (draft.end === "end") return;

          previewSegment({
            start: draft.start,
            end: draft.end,
            mode: "end"
          });
        });

        inspectButton.addEventListener("click", () => {
          const video = getVideo();

          if (video) {
            video.currentTime = Math.max(0, draft.start + 0.0001);

            if (!video.paused) {
              video.pause();
            }
          }
        });

        let editing = false;

        editButton.addEventListener("click", () => {
          editing = !editing;
          editRow.style.display = editing ? "flex" : "none";
          saveButton.disabled = !editing;
          editButton.textContent = editing ? "Cancel" : "Edit";
        });

        saveButton.addEventListener("click", async () => {
          const parseReviewTime = (value: string): number | null => {
            const parts = value.trim().split(":").map(Number);

            if (parts.some((part) => !Number.isFinite(part))) return null;

            if (parts.length === 1) return parts[0];
            if (parts.length === 2) return parts[0] * 60 + parts[1];
            if (parts.length === 3) {
              return parts[0] * 3600 + parts[1] * 60 + parts[2];
            }

            return null;
          };

          const start = parseReviewTime(startInput.value);
          const end = draft.end === "end" ? null : parseReviewTime(endInput.value);

          if (start === null || (draft.end !== "end" && end === null)) {
            alert("Enter valid start and end times.");
            return;
          }

          const resolvedEnd =
            draft.end === "end"
              ? draft.end
              : (end as number);

          const response = await browser.runtime.sendMessage({
            type: "MUXCUT_UPDATE_LOCAL_DRAFT",
            id: draft.id,
            category: categorySelect.value,
            startSeconds: start,
            endSeconds: resolvedEnd
          });

          if (!response?.ok) {
            alert(response?.error ?? "Could not save the draft.");
            return;
          }

          editing = false;
          editRow.style.display = "none";
          saveButton.disabled = true;
          editButton.textContent = "Edit";

          await refreshDraftReview();
        });

        deleteButton.addEventListener("click", async () => {
          if (
            !window.confirm(
              "Delete this local MuxCut draft? This cannot be undone."
            )
          ) {
            return;
          }

          await browser.runtime.sendMessage({
            type: "MUXCUT_DELETE_LOCAL_DRAFT",
            id: draft.id
          });

          await refreshDraftReview();
        });

        categorySelect.addEventListener("change", async () => {
          await browser.runtime.sendMessage({
            type: "MUXCUT_UPDATE_LOCAL_DRAFT",
            id: draft.id,
            category: categorySelect.value
          });

          await refreshDraftReview();
        });

        actions.append(
          previewButton,
          previewEndButton,
          inspectButton,
          editButton,
          saveButton,
          deleteButton
        );

        row.append(topRow, editRow, actions);
        body.appendChild(row);
      }
    };

''',
    "editable review menu",
)

print("Editable review-menu patch complete.")
