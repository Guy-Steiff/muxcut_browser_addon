from pathlib import Path

files = [
    Path("entrypoints/sponsorblock-port/maze-utils/src/index.ts"),
    Path("entrypoints/sponsorblock-port/maze-utils/src/cleanup.ts"),
]

helper = '''const safeChromeGetManifest = () => {
  try {
    return (
      (globalThis as any).chrome?.runtime?.getManifest?.() ?? {
        version: "0.0.0"
      }
    );
  } catch {
    return { version: "0.0.0" } as any;
  }
};

'''

for path in files:
    if not path.exists():
        raise SystemExit(f"Missing {path}")

    text = path.read_text(encoding="utf-8")

    if "safeChromeGetManifest" not in text:
        text = helper + text

    text = text.replace(
        "chrome.runtime.getManifest()",
        "safeChromeGetManifest()",
    )

    path.write_text(text, encoding="utf-8")
    print(f"Patchsafe manifest calls in {path}")

print("Done.")
