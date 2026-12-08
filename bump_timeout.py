from pathlib import Path

muxcut_path = Path("entrypoints/lib/muxcut.ts")
text = muxcut_path.read_text(encoding="utf-8")

old = "const REQUEST_TIMEOUT_MS = 20000;"
new = "const REQUEST_TIMEOUT_MS = 90000; // 90s — covers Render's 30-60s cold start"

if new in text:
    print("Timeout already bumped.")
elif old in text:
    text = text.replace(old, new, 1)
    muxcut_path.write_text(text, encoding="utf-8")
    print("Bumped REQUEST_TIMEOUT_MS from 20s to 90s.")
else:
    print("SKIPPED: REQUEST_TIMEOUT_MS not found.")

print("\nDone. Run: npm run build")
