from pathlib import Path
import shutil

path = Path("entrypoints/content.ts")

if not path.exists():
    raise SystemExit("Missing entrypoints/content.ts")

backup = path.with_suffix(".ts.menu-stripped.bak")

if not backup.exists():
    shutil.copy2(path, backup)

text = path.read_text(encoding="utf-8")

start_marker = "    const closeDraftReview = () => {"
end_marker = "    const scheduleVideoChangeCheck = () => {"

start = text.find(start_marker)
end = text.find(end_marker, start + len(start_marker))

if start == -1 or end == -1:
    raise SystemExit("Could not locate the submission-menu block.")

replacement = '''    const startOrEndTimingNewSegment = () => {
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

      if (pendingSegmentStart === null) {
        pendingSegmentStart = currentTime;
        updateEditButtonsOnPlayer();
        return;
      }

      const start = pendingSegmentStart;
      const end = currentTime;
      pendingSegmentStart = null;

      void browser.runtime.sendMessage({
        type: "MUXCUT_SAVE_DRAFT_SEGMENT",
        externalId: identity.externalId,
        rumbleSlug: identity.urlSlug,
        rumbleUrl: identity.url,
        startSeconds: Math.min(start, end),
        endSeconds: Math.max(start, end),
        category: "sponsor",
        action: "skip",
        label: "",
        notes: ""
      });

      updateEditButtonsOnPlayer();
    };

    const updateEditButtonsOnPlayer = () => {
      const button = document.getElementById(START_SEGMENT_BUTTON_ID);

      if (!button) return;

      const creating = pendingSegmentStart !== null;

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

    const loadLocalDrafts = async () => {
      // Intentionally empty while the submission menu is being rebuilt.
    };

    const closeDraftReview = () => {
      // Intentionally empty while the submission menu is being rebuilt.
    };

    const renderDraftReview = () => {
      // Intentionally empty while the submission menu is being rebuilt.
    };

    const createDraftReview = () => {
      // Intentionally empty while the submission menu is being rebuilt.
    };

    const toggleDraftReview = () => {
      // Intentionally does nothing while the submission menu is being rebuilt.
    };

'''

text = text[:start] + replacement + text[end:]
path.write_text(text, encoding="utf-8")

print("Removed the custom submission-menu implementation.")
print("Kept the taskbar button as a no-op.")
