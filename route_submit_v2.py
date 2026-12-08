from pathlib import Path
import re

bg_path = Path("entrypoints/background.ts")
content_path = Path("entrypoints/content.ts")

# ---------- 1. Background: ensure import + append listener ----------
btext = bg_path.read_text(encoding="utf-8")

if "submitCanonicalRumbleSet" not in btext:
    # Add import at the top (after other imports or at line 1)
    if 'from "./lib/muxcut"' in btext or 'from "../lib/muxcut"' in btext:
        m = re.search(r'import\s*\{([^}]*)\}\s*from\s*["\'].*muxcut["\'];', btext)
        if m:
            new_inner = m.group(1).rstrip() + ",\n  submitCanonicalRumbleSet"
            btext = btext[:m.start(1)] + new_inner + btext[m.end(1):]
            print("Added submitCanonicalRumbleSet to existing background import.")
    else:
        btext = 'import { submitCanonicalRumbleSet } from "./lib/muxcut";\n' + btext
        print("Added new muxcut import to background.")
else:
    print("Background already imports submitCanonicalRumbleSet.")

listener = '''
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "MUXCUT_SUBMIT_SEGMENT_SET") return;

  submitCanonicalRumbleSet(message.payload)
    .then((result) => sendResponse({ ...result }))
    .catch((caught) =>
      sendResponse({
        error:
          caught instanceof Error
            ? caught.message
            : "MuxCut submission failed."
      })
    );

  return true; // keeps the channel open for the async response
});
'''

if "MUXCUT_SUBMIT_SEGMENT_SET" in btext:
    print("Background listener already present.")
else:
    btext = btext.rstrip() + "\n" + listener
    bg_path.write_text(btext, encoding="utf-8")
    print("Appended MUXCUT_SUBMIT_SEGMENT_SET listener to background.ts.")

# ---------- 2. Content: replace direct fetch with sendMessage (regex-based) ----------
ctext = content_path.read_text(encoding="utf-8")

pattern = re.compile(
    r'submitCanonicalRumbleSet\(\{.*?return false;',
    re.DOTALL
)

new_call = '''chrome.runtime.sendMessage(
            {
              type: "MUXCUT_SUBMIT_SEGMENT_SET",
              payload: {
                sourceUrl,
                durationSeconds,
                submittedBy: "GSM",
                segments: submissionSegments
              }
            },
            (response) => {
              if (chrome.runtime.lastError) {
                alert(chrome.runtime.lastError.message);
                return;
              }
              if (response?.error) {
                alert(response.error);
                return;
              }
              alert(`MuxCut submission ${response.status}: ${response.message}`);
            }
          );

          return false;'''

if "MUXCUT_SUBMIT_SEGMENT_SET" in ctext:
    print("Content already routes via background.")
elif pattern.search(ctext):
    ctext = pattern.sub(new_call, ctext, count=1)
    content_path.write_text(ctext, encoding="utf-8")
    print("Replaced direct submitCanonicalRumbleSet fetch with chrome.runtime.sendMessage.")
else:
    print("SKIPPED: could not match the direct-fetch block in content.ts.")
    print("Paste content.ts around the submit handler (search for 'submitCanonicalRumbleSet').")

print("\nDone. Run: npm run build")
