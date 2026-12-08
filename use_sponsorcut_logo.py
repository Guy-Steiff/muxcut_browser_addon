from pathlib import Path

path = Path(
    "sponsorblock-port/sponsorblock-src/components/NoticeComponent.tsx"
)
text = path.read_text(encoding="utf-8")

old = 'src={chrome.runtime.getURL("icons/IconSponsorBlocker256px.png")}'
new = 'src={chrome.runtime.getURL("icons/sponsorcut.svg")}'

if old not in text:
    raise SystemExit("Could not find the SponsorBlock logo reference.")

if new not in text:
    text = text.replace(old, new, 1)
    path.write_text(text, encoding="utf-8")

print("SponsorBlock notice logo now uses SponsorCut.")
