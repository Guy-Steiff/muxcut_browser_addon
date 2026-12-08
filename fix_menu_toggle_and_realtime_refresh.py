from pathlib import Path

path = Path("entrypoints/content.ts")
text = path.read_text(encoding="utf-8")

# Refresh after React has committed, so noticeRef.current is available.
old_refresh = '''    const refreshSubmissionMenu = () => {
      syncSubmissionDrafts();
      submissionNotice?.update();
    };'''

new_refresh = '''    const refreshSubmissionMenu = () => {
      syncSubmissionDrafts();

      if (!submissionNotice) return;

      requestAnimationFrame(() => {
        submissionNotice?.update();
      });
    };'''

if old_refresh not in text:
    raise SystemExit("Could not find refreshSubmissionMenu().")

text = text.replace(old_refresh, new_refresh, 1)

# Use the actual mounted menu element as the source of truth for toggling.
old_close = '''    const closeDraftReview = () => {
      submissionNotice?.close(false);
      submissionNotice = null;
      draftReviewOpen = false;
    };'''

new_close = '''    const isSubmissionMenuOpen = () => {
      return document.getElementById("submissionNoticeContainer") !== null;
    };

    const closeDraftReview = () => {
      if (submissionNotice) {
        submissionNotice.close(false);
      }

      document
        .getElementById("submissionNoticeContainer")
        ?.remove();

      submissionNotice = null;
      draftReviewOpen = false;
    };'''

if old_close not in text:
    raise SystemExit("Could not find closeDraftReview().")

text = text.replace(old_close, new_close, 1)

old_toggle_start = '''    const toggleDraftReview = () => {
      if (draftReviewOpen || submissionNotice) {
        closeDraftReview();
        return;
      }

      draftReviewOpen = true;
      const identity = buildIdentity();'''

new_toggle_start = '''    const toggleDraftReview = () => {
      if (isSubmissionMenuOpen()) {
        closeDraftReview();
        return;
      }

      const identity = buildIdentity();'''

if old_toggle_start not in text:
    raise SystemExit("Could not find toggleDraftReview().")

text = text.replace(old_toggle_start, new_toggle_start, 1)

old_toggle_end = '''      const notice = openMuxCutSubmissionMenu(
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

new_toggle_end = '''      const notice = openMuxCutSubmissionMenu(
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
      draftReviewOpen = isSubmissionMenuOpen();
    };'''

if old_toggle_end not in text:
    raise SystemExit("Could not find the end of toggleDraftReview().")

text = text.replace(old_toggle_end, new_toggle_end, 1)

path.write_text(text, encoding="utf-8")

print("Made submission-menu toggling DOM-based and refreshed drafts after React commit.")
