from pathlib import Path

path = Path(
    "entrypoints/sponsorblock-port/sponsorblock-src/utils/exporter.ts"
)

if not path.exists():
    raise SystemExit("Missing sponsorblock-src/utils/exporter.ts")

text = path.read_text(encoding="utf-8")

needle = 'chrome.i18n.getMessage("category_" + code)'

if needle not in text:
    raise SystemExit("Could not find the expected exporter i18n call.")

helper = '''const safeExporterI18nMessage = (key: string): string => {
  try {
    return chrome.i18n.getMessage(key) || key;
  } catch {
    return key;
  }
};

'''

marker = "const inTest = typeof chrome === \"undefined\";"

if "safeExporterI18nMessage" not in text:
    if marker not in text:
        raise SystemExit("Could not find the inTest declaration.")

    text = text.replace(marker, helper + marker, 1)

text = text.replace(
    needle,
    'safeExporterI18nMessage("category_" + code)',
    1,
)

path.write_text(text, encoding="utf-8")

print("Made exporter.ts module-level i18n call build-safe.")
