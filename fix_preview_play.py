from pathlib import Path

content_path = Path("entrypoints/content.ts")
text = content_path.read_text(encoding="utf-8")

old = '''        previewTime: (time: number) => {
          hasPreviewedDraft = true;

          const video = getVideo();

          if (video) {
            video.currentTime = Math.max(0, time);
          }
        },'''

new = '''        previewTime: (time: number) => {
          hasPreviewedDraft = true;

          const video = getVideo();

          if (video) {
            video.currentTime = Math.max(0, time);

            if (video.paused) {
              void video.play();
            }
          }
        },'''

if old in text:
    text = text.replace(old, new, 1)
    content_path.write_text(text, encoding="utf-8")
    print("Patched: previewTime now calls video.play() if paused.")
elif "void video.play();" in text and "previewTime: (time: number)" in text:
    print("Already patched.")
else:
    print("SKIPPED: previewTime block not found — paste content.ts:825-840.")

print("\nDone. Run: npm run build")
