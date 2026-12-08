from pathlib import Path
import re, sys

content_path = Path("entrypoints/content.ts")
edit_path = Path("sponsorblock-port/sponsorblock-src/components/SponsorTimeEditComponent.tsx")

ctext = content_path.read_text(encoding="utf-8")
etext = edit_path.read_text(encoding="utf-8")

# ---------- Fix 1: add deleteSponsorTime to contentContainer ----------
old_cc = """        lockedCategories: []
      }) as never;"""
new_cc = """        deleteSponsorTime: (index: number) => {
          const draft = muxCutDrafts[index];
          if (!draft) return;
          muxCutDrafts.splice(index, 1);
          submissionDraftCache.delete(draft.id);
          if (activeDraftId === draft.id) activeDraftId = null;
          refreshSubmissionMenu();
        },
        lockedCategories: []
      }) as never;"""
if "deleteSponsorTime" in ctext:
    print("Fix 1: deleteSponsorTime already present in contentContainer.")
elif old_cc in ctext:
    ctext = ctext.replace(old_cc, new_cc, 1)
    content_path.write_text(ctext, encoding="utf-8")
    print("Fix 1 applied: deleteSponsorTime added (removes from muxCutDrafts + cache).")
else:
    print("Fix 1 SKIPPED: contentContainer anchor not found.")
    sys.exit(1)

# ---------- Fix 2: rewire port deleteTime to use the handler ----------
del_pattern = re.compile(
    r'    deleteTime\(\): void \{.*?\n    \}',
    re.DOTALL
)
new_del = '''    deleteTime(): void {
        this.props.contentContainer().deleteSponsorTime(this.props.index);

        const sponsorTimes = this.props.contentContainer().sponsorTimesSubmitting;
        if (sponsorTimes.length === 0) {
            this.props.submissionNotice?.cancel?.();
        }
    }'''
if "deleteSponsorTime(this.props.index)" in etext:
    print("Fix 2: deleteTime already wired to deleteSponsorTime.")
elif del_pattern.search(etext):
    etext = del_pattern.sub(new_del, etext, count=1)
    edit_path.write_text(etext, encoding="utf-8")
    print("Fix 2 applied: deleteTime now deletes from muxCutDrafts (source of truth).")
else:
    print("Fix 2 SKIPPED: could not find deleteTime method.")

print("\nDone. Run: npm run build")
