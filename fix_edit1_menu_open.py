from pathlib import Path
import sys

content_path = Path("entrypoints/content.ts")
text = content_path.read_text(encoding="utf-8")

# Exact block from content.ts lines 581-584 (verified from your nl output)
old_block = """      activeDraftId = draftId;
      refreshSubmissionMenu();
      updateEditButtonsOnPlayer();
    };"""

new_block = """      activeDraftId = draftId;
      refreshSubmissionMenu();
      updateEditButtonsOnPlayer();

      if (!isSubmissionMenuOpen()) {
        toggleDraftReview();
      }
    };"""

if new_block in text:
    print("Edit 1 already applied (1-click menu open).")
elif old_block in text:
    text = text.replace(old_block, new_block, 1)
    content_path.write_text(text, encoding="utf-8")
    print("Edit 1 applied: start segment now also opens the submission menu.")
else:
    # Fallback: locate by anchor lines and insert after updateEditButtonsOnPlayer();
    anchor = "      updateEditButtonsOnPlayer();\n    };"
    if anchor in text and "if (!isSubmissionMenuOpen())" not in text:
        text = text.replace(
            anchor,
            "      updateEditButtonsOnPlayer();\n\n      if (!isSubmissionMenuOpen()) {\n        toggleDraftReview();\n      }\n    };",
            1
        )
        content_path.write_text(text, encoding="utf-8")
        print("Edit 1 applied via fallback anchor match.")
    else:
        print("Edit 1 SKIPPED: could not find anchor. Paste lines 575-590 of content.ts to debug.")
        sys.exit(1)
