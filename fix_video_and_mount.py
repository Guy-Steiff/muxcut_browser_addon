from pathlib import Path
import re, sys

video_path = Path("sponsorblock-port/maze-utils/src/video.ts")
notice_path = Path("sponsorblock-port/sponsorblock-src/components/SubmissionNoticeComponent.tsx")

vtext = video_path.read_text(encoding="utf-8")
ntext = notice_path.read_text(encoding="utf-8")

# ---------- Fix 1: guard every bare getConfig() call in video.ts ----------
# getConfig is undefined in the ported maze-utils build; guard it so getVideo()
# stops throwing on Rumble.
guarded = "(typeof getConfig === \"function\" ? getConfig() : null)"
count = len(re.findall(r'(?<![.\w])getConfig\(\)(?!\s*=>)', vtext))
if count > 0:
    vtext = re.sub(r'(?<![.\w])getConfig\(\)(?!\s*=>)', guarded, vtext)
    video_path.write_text(vtext, encoding="utf-8")
    print(f"Fix 1 applied: guarded {count} bare getConfig() call(s) in video.ts.")
else:
    print("Fix 1: no bare getConfig() calls found (already guarded?).")

# ---------- Fix 2: guard componentDidMount's observe(null) ----------
old_mount = """        this.videoObserver.observe(getVideo(), {
            attributes: true
        });"""
new_mount = """        const mountVideo = getVideo();
        if (mountVideo) {
            this.videoObserver.observe(mountVideo, {
                attributes: true
            });
        }"""
if new_mount in ntext:
    print("Fix 2: componentDidMount already guarded.")
elif old_mount in ntext:
    ntext = ntext.replace(old_mount, new_mount, 1)
    notice_path.write_text(ntext, encoding="utf-8")
    print("Fix 2 applied: componentDidMount no longer crashes on null video.")
else:
    print("Fix 2 SKIPPED: componentDidMount observe block not found.")

print("\nDone. Run: npm run build")
