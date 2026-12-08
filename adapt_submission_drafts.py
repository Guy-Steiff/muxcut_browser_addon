from pathlib import Path

path = Path("entrypoints/content.ts")
text = path.read_text(encoding="utf-8")

# 1. Import SponsorBlock types needed by the submission-menu adapter.
import_marker = 'import { openMuxCutSubmissionMenu } from "../sponsorblock-port";'
import_addition = '''import { openMuxCutSubmissionMenu } from "../sponsorblock-port";
import type { SponsorTime } from "../sponsorblock-port/sponsorblock-src/types";
import { ActionType, SponsorHideType } from "../sponsorblock-port/sponsorblock-src/types";'''

if 'import type { SponsorTime } from "../sponsorblock-port/sponsorblock-src/types";' not in text:
    if import_marker not in text:
        raise SystemExit("Could not find the SponsorBlock port import.")
    text = text.replace(import_marker, import_addition, 1)

# 2. Add a stable SponsorTime adapter beside the ActiveDraft state.
state_marker = "    let submissionNotice: ReturnType<typeof openMuxCutSubmissionMenu> | null = null;"
adapter = '''    let submissionNotice: ReturnType<typeof openMuxCutSubmissionMenu> | null = null;
    const submissionDraftCache = new Map<string, SponsorTime>();

    const syncSubmissionDrafts = (): SponsorTime[] => {
      const next: SponsorTime[] = [];

      for (const draft of muxCutDrafts) {
        const uuid = draft.id;
        let sponsorTime = submissionDraftCache.get(uuid);

        if (!sponsorTime) {
          sponsorTime = {
            UUID: uuid,
            segment: [draft.start ?? 0, draft.end ?? 0],
            category: draft.category,
            actionType: ActionType.Skip,
            description: "",
            hidden: SponsorHideType.Visible
          } as SponsorTime;

          submissionDraftCache.set(uuid, sponsorTime);
        }

        next.push(sponsorTime);
      }

      for (const uuid of Array.from(submissionDraftCache.keys())) {
        if (!muxCutDrafts.some((draft) => draft.id === uuid)) {
          submissionDraftCache.delete(uuid);
        }
      }

      return next;
    };'''

if "const syncSubmissionDrafts = (): SponsorTime[] => {" not in text:
    if state_marker not in text:
        raise SystemExit("Could not find the submissionNotice state declaration.")
    text = text.replace(state_marker, adapter, 1)

# 3. Pass adapted SponsorTime objects to the SponsorBlock menu.
old_container = "        sponsorTimesSubmitting: muxCutDrafts,"
new_container = "        sponsorTimesSubmitting: syncSubmissionDrafts(),"

if old_container in text:
    text = text.replace(old_container, new_container, 1)
elif new_container not in text:
    raise SystemExit("Could not find sponsorTimesSubmitting in the content container.")

path.write_text(text, encoding="utf-8")

print("Adapted MuxCut drafts into SponsorBlock-compatible submission rows.")
