from pathlib import Path
import re, sys

content_path = Path("entrypoints/content.ts")
edit_path = Path("sponsorblock-port/sponsorblock-src/components/SponsorTimeEditComponent.tsx")

ctext = content_path.read_text(encoding="utf-8")
etext = edit_path.read_text(encoding="utf-8")

# ---------- Fix A: add deleteSponsorTime to contentContainer (regex anchor) ----------
cc_count = ctext.count("lockedCategories: []")
if cc_count != 1:
    print(f"Fix A SKIPPED: expected 1 'lockedCategories: []' occurrence, found {cc_count}.")
    sys.exit(1)

new_cc = """        deleteSponsorTime: (index: number) => {
          const draft = muxCutDrafts[index];
          if (!draft) return;
          muxCutDrafts.splice(index, 1);
          submissionDraftCache.delete(draft.id);
          if (activeDraftId === draft.id) activeDraftId = null;
          refreshSubmissionMenu();
        },
        lockedCategories: []"""
if "deleteSponsorTime" in ctext:
    print("Fix A: deleteSponsorTime already present.")
else:
    ctext = ctext.replace("lockedCategories: []", new_cc, 1)
    content_path.write_text(ctext, encoding="utf-8")
    print("Fix A applied: deleteSponsorTime added to contentContainer.")

# ---------- Fix B: rewire port deleteTime to use the handler ----------
del_pattern = re.compile(
    r'    deleteTime\(\): void \{.*?\n    \}\n\n    descriptionUpdate',
    re.DOTALL
)
new_del = '''    deleteTime(): void {
        this.props.contentContainer().deleteSponsorTime(this.props.index);

        const sponsorTimes = this.props.contentContainer().sponsorTimesSubmitting;
        if (sponsorTimes.length === 0) {
            this.props.submissionNotice?.cancel?.();
        }
    }

    descriptionUpdate'''
if "deleteSponsorTime(this.props.index)" in etext:
    print("Fix B: deleteTime already wired to deleteSponsorTime.")
elif del_pattern.search(etext):
    etext = del_pattern.sub(new_del, etext, count=1)
    edit_path.write_text(etext, encoding="utf-8")
    print("Fix B applied: deleteTime now deletes from muxCutDrafts (source of truth), debug log removed.")
else:
    print("Fix B SKIPPED: could not find deleteTime method (anchored on descriptionUpdate).")

# ---------- Fix C: enable editing + populate edits (shows start/now/end buttons) ----------
old_ctor = """            editing: false,
            sponsorTimeEdits: [null, null],"""
new_ctor = """            editing: true,
            sponsorTimeEdits: this.getFormattedSponsorTimesEdits(sponsorTime),"""
if new_ctor in etext:
    print("Fix C: editing already true with populated edits.")
elif old_ctor in etext:
    etext = etext.replace(old_ctor, new_ctor, 1)
    edit_path.write_text(etext, encoding="utf-8")
    print("Fix C applied: editing true + edits populated (start/now/end buttons now visible).")
else:
    print("Fix C SKIPPED: constructor block not found.")

print("\nDone. Run: npm run build")
