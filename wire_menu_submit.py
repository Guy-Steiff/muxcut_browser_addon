from pathlib import Path

content_path = Path("entrypoints/content.ts")
text = content_path.read_text(encoding="utf-8")

# ---------- Ensure submitCanonicalRumbleSet is imported ----------
if "submitCanonicalRumbleSet" not in text.split("from")[0]:
    # Find the existing muxcut import and extend it, or add a new one
    if 'from "./lib/muxcut"' in text or 'from "../lib/muxcut"' in text:
        # Try to extend existing import
        import re
        m = re.search(r'import\s*\{([^}]*)\}\s*from\s*["\'].*muxcut["\'];', text)
        if m:
            inner = m.group(1)
            if "submitCanonicalRumbleSet" not in inner:
                new_inner = inner.rstrip() + ",\n  submitCanonicalRumbleSet"
                text = text[:m.start(1)] + new_inner + text[m.end(1):]
                print("Added submitCanonicalRumbleSet to existing muxcut import.")
        else:
            text = 'import { submitCanonicalRumbleSet } from "./lib/muxcut";\n' + text
            print("Added new muxcut import.")
    else:
        text = 'import { submitCanonicalRumbleSet } from "./lib/muxcut";\n' + text
        print("Added new muxcut import.")
else:
    print("submitCanonicalRumbleSet already imported.")

# ---------- Replace the stub with real submission logic ----------
old_stub = '''          alert(
            "MuxCut submission is not enabled in this local port. Drafts remain local."
          );

          return false;
        },'''

new_logic = '''          const submissionSegments = muxCutDrafts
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
            }));

          if (submissionSegments.length === 0) {
            alert("No complete segments to submit. Set a category and end time first.");
            return false;
          }

          const sourceUrl = window.location.href;
          const durationSeconds =
            attachedVideo && Number.isFinite(attachedVideo.duration)
              ? attachedVideo.duration
              : undefined;

          submitCanonicalRumbleSet({
            sourceUrl,
            durationSeconds,
            submittedBy: "GSM",
            segments: submissionSegments
          })
            .then((result) => {
              alert(`MuxCut submission ${result.status}: ${result.message}`);
            })
            .catch((caught) => {
              alert(
                caught instanceof Error
                  ? caught.message
                  : "MuxCut submission failed."
              );
            });

          return false;
        },'''

if old_stub in text:
    text = text.replace(old_stub, new_logic, 1)
    content_path.write_text(text, encoding="utf-8")
    print("Replaced stub with real submitCanonicalRumbleSet call.")
elif "submitCanonicalRumbleSet({" in text:
    print("Stub already replaced.")
else:
    print("SKIPPED: stub text not found — paste the exact block around content.ts:860-880.")

print("\nDone. Run: npm run build")
