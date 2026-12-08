from pathlib import Path

path = Path("entrypoints/content.ts")
text = path.read_text(encoding="utf-8")

# Add the wholesale SponsorBlock import.
import_marker = 'import {\n  extractPageIdentity,\n  isRumbleUrl,\n  type RumbleVideoIdentity\n} from "./lib/rumble";'

if 'from "./sponsorblock-port";' not in text:
    if import_marker not in text:
        raise SystemExit("Could not find the MuxCut import block.")

    text = text.replace(
        import_marker,
        import_marker + '\nimport { openMuxCutSubmissionMenu } from "./sponsorblock-port";',
        1,
    )

# Replace the no-op toggle with a direct SponsorBlock SubmissionNotice call.
old_toggle = '''    const toggleDraftReview = () => {
      // Intentionally does nothing while the submission menu is being rebuilt.
    };'''

new_toggle = '''    const toggleDraftReview = () => {
      const identity = buildIdentity();

      const contentContainer = () => ({
        sponsorTimes: [],
        sponsorTimesSubmitting: muxCutDrafts,
        sponsorVideoID: identity.externalId,
        videoInfo: null,
        onMobileYouTube: false,
        sponsorSubmissionNotice: null,
        resetSponsorSubmissionNotice: () => {},
        updateEditButtonsOnPlayer,
        previewTime: (time: number) => {
          const video = getVideo();

          if (video) {
            video.currentTime = Math.max(0, time);
          }
        }
      }) as never;

      openMuxCutSubmissionMenu(
        contentContainer,
        async () => {
          alert(
            "MuxCut submission is not enabled in this local port. Drafts remain local."
          );

          return false;
        }
      );
    };'''

if old_toggle not in text:
    raise SystemExit("Could not find the no-op toggleDraftReview function.")

text = text.replace(old_toggle, new_toggle, 1)
path.write_text(text, encoding="utf-8")

print("Plugged the taskbar button into SponsorBlock's SubmissionNotice.")
