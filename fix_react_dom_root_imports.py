from pathlib import Path
import re

roots = [
    Path("entrypoints/sponsorblock-port/sponsorblock-src"),
    Path("entrypoints/sponsorblock-port/maze-utils/src"),
]

pattern = re.compile(
    r"import\s*\{\s*createRoot,\s*Root\s*\}\s*from\s*(['\"])react-dom/client\1\s*;"
)

replacement = (
    "import { createRoot } from 'react-dom/client';\n"
    "import type { Root } from 'react-dom/client';"
)

changed = 0

for root in roots:
    if not root.exists():
        continue

    for path in root.rglob("*.ts*"):
        text = path.read_text(encoding="utf-8")
        new_text, count = pattern.subn(replacement, text)

        if count:
            path.write_text(new_text, encoding="utf-8")
            changed += count
            print(f"Fixed {count} import(s) in {path}")

print(f"Fixed {changed} React DOM Root imports total.")
