from pathlib import Path
import re, sys

edit_path = Path("sponsorblock-port/sponsorblock-src/components/SponsorTimeEditComponent.tsx")
content_path = Path("entrypoints/content.ts")

etext = edit_path.read_text(encoding="utf-8")
ctext = content_path.read_text(encoding="utf-8")

# ---------- Fix 1: delete triggers re-render via refreshSubmissionMenu ----------
old_del = """        //save this
        if (sponsorTimes.length > 0) {
            Config.local.unsubmittedSegments[this.props.contentContainer().sponsorVideoID] = sponsorTimes;
        } else {
            delete Config.local.unsubmittedSegments[this.props.contentContainer().sponsorVideoID];
        }
        Config.forceLocalUpdate("unsubmittedSegments");"""
new_del = """        //save this (MuxCut: trigger re-render instead of SponsorBlock config)
        this.props.contentContainer().refreshSubmissionMenu?.();"""
if new_del in etext:
    print("Fix 1: delete re-render already wired.")
elif old_del in etext:
    etext = etext.replace(old_del, new_del, 1)
    print("Fix 1 applied: delete now triggers refreshSubmissionMenu re-render.")
else:
    print("Fix 1 SKIPPED: Config block not found in deleteTime.")

# ---------- Fix 2: expose refreshSubmissionMenu on contentContainer ----------
old_cc = "        lockedCategories: []\n      }) as never;"
new_cc = """        lockedCategories: [],
        refreshSubmissionMenu: () => {
          refreshSubmissionMenu();
        }
      }) as never;"""
if "refreshSubmissionMenu: () =>" in ctext:
    print("Fix 2: refreshSubmissionMenu already exposed.")
elif old_cc in ctext:
    ctext = ctext.replace(old_cc, new_cc, 1)
    print("Fix 2 applied: refreshSubmissionMenu exposed on contentContainer.")
else:
    print("Fix 2 SKIPPED: contentContainer anchor not found.")

# ---------- Fix 3: fix stale submissionNotice guard in toggleDraftReview ----------
old_guard = """    const toggleDraftReview = () => {
      if (submissionNotice) {
        closeDraftReview();
        return;
      }"""
new_guard = """    const toggleDraftReview = () => {
      if (submissionNotice && document.getElementById("submissionNoticeContainer")) {
        closeDraftReview();
        return;
      }"""
if new_guard in ctext:
    print("Fix 3: stale guard already fixed.")
elif old_guard in ctext:
    ctext = ctext.replace(old_guard, new_guard, 1)
    print("Fix 3 applied: stale submissionNotice no longer blocks menu open.")
else:
    print("Fix 3 SKIPPED: toggleDraftReview guard not found.")

# ---------- Fix 4: editing true + populated edits (buttons always visible) ----------
old_ctor = """        const sponsorTime = this.props.contentContainer().sponsorTimesSubmitting[this.props.index];
        this.state = {
            editing: false,
            sponsorTimeEdits: [null, null],"""
new_ctor = """        const sponsorTime = this.props.contentContainer().sponsorTimesSubmitting[this.props.index];
        this.state = {
            editing: true,
            sponsorTimeEdits: this.getFormattedSponsorTimesEdits(sponsorTime),"""
if "sponsorTimeEdits: this.getFormattedSponsorTimesEdits(sponsorTime)" in etext:
    print("Fix 4: editing edits already populated.")
elif old_ctor in etext:
    etext = etext.replace(old_ctor, new_ctor, 1)
    print("Fix 4 applied: editing true + edits populated (start/now/end buttons always visible).")
else:
    print("Fix 4 SKIPPED: constructor block not found.")

# ---------- Fix 5: red border for chooseACategory ----------
old_border = 'const borderColor = this.state.selectedCategory ? Config.config.barTypes[this.state.selectedCategory]?.color : null;'
new_border = 'const borderColor = this.state.selectedCategory === "chooseACategory" ? "#ff0000" : (this.state.selectedCategory ? Config.config.barTypes[this.state.selectedCategory]?.color : null);'
if new_border in etext:
    print("Fix 5: red border already applied.")
elif old_border in etext:
    etext = etext.replace(old_border, new_border, 1)
    print("Fix 5 applied: chooseACategory shows red border.")
else:
    print("Fix 5 SKIPPED: borderColor line not found.")

# ---------- Fix 6: new draft starts categoryless ----------
old_cat = '        category: "sponsor",\n        persisted: false'
new_cat = '        category: "chooseACategory",\n        persisted: false'
if new_cat in ctext:
    print("Fix 6: new draft already categoryless.")
elif old_cat in ctext:
    ctext = ctext.replace(old_cat, new_cat, 1)
    print("Fix 6 applied: new drafts start as chooseACategory.")
else:
    print("Fix 6 SKIPPED: draft category line not found.")

edit_path.write_text(etext, encoding="utf-8")
content_path.write_text(ctext, encoding="utf-8")
print("\nDone. Run: npm run build")
