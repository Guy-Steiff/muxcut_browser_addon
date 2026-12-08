from pathlib import Path

path = Path("entrypoints/content.ts")
text = path.read_text(encoding="utf-8")

# Add a menu refresh helper immediately after the draft adapter.
marker = '''    const syncSubmissionDrafts = (): SponsorTime[] => {'''

if "const refreshSubmissionMenu = () => {" not in text:
    if marker not in text:
        raise SystemExit("Could not find syncSubmissionDrafts().")

    # Find the end of syncSubmissionDrafts and insert after it.
    start = text.index(marker)
    end_marker = "    };\n"
    end = text.index(end_marker, start) + len(end_marker)

    addition = '''
    const refreshSubmissionMenu = () => {
      syncSubmissionDrafts();
      submissionNotice?.update();
    };
'''
    text = text[:end] + addition + text[end:]

# Add a draft locally as soon as Start + End segment completes.
old_segment = '''      const start = pendingSegmentStart;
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

      updateEditButtonsOnPlayer();'''

new_segment = '''      const start = pendingSegmentStart;
      const end = currentTime;
      pendingSegmentStart = null;

      const draftId = typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `muxcut-${Date.now()}-${Math.random().toString(16).slice(2)}`;

      muxCutDrafts.push({
        id: draftId,
        start: Math.min(start, end),
        end: Math.max(start, end),
        category: "sponsor",
        persisted: false
      });

      refreshSubmissionMenu();

      void browser.runtime.sendMessage({
        type: "MUXCUT_SAVE_DRAFT_SEGMENT",
        draftId,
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

      updateEditButtonsOnPlayer();'''

if old_segment not in text:
    raise SystemExit("Could not find the segment-completion block.")

text = text.replace(old_segment, new_segment, 1)

# Make the menu toggle explicit and immediate.
old_close = '''    const closeDraftReview = () => {
      submissionNotice?.close(false);
      submissionNotice = null;
    };'''

new_close = '''    const closeDraftReview = () => {
      submissionNotice?.close(false);
      submissionNotice = null;
      draftReviewOpen = false;
    };'''

if old_close not in text:
    raise SystemExit("Could not find closeDraftReview().")

text = text.replace(old_close, new_close, 1)

old_toggle = '''    const toggleDraftReview = () => {
      if (submissionNotice) {
        closeDraftReview();
        return;
      }

      const identity = buildIdentity();'''

new_toggle = '''    const toggleDraftReview = () => {
      if (draftReviewOpen || submissionNotice) {
        closeDraftReview();
        return;
      }

      draftReviewOpen = true;
      const identity = buildIdentity();'''

if old_toggle not in text:
    raise SystemExit("Could not find toggleDraftReview().")

text = text.replace(old_toggle, new_toggle, 1)

old_open = '''      submissionNotice = openMuxCutSubmissionMenu(
        contentContainer,
        async () => {
          alert(
            "MuxCut submission is not enabled in this local port. Drafts remain local."
          );

          return false;
        },
        referenceNode
      );
    };'''

new_open = '''      const notice = openMuxCutSubmissionMenu(
        contentContainer,
        async () => {
          alert(
            "MuxCut submission is not enabled in this local port. Drafts remain local."
          );

          return false;
        },
        referenceNode
      );

      submissionNotice = notice ?? null;

      if (!submissionNotice) {
        draftReviewOpen = false;
      }
    };'''

if old_open not in text:
    raise SystemExit("Could not find the openMuxCutSubmissionMenu call.")

text = text.replace(old_open, new_open, 1)

path.write_text(text, encoding="utf-8")

print("Added realtime draft creation and explicit submission-menu toggling.")
