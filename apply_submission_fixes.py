from pathlib import Path
import sys

content_path = Path("entrypoints/content.ts")
edit_path = Path("sponsorblock-port/sponsorblock-src/components/SponsorTimeEditComponent.tsx")

# ---------- Edit 1: 1-click menu open in content.ts ----------
text = content_path.read_text(encoding="utf-8")

old_tail = """      activeDraftId = draftId;
      refreshSubmissionMenu();
      updateEditButtonsOnPlayer();
};"""

new_tail = """      activeDraftId = draftId;
      refreshSubmissionMenu();
      updateEditButtonsOnPlayer();

      if (!isSubmissionMenuOpen()) {
        toggleDraftReview();
      }
};"""

if new_tail in text:
    print("Edit 1 already applied (1-click menu open).")
elif old_tail in text:
    text = text.replace(old_tail, new_tail, 1)
    content_path.write_text(text, encoding="utf-8")
    print("Edit 1 applied: start segment now also opens the submission menu.")
else:
    print("Edit 1 SKIPPED: could not find expected block in content.ts.")
    sys.exit(1)

# ---------- Edit 2: remove visibility icon ----------
etext = edit_path.read_text(encoding="utf-8")

icon_start = '                        <img\n                            className="voteButton hideSegmentSubmitButton"'
icon_end = '                        }}/>\n'

start_idx = etext.find(icon_start)
if start_idx == -1:
    print("Edit 2 already applied (visibility icon removed) or not found.")
else:
    end_idx = etext.find(icon_end, start_idx)
    if end_idx == -1:
        print("Edit 2 SKIPPED: could not find end of visibility icon block.")
        sys.exit(1)
    end_idx += len(icon_end)
    etext = etext[:start_idx] + etext[end_idx:]
    edit_path.write_text(etext, encoding="utf-8")
    print("Edit 2 applied: visibility (hide/visible) icon removed.")

# ---------- Edit 3: hardcode actionType labels ----------
etext = edit_path.read_text(encoding="utf-8")

old_options = """    getActionTypeOptions(sponsorTime: SponsorTime): React.ReactElement[] {
        const elements = [];

        for (const actionType of CompileConfig.categorySupport[sponsorTime.category]) {
            elements.push(
                <option value={actionType}
                        key={actionType}>
                    {chrome.i18n.getMessage(actionType)}
                </option>
            );
        }

        return elements;
    }"""

new_options = """    getActionTypeOptions(sponsorTime: SponsorTime): React.ReactElement[] {
        const elements = [];
        const labelMap: Record<string, string> = {
            skip: "Skip",
            mute: "Mute",
            full: "Full Video",
            poi: "Highlight",
            chapter: "Chapter"
        };

        for (const actionType of CompileConfig.categorySupport[sponsorTime.category]) {
            elements.push(
                <option value={actionType}
                        key={actionType}>
                    {labelMap[actionType] ?? actionType}
                </option>
            );
        }

        return elements;
    }"""

if new_options in etext:
    print("Edit 3 already applied (actionType labels hardcoded).")
elif old_options in etext:
    etext = etext.replace(old_options, new_options, 1)
    edit_path.write_text(etext, encoding="utf-8")
    print("Edit 3 applied: actionType dropdown labels hardcoded (Skip/Mute/Full Video).")
else:
    print("Edit 3 SKIPPED: could not find getActionTypeOptions block.")
    sys.exit(1)

print("\nAll applicable edits processed. Run: npm run build")
