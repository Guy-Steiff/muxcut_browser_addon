from pathlib import Path

path = Path("entrypoints/content.ts")
text = path.read_text(encoding="utf-8")

# Track the currently open SponsorBlock submission menu.
state_marker = "    let draftReviewOpen = false;"
state_addition = '''    let draftReviewOpen = false;
    let submissionNotice: ReturnType<typeof openMuxCutSubmissionMenu> | null = null;'''

if "let submissionNotice: ReturnType<typeof openMuxCutSubmissionMenu> | null = null;" not in text:
    if state_marker not in text:
        raise SystemExit("Could not find the draft-review state declarations.")
    text = text.replace(state_marker, state_addition, 1)

# Replace the empty close function and toggle function with singleton handling.
start_marker = "    const closeDraftReview = () => {"
end_marker = "    const scheduleVideoChangeCheck = () => {"

start = text.find(start_marker)
end = text.find(end_marker)

if start == -1 or end == -1 or end <= start:
    raise SystemExit("Could not find the submission-menu function block.")

replacement = '''    const closeDraftReview = () => {
      submissionNotice?.close(false);
      submissionNotice = null;
    };

    const renderDraftReview = () => {
      // Intentionally empty while the submission menu is being rebuilt.
    };

    const createDraftReview = () => {
      // Intentionally empty while the submission menu is being rebuilt.
    };

    const toggleDraftReview = () => {
      if (submissionNotice) {
        closeDraftReview();
        return;
      }

      const identity = buildIdentity();

      const contentContainer = () => ({
        sponsorTimes: [],
        sponsorTimesSubmitting: muxCutDrafts,
        sponsorVideoID: identity.externalId,
        videoInfo: null,
        onMobileYouTube: false,
        sponsorSubmissionNotice: submissionNotice,
        resetSponsorSubmissionNotice: () => {
          submissionNotice = null;
        },
        updateEditButtonsOnPlayer,
        previewTime: (time: number) => {
          const video = getVideo();

          if (video) {
            video.currentTime = Math.max(0, time);
          }
        }
      }) as never;

      const referenceNode = getTaskbar()?.parentElement ?? document.body;

      submissionNotice = openMuxCutSubmissionMenu(
        contentContainer,
        async () => {
          alert(
            "MuxCut submission is not enabled in this local port. Drafts remain local."
          );

          return false;
        },
        referenceNode
      );
    };

'''

text = text[:start] + replacement + text[end:]
path.write_text(text, encoding="utf-8")

print("Made the SponsorBlock submission menu a single-instance toggle.")
