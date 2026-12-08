from pathlib import Path
import re

path = Path("tsconfig.json")

if not path.exists():
    raise SystemExit("Missing tsconfig.json")

text = path.read_text(encoding="utf-8")

if re.search(r'"verbatimModuleSyntax"\s*:\s*true', text):
    text = re.sub(
        r'("verbatimModuleSyntax"\s*:\s*)true',
        r'\1false',
        text,
    )
elif '"verbatimModuleSyntax"' not in text:
    if '"compilerOptions"' not in text:
        raise SystemExit("Could not find compilerOptions in tsconfig.json.")

    text = text.replace(
        '"compilerOptions": {',
        '"compilerOptions": {\n    "verbatimModuleSyntax": false,',
        1,
    )

path.write_text(text, encoding="utf-8")

print("Disabled verbatimModuleSyntax in tsconfig.json.")
