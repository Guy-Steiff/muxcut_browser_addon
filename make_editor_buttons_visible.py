from pathlib import Path

path = Path(
  "sponsorblock-port/sponsorblock-src/components/SponsorTimeEditComponent.tsx"
)
text = path.read_text(encoding="utf-8")

replacements = [
  (
    '{chrome.i18n.getMessage("delete")}',
    '{"Delete"}'
  ),
  (
    '{chrome.i18n.getMessage("preview")}',
    '{"Preview"}'
  ),
  (
    '{chrome.i18n.getMessage("inspect")}',
    '{"Inspect"}'
  ),
  (
    '{chrome.i18n.getMessage("End")}',
    '{"End"}'
  ),
  (
    '{this.state.editing ? chrome.i18n.getMessage("save") : chrome.i18n.getMessage("edit")}',
    '{this.state.editing ? "Save" : "Edit"}'
  )
]

for old, new in replacements:
    if old not in text:
        raise SystemExit(f"Could not find expected label: {old}")
    text = text.replace(old, new, 1)

path.write_text(text, encoding="utf-8")
print("Added visible English labels to Delete, Preview, Inspect, End, and Save/Edit.")
