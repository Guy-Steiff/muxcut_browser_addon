from pathlib import Path
import re, sys

edit_path = Path("sponsorblock-port/sponsorblock-src/components/SponsorTimeEditComponent.tsx")
content_path = Path("entrypoints/content.ts")

etext = edit_path.read_text(encoding="utf-8")
ctext = content_path.read_text(encoding="utf-8")
changed = False

# ---------- Fix A: remove visibility icon (tolerant match) ----------
icon_pattern = re.compile(
    r'\s*<img\s+className="voteButton hideSegmentSubmitButton".*?/>\n',
    re.DOTALL
)
if icon_pattern.search(etext):
    etext = icon_pattern.sub("\n", etext, count=1)
    changed = True
    print("Fix A applied: visibility icon removed.")
else:
    print("Fix A: visibility icon not found (already removed?).")

# ---------- Fix B: hardcode actionType labels ----------
old_opts = re.compile(
    r'getActionTypeOptions\(sponsorTime: SponsorTime\): React\.ReactElement\[\] \{.*?\n    \}',
    re.DOTALL
)
new_opts = '''getActionTypeOptions(sponsorTime: SponsorTime): React.ReactElement[] {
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
    }'''
if "labelMap" in etext:
    print("Fix B: actionType labels already hardcoded.")
elif old_opts.search(etext):
    etext = old_opts.sub(new_opts, etext, count=1)
    changed = True
    print("Fix B applied: actionType dropdown labels hardcoded.")
else:
    print("Fix B SKIPPED: could not find getActionTypeOptions block.")

# ---------- Fix C: restore timestamp display (editing: false) ----------
old_edit = "            editing: true,"
new_edit = "            editing: false,"
if old_edit in etext:
    etext = etext.replace(old_edit, new_edit, 1)
    changed = True
    print("Fix C applied: editing state restored to false (timestamps now display).")
else:
    print("Fix C: editing already false or not found.")

if changed:
    edit_path.write_text(etext, encoding="utf-8")

# ---------- Fix D: make syncSubmissionDrafts mutate a persistent array ----------
old_sync = re.compile(
    r'const syncSubmissionDrafts = \(\): SponsorTime\[\] => \{.*?\n    \};',
    re.DOTALL
)
new_sync = '''const submissionDraftsArray: SponsorTime[] = [];

    const syncSubmissionDrafts = (): SponsorTime[] => {
      submissionDraftsArray.length = 0;
      const seen = new Set<string>();

      for (const draft of muxCutDrafts) {
        const uuid = draft.id;

        if (seen.has(uuid)) continue;
        seen.add(uuid);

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

        submissionDraftsArray.push(sponsorTime);
      }

      for (const uuid of Array.from(submissionDraftCache.keys())) {
        if (!muxCutDrafts.some((draft) => draft.id === uuid)) {
          submissionDraftCache.delete(uuid);
        }
      }

      return submissionDraftsArray;
    };'''
if "submissionDraftsArray" in ctext:
    print("Fix D: persistent draft array already in place.")
elif old_sync.search(ctext):
    ctext = old_sync.sub(new_sync, ctext, count=1)
    content_path.write_text(ctext, encoding="utf-8")
    changed = True
    print("Fix D applied: syncSubmissionDrafts now mutates a persistent array (delete/splice will persist).")
else:
    print("Fix D SKIPPED: could not find syncSubmissionDrafts block.")

print("\nDone. Run: npm run build")
