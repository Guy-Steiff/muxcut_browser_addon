from pathlib import Path

path = Path("entrypoints/content.ts")
text = path.read_text(encoding="utf-8")

old = '''        previewTime: (time: number) => {
          const video = getVideo();

          if (video) {
            video.currentTime = Math.max(0, time);
          }
        }
      }) as never;'''

new = '''        previewTime: (time: number) => {
          const video = getVideo();

          if (video) {
            video.currentTime = Math.max(0, time);
          }
        },
        getRealCurrentTime: () => {
          const video = getVideo();

          return Number.isFinite(video?.currentTime)
            ? video.currentTime
            : 0;
        },
        updatePreviewBar: () => {
          // MuxCut does not render a SponsorBlock-style preview bar.
        },
        lockedCategories: []
      }) as never;'''

if old not in text:
    raise SystemExit("Could not find the content-container previewTime block.")

text = text.replace(old, new, 1)
path.write_text(text, encoding="utf-8")

print("Added Rumble current-time and preview-bar adapters to the submission menu.")
