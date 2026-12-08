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


def insert_before_once(
    path: Path,
    anchor: str,
    insertion: str,
    label: str,
) -> None:
    text = path.read_text(encoding="utf-8")
    count = text.count(anchor)

    if count != 1:
        raise SystemExit(
            f"Expected exactly one anchor for {label!r} in {path}, found {count}."
        )

    path.write_text(text.replace(anchor, insertion + anchor, 1), encoding="utf-8")
    print(f"Applied: {label}")


background = Path("entrypoints/background.ts")
content = Path("entrypoints/content.ts")

for path in (background, content):
    if not path.exists():
        raise SystemExit(f"Missing required file: {path}")

    backup = path.with_suffix(path.suffix + ".phase1.bak")

    if not backup.exists():
        shutil.copy2(path, backup)

# background.ts: import local-draft helpers.
replace_once(
    background,
    'import { saveSegment } from "./lib/segments";',
    '''import {
  deleteSegment,
  listLocalDrafts,
  saveSegment
} from "./lib/segments";''',
    "background imports",
)

# background.ts: add local-draft read and delete message handlers.
insert_before_once(
    background,
    '    if (message?.type === "MUXCUT_GET_CACHED_SEGMENTS") {',
    '''    if (message?.type === "MUXCUT_GET_LOCAL_DRAFTS") {
      void (async () => {
        try {
          const externalId = message.externalId ?? "";

          if (!externalId) {
            sendResponse({ ok: true, drafts: [] });
            return;
          }

          const drafts = await listLocalDrafts(externalId);

          sendResponse({ ok: true, drafts });
        } catch (error) {
          sendResponse({
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : "Could not load local drafts."
          });
        }
      })();

      return true;
    }

    if (message?.type === "MUXCUT_DELETE_LOCAL_DRAFT") {
      void (async () => {
        try {
          const id = message.id ?? "";

          if (!id) {
            sendResponse({ ok: false, error: "Missing draft ID." });
            return;
          }

          await deleteSegment(id);

          sendResponse({ ok: true });
        } catch (error) {
          sendResponse({
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : "Could not delete the local draft."
          });
        }
      })();

      return true;
    }

''',
    "background local-draft handlers",
)

# content.ts: add the review-overlay ID.
replace_once(
    content,
    'const DEFAULT_PREVIEW_LEAD_SECONDS = 2;',
    '''const DEFAULT_PREVIEW_LEAD_SECONDS = 2;
const REVIEW_OVERLAY_ID = "muxcut-rumble-draft-review";''',
    "content review overlay ID",
)

# content.ts: add the review-draft shape.
replace_once(
    content,
    '''interface RenderableSegment {
  start: number;
  end: number | "end";
  category: string;
}''',
    '''interface RenderableSegment {
  start: number;
  end: number | "end";
  category: string;
}

interface ReviewDraft {
  id: string;
  start: number;
  end: number | "end";
  category: string;
}''',
    "content ReviewDraft interface",
)

# content.ts: add draft-review keydown state.
replace_once(
    content,
    '    let videoChangeTimer: number | undefined;',
    '''    let videoChangeTimer: number | undefined;
    let draftReviewKeydownHandler:
      | ((event: KeyboardEvent) => void)
      | null = null;''',
    "content review keydown state",
)

# content.ts: add time formatting helper.
insert_before_once(
    content,
    '    const isSponsorCategory = (category: string): boolean =>',
    '''    const formatReviewTime = (seconds: number): string => {
      const total = Math.max(0, Math.floor(seconds));
      const minutes = Math.floor(total / 60);
      const remaining = total % 60;

      return `${minutes}:${remaining.toString().padStart(2, "0")}`;
    };

''',
    "content time formatter",
)

# content.ts: replace the popup-open button with Review drafts.
replace_once(
    content,
    '''        const submissionButton = createControlButton(
          OPEN_SUBMISSION_BUTTON_ID,
          "Open MuxCut submission",
          "M12 16V5m0 0-4 4m4-4 4 4M5 19h14"
        );''',
    '''        const reviewButton = createControlButton(
          OPEN_SUBMISSION_BUTTON_ID,
          "Review MuxCut drafts",
          "M4 6h16M4 12h16M4 18h10"
        );''',
    "content review button creation",
)

# content.ts: open/close the in-page review overlay.
replace_once(
    content,
    '''        submissionButton.addEventListener("click", () => {
          void browser.runtime.sendMessage({
            type: "MUXCUT_OPEN_POPUP"
          });
        });''',
    '''        reviewButton.addEventListener("click", () => {
          void toggleDraftReview();
        });''',
    "content review button listener",
)

# content.ts: append the renamed review button.
replace_once(
    content,
    '        container.append(startButton, submissionButton);',
    '        container.append(startButton, reviewButton);',
    "content review button append",
)

# content.ts: add the local-only review overlay implementation.
insert_before_once(
    content,
    '    const scheduleVideoChangeCheck = () => {',
    '''    const closeDraftReview = () => {
      document.getElementById(REVIEW_OVERLAY_ID)?.remove();

      if (draftReviewKeydownHandler) {
        document.removeEventListener(
          "keydown",
          draftReviewKeydownHandler
        );
        draftReviewKeydownHandler = null;
      }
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

      body.textContent = "";

      if (drafts.length === 0) {
        body.textContent = "No local drafts for this video.";
        return;
      }

      for (const draft of drafts) {
        const row = document.createElement("div");

        Object.assign(row.style, {
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          padding: "8px",
          border: "1px solid rgba(255, 255, 255, 0.15)",
          borderRadius: "6px",
          background: "rgba(255, 255, 255, 0.05)"
        });

        const label = document.createElement("span");

        label.textContent =
          draft.end === "end"
            ? `${draft.category}: ${formatReviewTime(draft.start)}–end`
            : `${draft.category}: ${formatReviewTime(draft.start)}–${formatReviewTime(draft.end)}`;

        Object.assign(label.style, {
          color: "#fff",
          fontSize: "12px"
        });

        const actions = document.createElement("div");

        Object.assign(actions.style, {
          display: "flex",
          gap: "6px"
        });

        const previewButton = document.createElement("button");
        previewButton.type = "button";
        previewButton.textContent = "Preview";
        previewButton.disabled = draft.end === "end";

        Object.assign(previewButton.style, {
          padding: "4px 8px",
          fontSize: "11px",
          border: "1px solid rgba(255, 255, 255, 0.25)",
          borderRadius: "4px",
          background: "transparent",
          color: "#f26d00",
          cursor: previewButton.disabled ? "not-allowed" : "pointer"
        });

        previewButton.addEventListener("click", () => {
          if (draft.end === "end") return;

          previewSegment({
            start: draft.start,
            end: draft.end,
            mode: "start"
          });
        });

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.textContent = "Delete";

        Object.assign(deleteButton.style, {
          padding: "4px 8px",
          fontSize: "11px",
          border: "1px solid rgba(255, 80, 80, 0.45)",
          borderRadius: "4px",
          background: "transparent",
          color: "#ff6b6b",
          cursor: "pointer"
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

        actions.append(previewButton, deleteButton);
        row.append(label, actions);
        body.appendChild(row);
      }
    };

    const createDraftReview = () => {
      closeDraftReview();

      const overlay = document.createElement("div");
      overlay.id = REVIEW_OVERLAY_ID;
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-label", "MuxCut draft review");

      Object.assign(overlay.style, {
        position: "fixed",
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        width: "min(520px, calc(100vw - 32px))",
        maxHeight: "70vh",
        overflowY: "auto",
        zIndex: "2147483647",
        padding: "16px",
        borderRadius: "10px",
        background: "rgba(18, 22, 28, 0.98)",
        border: "1px solid rgba(255, 255, 255, 0.18)",
        boxShadow: "0 12px 32px rgba(0, 0, 0, 0.55)",
        fontFamily: "system-ui, sans-serif"
      });

      const header = document.createElement("div");

      Object.assign(header.style, {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
        marginBottom: "12px"
      });

      const title = document.createElement("h2");
      title.textContent = "MuxCut drafts";

      Object.assign(title.style, {
        margin: "0",
        color: "#fff",
        fontSize: "16px",
        fontWeight: "600"
      });

      const closeButton = document.createElement("button");
      closeButton.type = "button";
      closeButton.textContent = "Close";

      Object.assign(closeButton.style, {
        padding: "6px 10px",
        fontSize: "12px",
        border: "1px solid rgba(255, 255, 255, 0.25)",
        borderRadius: "5px",
        background: "transparent",
        color: "#fff",
        cursor: "pointer"
      });

      closeButton.addEventListener("click", closeDraftReview);

      const body = document.createElement("div");
      body.setAttribute("data-muxcut-review-body", "true");

      Object.assign(body.style, {
        display: "flex",
        flexDirection: "column",
        gap: "8px"
      });

      header.append(title, closeButton);
      overlay.append(header, body);
      document.body.appendChild(overlay);

      draftReviewKeydownHandler = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          closeDraftReview();
        }
      };

      document.addEventListener("keydown", draftReviewKeydownHandler);

      void refreshDraftReview();
    };

    const toggleDraftReview = async () => {
      if (document.getElementById(REVIEW_OVERLAY_ID)) {
        closeDraftReview();
        return;
      }

      createDraftReview();
    };

''',
    "content review overlay functions",
)

print("Phase-1 review-menu patch complete.")
