from pathlib import Path
import shutil

root = Path(".")
public = root / "public"
sponsorblock_public = root / "sponsorblock-port" / "sponsorblock-public"

# Copy only the assets needed by the submission menu.
icons_target = public / "icons"
icons_target.mkdir(parents=True, exist_ok=True)

for icon in (sponsorblock_public / "icons").iterdir():
    if icon.is_file():
        shutil.copy2(icon, icons_target / icon.name)

for css_name in ("content.css", "shared.css"):
    shutil.copy2(sponsorblock_public / css_name, public / css_name)

# Load SponsorBlock's notice CSS from the content script.
content_path = root / "entrypoints" / "content.ts"
content = content_path.read_text(encoding="utf-8")

import_marker = 'import { openMuxCutSubmissionMenu } from "../sponsorblock-port";'
css_imports = '''import "../sponsorblock-port/sponsorblock-public/content.css";
import "../sponsorblock-port/sponsorblock-public/shared.css";'''

if "sponsorblock-public/content.css" not in content:
    if import_marker not in content:
        raise SystemExit("Could not find the SponsorBlock wrapper import.")
    content = content.replace(
        import_marker,
        f"{import_marker}\n{css_imports}",
        1
    )
    content_path.write_text(content, encoding="utf-8")

# Let pages load the icon files inserted into the Rumble DOM.
config_path = root / "wxt.config.ts"
config = config_path.read_text(encoding="utf-8")

old_permissions = '''    host_permissions: [
      "https://rumble.com/*",
      "https://www.rumble.com/*",
      "https://megacut-web.onrender.com/*"
    ]'''

new_permissions = '''    host_permissions: [
      "https://rumble.com/*",
      "https://www.rumble.com/*",
      "https://megacut-web.onrender.com/*"
    ],
    web_accessible_resources: [
      {
        matches: [
          "https://rumble.com/*",
          "https://www.rumble.com/*"
        ],
        resources: ["icons/*", "content.css", "shared.css"]
      }
    ]'''

if "web_accessible_resources" not in config:
    if old_permissions not in config:
        raise SystemExit("Could not find host_permissions in wxt.config.ts.")
    config = config.replace(old_permissions, new_permissions, 1)
    config_path.write_text(config, encoding="utf-8")

print("Copied SponsorBlock assets and configured web-accessible resources.")
