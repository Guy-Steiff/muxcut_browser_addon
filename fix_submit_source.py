from pathlib import Path

content_path = Path("entrypoints/content.ts")
text = content_path.read_text(encoding="utf-8")

old = '''          const submissionSegments = muxCutDrafts
            .filter(
              (draft) =>
                draft.start !== null &&
                draft.end !== null &&
                draft.category !== "chooseACategory"
            )
            .map((draft) => ({
              category: draft.category,
              start: draft.start as number,
              end: draft.end as number
            }));'''

new = '''          syncSubmissionDrafts();

          const submissionSegments = submissionDraftsArray
            .filter(
              (sponsorTime) =>
                sponsorTime.segment[1] > 0 &&
                sponsorTime.category !== "chooseACategory"
            )
            .map((sponsorTime) => ({
              category: sponsorTime.category,
              start: sponsorTime.segment[0],
              end: sponsorTime.segment[1]
            }));'''

if old in text:
    text = text.replace(old, new, 1)
    content_path.write_text(text, encoding="utf-8")
    print("Patched: submit now reads from submissionDraftsArray (the menu's live cache).")
elif "submissionDraftsArray" in text and "syncSubmissionDrafts();" in text:
    print("Already patched.")
else:
    print("SKIPPED: old block not found — paste content.ts around the submit handler.")

print("\nDone. Run: npm run build")
