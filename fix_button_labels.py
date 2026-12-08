from pathlib import Path

p = Path("sponsorblock-port/sponsorblock-src/components/SponsorTimeEditComponent.tsx")
t = p.read_text(encoding="utf-8")

replacements = [
    ('{chrome.i18n.getMessage("bracketStart")}', '{"(start"}'),
    ('{chrome.i18n.getMessage("bracketNow")}', '{"now"}'),
    ('{chrome.i18n.getMessage("bracketEnd")}', '{"end"}'),
    ('{" " + chrome.i18n.getMessage("to") + " "}', '{" to "}'),
]

changed = 0
for old, new in replacements:
    if old in t:
        t = t.replace(old, new)
        changed += t.count(new)
        print(f"Replaced: {old[:50]}... -> {new}")

if changed > 0:
    p.write_text(t, encoding="utf-8")
    print(f"\n{changed} label replacement(s) applied.")
else:
    print("No replacements needed (already hardcoded?).")

print("\nDone. Run: npm run build")
