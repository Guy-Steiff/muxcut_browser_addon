from pathlib import Path
import re

path = Path("entrypoints/sponsorblock-port/maze-utils/src/index.ts")

if not path.exists():
    raise SystemExit("Missing copied maze-utils/src/index.ts")

text = path.read_text(encoding="utf-8")

if "safeGetManifest" not in text:
    imports = list(re.finditer(r'^import\s+[^;]*?;\s*$', text, re.MULTILINE))

    if not imports:
        raise SystemExit("Could not find an import statement in maze-utils/src/index.ts.")

    insert_at = imports[-1].end()

    helper = '''

const safeGetManifest = () => {
  try {
    return (
      (globalThis as any).browser?.runtime?.getManifest?.() ?? {
        version: "0.0.0"
      }
    );
  } catch {
    return { version: "0.0.0" } as any;
  }
};
'''

    text = text[:insert_at] + helper + text[insert_at:]

text = text.replace("browser.runtime.getManifest()", "safeGetManifest()")

path.write_text(text, encoding="utf-8")

print("Made browser.runtime.getManifest() build-safe in maze-utils/src/index.ts.")
