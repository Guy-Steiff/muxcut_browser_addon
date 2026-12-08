from pathlib import Path

content_path = Path("entrypoints/content.ts")
text = content_path.read_text(encoding="utf-8")

# Find the sendMessage block and wrap it with a waking-up timer
old = '''          chrome.runtime.sendMessage(
            {
              type: "MUXCUT_SUBMIT_SEGMENT_SET",'''

new = '''          const wakeUpTimer = setTimeout(() => {
            alert("Hold while the MuxCut service wakes up...");
          }, 5000);

          chrome.runtime.sendMessage(
            {
              type: "MUXCUT_SUBMIT_SEGMENT_SET",'''

if "wakeUpTimer" in text:
    print("Waking-up message already added.")
elif old in text:
    text = text.replace(old, new, 1)
    # Also clear the timer when the response arrives
    old_response = '''            (response) => {
              if (chrome.runtime.lastError) {'''
    new_response = '''            (response) => {
              clearTimeout(wakeUpTimer);
              if (chrome.runtime.lastError) {'''
    text = text.replace(old_response, new_response, 1)
    content_path.write_text(text, encoding="utf-8")
    print("Added waking-up message (5s timer, cleared on response).")
else:
    print("SKIPPED: sendMessage block not found.")

print("\nDone. Run: npm run build")
