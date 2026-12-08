#!/usr/bin/env python3
import re, sys, subprocess
from pathlib import Path

# Auto-find the file
result = subprocess.run(
    ["find", ".", "-name", "SponsorTimeEditComponent.tsx", "-not", "-path", "*/node_modules/*"],
    capture_output=True, text=True
)
paths = [p.strip() for p in result.stdout.splitlines() if p.strip()]
if not paths:
    print("ERROR: SponsorTimeEditComponent.tsx not found"); sys.exit(1)
TARGET_FILE = Path(paths[0])
print(f"Found file: {TARGET_FILE}")

content = TARGET_FILE.read_text(encoding="utf-8")

# Auto-detect category var and translate fn
CATEGORY_VARS = ["category", "selectedCategory", "currentCategory"]
TRANSLATE_FNS = ["t", "getMessage", "i18n.t", "chrome.i18n.getMessage"]

def find_first(content, candidates):
    for c in candidates:
        if re.search(rf"\b{re.escape(c)}\b", content):
            return c
    return None

cat = find_first(content, CATEGORY_VARS)
fn = find_first(content, TRANSLATE_FNS)

if not cat or not fn:
    print("ERROR: couldn't auto-detect category var or translate fn.")
    print("Grep output for reference:")
    print(subprocess.run(["grep", "-n", "category\\|getMessage\\|t(", str(TARGET_FILE)],
                         capture_output=True, text=True).stdout)
    sys.exit(1)

print(f"Detected category var: {cat}")
print(f"Detected translate fn: {fn}")

snippet = f'\n// DEBUG\nconsole.log("[MuxCut DEBUG] category:", {cat});\nconsole.log("[MuxCut DEBUG] resolved:", {fn}({cat}));\n'

# Insert before first JSX usage of fn(cat)
pattern = re.compile(rf"(\{{\s*{re.escape(fn)}\s*\(\s*{re.escape(cat)}\s*\)\s*\}})")
m = pattern.search(content)
if m:
    patched = content[:m.start()] + snippet + content[m.start():]
    print("Inserted debug before JSX label render.")
else:
    print("WARNING: no JSX match; appending debug at end of file.")
    patched = content + snippet

backup = TARGET_FILE.with_suffix(".tsx.bak")
backup.write_text(content, encoding="utf-8")
TARGET_FILE.write_text(patched, encoding="utf-8")
print(f"Backup: {backup}")
print(f"Patched: {TARGET_FILE}")
print("Reload extension, pick 'Endcards', check console for [MuxCut DEBUG] lines.")
