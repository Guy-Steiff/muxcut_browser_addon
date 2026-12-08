from pathlib import Path

path = Path(
    "entrypoints/sponsorblock-port/sponsorblock-src/components/SponsorTimeEditComponent.tsx"
)

if not path.exists():
    raise SystemExit("Missing SponsorTimeEditComponent.tsx")

text = path.read_text(encoding="utf-8")

needle = 'chrome.i18n.getMessage("category_" + name)'

if needle not in text:
    raise SystemExit("Could not find the expected module-level i18n call.")

helper = '''const safeI18nMessage = (key: string): string | null => {
  try {
    return chrome.i18n.getMessage(key) || null;
  } catch {
    return null;
  }
};

'''

marker = "const categoryNamesGrams: string[] ="

if "safeI18nMessage" not in text:
    if marker not in text:
        raise SystemExit("Could not find categoryNamesGrams declaration.")

    text = text.replace(marker, helper + marker, 1)

text = text.replace(
    needle,
    'safeI18nMessage("category_" + name) || name',
    1,
)

path.write_text(text, encoding="utf-8")

print("Made the module-level category-name i18n call build-safe.")
