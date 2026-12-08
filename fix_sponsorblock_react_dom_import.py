from pathlib import Path
import re

path = Path(
    "entrypoints/sponsorblock-port/sponsorblock-src/render/SubmissionNotice.tsx"
)

if not path.exists():
    raise SystemExit("Missing SponsorBlock port SubmissionNotice.tsx")

text = path.read_text(encoding="utf-8")

pattern = r'import\s*\{([^}]*)\}\s*from\s*"react-dom/client";'

matches = list(re.finditer(pattern, text))

if not matches:
    raise SystemExit("Could not find the react-dom/client import.")

replacement = '''import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";'''

text = text[: matches[0].start()] + replacement + text[matches[0].end():]
path.write_text(text, encoding="utf-8")

print("Changed the React DOM import to separate runtime and type imports.")
