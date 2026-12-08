from pathlib import Path

path = Path(
    "entrypoints/sponsorblock-port/sponsorblock-src/utils/categoryUtils.ts"
)

if not path.exists():
    raise SystemExit("Missing sponsorblock-src/utils/categoryUtils.ts")

text = path.read_text(encoding="utf-8")

old = '''export function shortCategoryName(categoryName: string): string {
    return chrome.i18n.getMessage("category_" + categoryName + "_short") || chrome.i18n.getMessage("category_" + categoryName);
}'''

new = '''export function shortCategoryName(categoryName: string): string {
    try {
        return chrome.i18n.getMessage("category_" + categoryName + "_short")
            || chrome.i18n.getMessage("category_" + categoryName);
    } catch {
        return categoryName;
    }
}'''

if old not in text:
    raise SystemExit("Could not find the expected shortCategoryName implementation.")

text = text.replace(old, new, 1)
path.write_text(text, encoding="utf-8")

print("Made shortCategoryName build-safe.")
