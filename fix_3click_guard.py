from pathlib import Path
p = Path("entrypoints/content.ts")
t = p.read_text(encoding="utf-8")
old = """      if (!isSubmissionMenuOpen()) {
        toggleDraftReview();
      }"""
new = """      if (!submissionNotice) {
        toggleDraftReview();
      }"""
if new in t:
    print("3-click guard already fixed.")
elif old in t:
    t = t.replace(old, new, 1)
    p.write_text(t, encoding="utf-8")
    print("3-click guard fixed: now checks submissionNotice variable, not stale DOM.")
else:
    print("Could not find guard block.")
