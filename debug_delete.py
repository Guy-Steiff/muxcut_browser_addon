from pathlib import Path
p = Path("sponsorblock-port/sponsorblock-src/components/SponsorTimeEditComponent.tsx")
t = p.read_text(encoding="utf-8")
marker = "    deleteTime(): void {"
addition = """    deleteTime(): void {
        console.log("[MuxCut Debug] deleteTime fired, index:", this.props.index);"""
if "[MuxCut Debug] deleteTime fired" in t:
    print("Debug log already present.")
elif marker in t:
    t = t.replace(marker, addition, 1)
    p.write_text(t, encoding="utf-8")
    print("Debug log added to deleteTime.")
else:
    print("Could not find deleteTime marker.")
