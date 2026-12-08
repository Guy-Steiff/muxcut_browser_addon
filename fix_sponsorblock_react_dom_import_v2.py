from pathlib import Path
import re

path = Path(
    "entrypoints/sponsorblock-port/sponsorblock-src/render/SubmissionNotice.tsx"
)

if not path.exists():
    raise SystemExit("Missing SponsorBlock port SubmissionNotice.tsx")

text = path.read_text(encoding="utf-8")

pattern = re.compile(
    r'import\s+[^;]*?from\s+(["\'])react-dom/client\1\s*;',
    re.DOTALL,
)

match = pattern.search(text)

if not match:
    raise SystemExit("Could not find any react-dom/client import.")

print("Found import:")
print(match.group(0))

replacement = '''import * as ReactDOMClient from "react-dom/client";

const { createRoot } = ReactDOMClient;

type Root = ReactDOMClient.Root;'''

text = text[: match.start()] + replacement + text[match.end():]
path.write_text(text, encoding="utf-8")

print("Replaced it with a Vite-compatible namespace import.")
