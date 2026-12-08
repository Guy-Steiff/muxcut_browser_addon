from pathlib import Path

path = Path(
    "entrypoints/sponsorblock-port/sponsorblock-src/types.ts"
)

if not path.exists():
    raise SystemExit("Missing sponsorblock-src/types.ts")

text = path.read_text(encoding="utf-8")

replacements = {
    'import SubmissionNotice from "./render/SubmissionNotice";':
        'import type SubmissionNotice from "./render/SubmissionNotice";',

    'import SkipNoticeComponent from "./components/SkipNoticeComponent";':
        'import type SkipNoticeComponent from "./components/SkipNoticeComponent";',

    'import SkipNotice from "./render/SkipNotice";':
        'import type SkipNotice from "./render/SkipNotice";',
}

for old, new in replacements.items():
    if old not in text:
        raise SystemExit(f"Could not find expected import: {old}")

    text = text.replace(old, new, 1)

path.write_text(text, encoding="utf-8")

print("Converted runtime imports used only as types into type-only imports.")
