from pathlib import Path
import re

path = Path("entrypoints/sponsorblock-port/maze-utils/src/index.ts")

if not path.exists():
    raise SystemExit("Missing copied maze-utils/src/index.ts")

text = path.read_text(encoding="utf-8")

if "safeGetManifest" not in text:
    helper = '''const safeGetManifest = () => {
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

    text = helper + text

# Handle the normal call.
text = text.replace("browser.runtime.getManifest()", "safeGetManifest()")

# Handle a possible generic call, such as browser.runtime.getManifest<T>().
text = re.sub(
    r"browser\.runtime\.getManifest\s*<[^>]*>\s*\(\s*\)",
    "safeGetManifest()",
    text,
)

path.write_text(text, encoding="utf-8")

print("Prepended safeGetManifest and replaced the manifest call.")
