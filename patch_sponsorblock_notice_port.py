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

    path.write_text(
        text[:start] + replacement + text[end:],
        encoding="utf-8",
    )
    print(f"Applied: {label}")


content = Path("entrypoints/content.ts")

if not content.exists():
    raise SystemExit("Missing entrypoints/content.ts")

backup = content.with_suffix(".ts.notice-port.bak")

if not backup.exists():
    shutil.copy2(content, backup)

# 1. Use SponsorBlock-like live draft records.
replace_once(
    content,
    '''interface ReviewDraft {
  id: string;
  start: number;
  end: number | "end";
  category: string;
}''',
    '''interface ActiveDraft {
  id: string;
  start: number;
  end: number | null;
  category: string;
  persisted: boolean;
}''',
    "active draft interface",
)

# 2. Add the live draft state used by the notice and preview bar.
replace_once(
    content,
    '    let pendingSegmentStart: number | null = null;',
    '''    let pendingSegmentStart: number | null = null;
    let muxCutDrafts: ActiveDraft[] = [];
    let draftReviewOpen = false;''',
    "live draft state",
)

# 3. Make the taskbar control use the live draft workflow.
replace_once(
    content,
    '''        startButton.addEventListener("click", () => {
          startOrEndTimingNewSegment();
        });''',
    '''        startButton.addEventListener("click", () => {
          startOrEndTimingNewSegment();
        });''',
    "live start/end control",
)

# 4. Load persisted drafts into the live content-script state.
replace_once(
    content,
    '''      currentExternalId = externalId;

      try {
        await loadLocalDrafts(externalId);
        await loadMuxCutSegments(externalId);''',
    '''      currentExternalId = externalId;

      try {
        await loadLocalDrafts(externalId);
        await loadMuxCutSegments(externalId);''',
    "load drafts on video change",
)

# 5. Show unsubmitted drafts on the Rumble progress bar.
replace_once(
    content,
    '''      for (const segment of muxCutSegments) {
        const start = Math.max(0, segment.start);''',
    '''      const previewSegments: RenderableSegment[] = [
        ...muxCutSegments,
        ...muxCutDrafts
          .filter((draft) => draft.end !== null)
          .map((draft) => ({
            start: draft.start,
            end: draft.end as number,
            category: draft.category
          }))
      ];

      for (const segment of previewSegments) {
        const start = Math.max(0, segment.start);''',
    "live preview-bar drafts",
)

# 6. Replace the custom centered menu with the SponsorBlock-style notice port.
replace_between_once(
    content,
    '    const closeDraftReview = () => {',
    '    const scheduleVideoChangeCheck = () => {',
    '''    const getPlayerOverlay = (): HTMLElement | null => {
      const taskbar = getTaskbar();

      return taskbar?.parentElement ?? null;
    };

    const ensureNoticeStyles = () => {
      if (document.getElementById("muxcut-notice-styles")) return;

      const style = document.createElement("style");
      style.id = "muxcut-notice-styles";
      style.textContent = `
        :root {
          --muxcut-notice-right: 10px;
          --muxcut-notice-padding: 5px;
          --muxcut-notice-margin: 5px;
          --muxcut-notice-border-horizontal: 5px;
          --muxcut-notice-border-vertical: 10px;
        }

        #muxcut-submission-notice-container {
          position: absolute;
          inset: 0;
          pointer-events: none;
          z-index: 5000;
        }

        .muxcut-skip-notice-parent {
          position: absolute;
          bottom: 100px;
          right: var(--muxcut-notice-right);
          min-width: 390px;
          max-width: 50%;
          pointer-events: auto;
          user-select: text;
        }

        .muxcut-skip-notice-parent,
        .muxcut-skip-notice {
          border-spacing: var(--muxcut-notice-border-horizontal) var(--muxcut-notice-border-vertical);
          padding-left: var(--muxcut-notice-padding);
          padding-right: var(--muxcut-notice-padding);
          border-collapse: unset;
        }

        .muxcut-skip-notice {
          width: 100%;
          transition: all 0.1s ease-out;
        }

        .muxcut-skip-notice-table-container {
          color: white;
          background-color: rgba(28, 28, 28, 0.9);
          border-radius: 5px;
          min-width: 100%;
        }

        .muxcut-skip-notice td,
        .muxcut-skip-notice table,
        .muxcut-skip-notice th {
          border: none;
        }

        .muxcut-notice-left-icon {
          display: flex;
          align-items: center;
        }

        .muxcut-skip-message {
          font-size: 14px;
          font-weight: bold;
          color: rgb(235, 235, 235);
          margin-top: auto;
          display: inline-block;
          margin-right: 10px;
          margin-bottom: auto;
        }

        .muxcut-skip-notice-button {
          background: none;
          color: rgb(235, 235, 235);
          border: none;
          display: inline-block;
          font-size: 13.3333px;
          cursor: pointer;
          margin-right: 10px;
          padding: 2px 5px;
        }

        .muxcut-skip-notice-button:hover {
          background-color: rgba(235, 235, 235, 0.2);
          border-radius: 4px;
          transition: background-color 0.4s;
        }

        .muxcut-skip-notice-small-button {
          height: 1.3em;
          padding: 0;
        }

        .muxcut-skip-notice-right-section {
          right: 0;
          position: absolute;
          float: right;
          margin-right: 10px;
          display: flex;
          align-items: center;
        }

        .muxcut-skip-notice-right-button {
          margin-right: 0;
        }

        .muxcut-skip-notice-close-button {
          height: 10px;
          width: 10px;
          box-sizing: unset;
          padding: 2px 5px;
          margin-left: 2px;
          float: right;
        }

        .muxcut-time-messages-row {
          max-height: 300px;
          display: flex;
          overflow: auto;
        }

        .muxcut-time-display {
          font-size: 15px;
          color: white;
          cursor: pointer;
        }

        .muxcut-time-edit {
          font-size: 14px;
          color: white;
        }

        .muxcut-time-edit-input {
          width: 90px;
          border: 3px solid rgba(130, 0, 0, 0.9);
          color: white;
          background-color: rgba(28, 28, 28, 0.9);
        }

        .muxcut-now-button {
          font-size: 11px;
          cursor: pointer;
          text-decoration: underline;
          color: white;
        }

        .muxcut-time-edit-selector {
          margin-top: 5px;
          margin-bottom: 5px;
          background-color: rgba(28, 28, 28, 0.9);
          border-color: rgba(130, 0, 0, 0.9);
          color: white;
          border-width: 3px;
          padding: 3px;
        }

        .muxcut-time-edit-selector > option {
          background-color: rgba(28, 28, 28, 0.9);
          color: white;
        }

        .muxcut-time-edit-button {
          text-decoration: underline;
          margin-left: 13px;
          margin-right: 13px;
          font-size: 13px;
          cursor: pointer;
          color: white;
        }
      `;

      document.head.appendChild(style);
    };

    const getIncompleteDraft = (): ActiveDraft | null => {
      for (let index = muxCutDrafts.length - 1; index >= 0; index -= 1) {
        if (muxCutDrafts[index].end === null) {
          return muxCutDrafts[index];
        }
      }

      return null;
    };

    const isDraftCreationInProgress = (): boolean =>
      getIncompleteDraft() !== null;

    const updateEditButtonsOnPlayer = () => {
      const button = document.getElementById(START_SEGMENT_BUTTON_ID);

      if (!button) return;

      const creating = isDraftCreationInProgress();

      button.title = creating ? "End segment" : "Start segment";
      button.setAttribute(
        "aria-label",
        creating ? "End segment" : "Start segment"
      );

      const icon = button.querySelector("svg path");

      icon?.setAttribute(
        "d",
        creating ? "M7 7h10v10H7z" : "M12 5v14M5 12h14"
      );
    };

    const loadLocalDrafts = async (externalId: string) => {
      if (!externalId) {
        muxCutDrafts = [];
        renderDraftReview();
        updateEditButtonsOnPlayer();
        return;
      }

      const response = await browser.runtime.sendMessage({
        type: "MUXCUT_GET_LOCAL_DRAFTS",
        externalId
      });

      if (!response?.ok) {
        muxCutDrafts = [];
        renderDraftReview();
        updateEditButtonsOnPlayer();
        return;
      }

      muxCutDrafts = (response.drafts ?? []).map(
        (draft: {
          id: string;
          startSeconds: number;
          endSeconds: number;
          category: string;
        }) => ({
          id: draft.id,
          start: draft.startSeconds,
          end: draft.endSeconds,
          category: draft.category,
          persisted: true
        })
      );

      renderDraftReview();
      updateEditButtonsOnPlayer();
    };

    const startOrEndTimingNewSegment = () => {
      const video = getVideo();

      if (!video || !Number.isFinite(video.currentTime)) return;

      const currentTime =
        Math.round((video.currentTime + Number.EPSILON) * 1000) / 1000;
      const identity = buildIdentity();

      if (!identity.externalId) {
        console.warn(
          "[MuxCut Rumble Segments] Cannot save a draft without a canonical external ID."
        );
        return;
      }

      const incompleteDraft = getIncompleteDraft();

      if (!incompleteDraft) {
        muxCutDrafts.push({
          id: `pending-${Date.now()}`,
          start: currentTime,
          end: null,
          category: "sponsor",
          persisted: false
        });

        pendingSegmentStart = currentTime;
      } else {
        const start = incompleteDraft.start;
        const end = currentTime;

        incompleteDraft.start = Math.min(start, end);
        incompleteDraft.end = Math.max(start, end);
        pendingSegmentStart = null;

        const temporaryId = incompleteDraft.id;

        void browser.runtime
          .sendMessage({
            type: "MUXCUT_SAVE_DRAFT_SEGMENT",
            externalId: identity.externalId,
            rumbleSlug: identity.urlSlug,
            rumbleUrl: identity.url,
            startSeconds: incompleteDraft.start,
            endSeconds: incompleteDraft.end,
            category: incompleteDraft.category,
            action: "skip",
            label: "",
            notes: ""
          })
          .then((response) => {
            if (!response?.ok) {
              console.warn(
                "[MuxCut Rumble Segments] Could not save local draft:",
                response?.error ?? "Unknown error"
              );
              return;
            }

            const savedDraft = muxCutDrafts.find(
              (draft) => draft.id === temporaryId
            );

            if (savedDraft) {
              savedDraft.id = response.segment.id;
              savedDraft.persisted = true;
            }

            renderDraftReview();
          });
      }

      updateEditButtonsOnPlayer();
      renderDraftReview();
    };

    const persistDraft = (draft: ActiveDraft) => {
      if (!draft.persisted) return;

      void browser.runtime.sendMessage({
        type: "MUXCUT_UPDATE_LOCAL_DRAFT",
        id: draft.id,
        category: draft.category,
        startSeconds: draft.start,
        endSeconds: draft.end
      });
    };

    const deleteDraft = (draft: ActiveDraft) => {
      muxCutDrafts = muxCutDrafts.filter(
        (candidate) => candidate.id !== draft.id
      );

      if (draft.persisted) {
        void browser.runtime.sendMessage({
          type: "MUXCUT_DELETE_LOCAL_DRAFT",
          id: draft.id
        });
      }

      if (muxCutDrafts.length === 0) {
        closeDraftReview();
      } else {
        renderDraftReview();
      }

      updateEditButtonsOnPlayer();
    };

    const formatReviewTime = (seconds: number): string => {
      const total = Math.max(0, Math.floor(seconds));
      const minutes = Math.floor(total / 60);
      const remaining = total % 60;

      return `${minutes}:${remaining.toString().padStart(2, "0")}`;
    };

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

    const exportDraftTimes = () => {
      const sorted = [...muxCutDrafts]
        .filter((draft) => draft.end !== null)
        .sort((a, b) => a.start - b.start);

      const text = sorted
        .map(
          (draft) =>
            `${formatReviewTime(draft.start)} - ${formatReviewTime(
              draft.end as number
            )} ${draft.category}`
        )
        .join("\\n");

      void navigator.clipboard.writeText(text);
    };

    const sortDrafts = () => {
      muxCutDrafts.sort((a, b) => a.start - b.start);
      renderDraftReview();
    };

    const submitDrafts = () => {
      const incomplete = getIncompleteDraft();

      if (incomplete) {
        alert("Complete the current draft before submitting.");
        return;
      }

      const missingCategory = muxCutDrafts.some(
        (draft) => !draft.category || draft.category === "chooseACategory"
      );

      if (missingCategory) {
        alert("Select a category for every draft before submitting.");
        return;
      }

      alert(
        "MuxCut submission is not enabled in this local draft build. Drafts remain saved locally."
      );
    };

    const renderDraftReview = () => {
      const menu = document.getElementById(REVIEW_OVERLAY_ID);

      if (!menu) return;

      const body = menu.querySelector<HTMLElement>(
        "[data-muxcut-review-body]"
      );

      if (!body) return;

      body.textContent = "";

      const sorted = [...muxCutDrafts].sort((a, b) => a.start - b.start);

      if (sorted.length === 0) {
        const empty = document.createElement("div");
        empty.textContent = "No local drafts for this video.";
        empty.style.color = "#fff";
        empty.style.fontSize = "12px";
        body.appendChild(empty);
        return;
      }

      for (const draft of sorted) {
        const row = document.createElement("div");
        row.className = "muxcut-time-edit-container";

        const timeDisplay = document.createElement("div");
        timeDisplay.className = "muxcut-time-display";

        timeDisplay.textContent =
          draft.end === null
            ? `${formatReviewTime(draft.start)} to select end`
            : `${formatReviewTime(draft.start)} to ${formatReviewTime(draft.end)}`;

        const editRow = document.createElement("div");
        editRow.className = "muxcut-time-display";
        editRow.style.display = draft.end === null ? "block" : "none";

        const startButton = document.createElement("span");
        startButton.className = "muxcut-now-button";
        startButton.textContent = "[Start]";

        const nowStartButton = document.createElement("span");
        nowStartButton.className = "muxcut-now-button";
        nowStartButton.textContent = "[Now]";

        const startInput = document.createElement("input");
        startInput.className = "muxcut-time-edit muxcut-time-edit-input";
        startInput.type = "text";
        startInput.value = formatReviewTime(draft.start);

        const toLabel = document.createElement("span");
        toLabel.textContent = " to ";

        const nowEndButton = document.createElement("span");
        nowEndButton.className = "muxcut-now-button";
        nowEndButton.textContent = "[Now]";

        const endInput = document.createElement("input");
        endInput.className = "muxcut-time-edit muxcut-time-edit-input";
        endInput.type = "text";
        endInput.value = draft.end === null ? "" : formatReviewTime(draft.end);

        const endButton = document.createElement("span");
        endButton.className = "muxcut-now-button";
        endButton.textContent = "[End]";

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

        startButton.addEventListener("click", () => {
          startInput.value = "0:00";
        });

        endButton.addEventListener("click", () => {
          const video = getVideo();

          if (video && Number.isFinite(video.duration)) {
            endInput.value = formatReviewTime(video.duration);
          }
        });

        editRow.append(
          startButton,
          nowStartButton,
          startInput,
          toLabel,
          nowEndButton,
          endInput,
          endButton
        );

        const categoryRow = document.createElement("div");

        const categorySelect = document.createElement("select");
        categorySelect.className = "muxcut-time-edit-selector";
        categorySelect.setAttribute("aria-label", "Draft category");

        for (const category of REVIEW_CATEGORIES) {
          const option = document.createElement("option");
          option.value = category;
          option.textContent = category.replace(/_/g, " ");
          option.selected = category === draft.category;
          categorySelect.appendChild(option);
        }

        categoryRow.appendChild(categorySelect);

        const actions = document.createElement("div");
        actions.style.marginTop = "3px";

        const makeButton = (text: string, disabled = false) => {
          const button = document.createElement("span");
          button.className = "muxcut-time-edit-button";
          button.textContent = text;
          button.style.pointerEvents = disabled ? "none" : "auto";
          button.style.opacity = disabled ? "0.5" : "1";

          return button;
        };

        const deleteButton = makeButton("Delete");
        const previewButton = makeButton(
          "Preview",
          draft.end === null
        );
        const inspectButton = makeButton("Inspect");
        const previewEndButton = makeButton(
          "End",
          draft.end === null
        );
        const editButton = makeButton(
          draft.end === null ? "Save" : "Edit"
        );

        let editing = draft.end === null;
        let lastEditTime = 0;
        let editTimeout: number | undefined;

        const saveEditTimes = () => {
          const now = Date.now();
          const elapsed = now - lastEditTime;

          if (elapsed < 200) {
            if (!editTimeout) {
              editTimeout = window.setTimeout(() => {
                saveEditTimes();
              }, 200 - elapsed);
            }

            return;
          }

          lastEditTime = now;
          editTimeout = undefined;

          const start = parseReviewTime(startInput.value);
          const end = parseReviewTime(endInput.value);

          if (start !== null) {
            draft.start = start;
          }

          if (end !== null) {
            draft.end = end;
          }

          persistDraft(draft);
          renderDraftReview();
        };

        previewButton.addEventListener("click", () => {
          if (draft.end === null) return;

          previewSegment({
            start: draft.start,
            end: draft.end,
            mode: "start"
          });
        });

        previewEndButton.addEventListener("click", () => {
          if (draft.end === null) return;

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

        editButton.addEventListener("click", () => {
          if (draft.end === null) {
            const start = parseReviewTime(startInput.value);
            const end = parseReviewTime(endInput.value);

            if (start === null || end === null || end <= start) {
              alert("Enter a valid start and end time.");
              return;
            }

            draft.start = start;
            draft.end = end;
            persistDraft(draft);
            renderDraftReview();
            return;
          }

          editing = !editing;
          editRow.style.display = editing ? "block" : "none";
          editButton.textContent = editing ? "Save" : "Edit";
        });

        deleteButton.addEventListener("click", () => {
          if (
            !window.confirm(
              "Delete this local MuxCut draft? This cannot be undone."
            )
          ) {
            return;
          }

          deleteDraft(draft);
        });

        categorySelect.addEventListener("change", () => {
          draft.category = categorySelect.value;
          persistDraft(draft);
          renderDraftReview();
        });

        actions.append(
          deleteButton,
          previewButton,
          inspectButton,
          previewEndButton,
          editButton
        );

        row.append(timeDisplay, editRow, categoryRow, actions);
        body.appendChild(row);
      }
    };

    const closeDraftReview = () => {
      document.getElementById(REVIEW_OVERLAY_ID)?.remove();
      draftReviewOpen = false;
    };

    const createDraftReview = () => {
      const overlay = getPlayerOverlay();

      if (!overlay) return;

      closeDraftReview();
      ensureNoticeStyles();

      const container = document.createElement("div");
      container.id = "muxcut-submission-notice-container";

      const parent = document.createElement("div");
      parent.id = REVIEW_OVERLAY_ID;
      parent.className = "muxcut-skip-notice-parent";
      parent.setAttribute("role", "dialog");
      parent.setAttribute("aria-label", "MuxCut draft review");

      const tableContainer = document.createElement("div");
      tableContainer.className = "muxcut-skip-notice-table-container";

      const table = document.createElement("table");
      table.className = "muxcut-skip-notice";

      const tbody = document.createElement("tbody");

      const firstRow = document.createElement("tr");
      firstRow.className = "muxcut-skip-notice-first-row";

      const leftCell = document.createElement("td");
      leftCell.className = "muxcut-notice-left-icon";

      const title = document.createElement("span");
      title.className = "muxcut-skip-message";
      title.textContent = "MuxCut drafts";

      const sortButton = document.createElement("span");
      sortButton.className =
        "muxcut-skip-notice-button muxcut-skip-notice-small-button";
      sortButton.textContent = "Sort";
      sortButton.title = "Sort drafts by start time";
      sortButton.addEventListener("click", sortDrafts);

      const exportButton = document.createElement("span");
      exportButton.className =
        "muxcut-skip-notice-button muxcut-skip-notice-small-button";
      exportButton.textContent = "Export";
      exportButton.title = "Copy drafts to clipboard";
      exportButton.addEventListener("click", exportDraftTimes);

      leftCell.append(title, sortButton, exportButton);

      const rightCell = document.createElement("td");
      rightCell.className = "muxcut-skip-notice-right-section";

      const closeButton = document.createElement("span");
      closeButton.className =
        "muxcut-skip-notice-button muxcut-skip-notice-close-button muxcut-skip-notice-right-button";
      closeButton.textContent = "×";
      closeButton.addEventListener("click", closeDraftReview);

      rightCell.appendChild(closeButton);
      firstRow.append(leftCell, rightCell);

      const middleRow = document.createElement("tr");
      middleRow.className = "muxcut-time-messages-row";

      const video = getVideo();
      middleRow.style.maxHeight = video
        ? `${Math.max(200, video.offsetHeight - 200)}px`
        : "300px";

      const middleCell = document.createElement("td");
      middleCell.style.width = "100%";
      middleCell.setAttribute("data-muxcut-review-body", "true");

      middleRow.appendChild(middleCell);

      const bottomRow = document.createElement("tr");

      const bottomCell = document.createElement("td");
      bottomCell.className = "muxcut-skip-notice-right-section";
      bottomCell.style.position = "relative";

      const helpButton = document.createElement("button");
      helpButton.className =
        "muxcut-skip-notice-button muxcut-skip-notice-right-button";
      helpButton.textContent = "Help";
      helpButton.addEventListener("click", () => {
        alert(
          "MuxCut drafts are local. Choose a category, check the timing with Preview or Inspect, then submit only when the draft is correct."
        );
      });

      const submitButton = document.createElement("button");
      submitButton.className =
        "muxcut-skip-notice-button muxcut-skip-notice-right-button";
      submitButton.textContent = "Submit";
      submitButton.addEventListener("click", submitDrafts);

      bottomCell.append(helpButton, submitButton);
      bottomRow.appendChild(bottomCell);

      tbody.append(firstRow, middleRow, bottomRow);
      table.appendChild(tbody);
      tableContainer.appendChild(table);
      parent.appendChild(tableContainer);
      container.appendChild(parent);

      overlay.prepend(container);

      draftReviewOpen = true;
      renderDraftReview();
    };

    const toggleDraftReview = () => {
      if (draftReviewOpen) {
        closeDraftReview();
        return;
      }

      createDraftReview();
    };

''',
    "SponsorBlock-style notice port",
)

print("SponsorBlock-style notice port complete.")
