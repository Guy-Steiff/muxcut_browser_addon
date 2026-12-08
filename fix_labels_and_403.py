from pathlib import Path

notice_path = Path("sponsorblock-port/sponsorblock-src/components/SubmissionNoticeComponent.tsx")
muxcut_path = Path("entrypoints/lib/muxcut.ts")

# ---------- Fix 1: hardcode Guidelines/Submit labels ----------
ntext = notice_path.read_text(encoding="utf-8")

old_guidelines = '{chrome.i18n.getMessage(Config.config.submissionCountSinceCategories > 3 ? "guidelines" : "readTheGuidelines")}'
new_guidelines = '{"Guidelines"}'
old_submit = '{chrome.i18n.getMessage("submit")}'
new_submit = '{"Submit"}'

changed = False
if new_guidelines in ntext and new_submit in ntext:
    print("Fix 1: Guidelines/Submit labels already hardcoded.")
else:
    if old_guidelines in ntext:
        ntext = ntext.replace(old_guidelines, new_guidelines)
        changed = True
    if old_submit in ntext:
        ntext = ntext.replace(old_submit, new_submit)
        changed = True
    if changed:
        notice_path.write_text(ntext, encoding="utf-8")
        print("Fix 1 applied: Guidelines/Submit labels hardcoded.")
    else:
        print("Fix 1 SKIPPED: i18n calls not found.")

# ---------- Fix 2: assertOk includes response body (diagnose 403) ----------
mtext = muxcut_path.read_text(encoding="utf-8")

old_assert = """function assertOk(response: Response, action: string): void {
  if (response.ok) return;

  throw new Error(
    `MuxCut API returned HTTP ${response.status} while trying to ${action}.`
  );
}"""
new_assert = """async function assertOk(response: Response, action: string): Promise<void> {
  if (response.ok) return;

  let detail = "";
  try {
    detail = await response.text();
  } catch {
    detail = "";
  }

  throw new Error(
    `MuxCut API returned HTTP ${response.status} while trying to ${action}.` +
    (detail ? ` Server said: ${detail}` : "")
  );
}"""
if "Server said:" in mtext:
    print("Fix 2: assertOk already includes response body.")
elif old_assert in mtext:
    mtext = mtext.replace(old_assert, new_assert, 1)
    # assertOk is now async — update its call sites to await
    mtext = mtext.replace("assertOk(response, \"submit the canonical Rumble segment set\");",
                          "await assertOk(response, \"submit the canonical Rumble segment set\");")
    mtext = mtext.replace("assertOk(response, \"find the canonical Rumble segment set\");",
                          "await assertOk(response, \"find the canonical Rumble segment set\");")
    muxcut_path.write_text(mtext, encoding="utf-8")
    print("Fix 2 applied: assertOk now async + includes server response body.")
else:
    print("Fix 2 SKIPPED: assertOk block not found.")

print("\nDone. Run: npm run build")
