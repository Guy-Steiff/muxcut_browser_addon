from pathlib import Path

path = Path("wxt.config.ts")
text = path.read_text(encoding="utf-8")

old = '''  action: {
    default_title: "Default Popup Title",
    default_popup: "popup.html"
  }'''

new = '''  action: {
    default_title: "MuxCut Rumble Segments",
    default_popup: "popup.html",
    default_icon: {
      "16": "icon/16.png",
      "32": "icon/32.png",
      "48": "icon/48.png",
      "96": "icon/96.png",
      "128": "icon/128.png"
    }
  }'''

if old not in text:
    raise SystemExit("Could not find the existing action block.")

if '"default_icon"' not in text:
    text = text.replace(old, new, 1)
    path.write_text(text, encoding="utf-8")

print("Set the MuxCut toolbar icon to the SponsorCut PNG artwork.")
