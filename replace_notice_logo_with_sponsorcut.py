from pathlib import Path

path = Path(
    "sponsorblock-port/sponsorblock-src/components/NoticeComponent.tsx"
)
text = path.read_text(encoding="utf-8")

old = '''                                            !Config.config.prideTheme ?
                                                <SbSvg
                                                    id={"sponsorSkipLogo" + this.idSuffix} 
                                                    fill={this.props.logoFill}
                                                    className="sponsorSkipLogo sponsorSkipObject"/>
                                            :'''

new = '''                                            !Config.config.prideTheme ?
                                                <img
                                                    id={"sponsorSkipLogo" + this.idSuffix}
                                                    src={chrome.runtime.getURL("icons/sponsorcut.svg")}
                                                    className="sponsorSkipLogo sponsorSkipObject"/>
                                            :'''

if old not in text:
    raise SystemExit("Could not find the SponsorBlock SbSvg logo block.")

if 'src={chrome.runtime.getURL("icons/sponsorcut.svg")}' not in text:
    text = text.replace(old, new, 1)
    path.write_text(text, encoding="utf-8")

print("Replaced the submission-menu SbSvg logo with sponsorcut.svg.")
