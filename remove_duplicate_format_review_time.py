from pathlib import Path

path = Path("entrypoints/content.ts")
text = path.read_text(encoding="utf-8")

duplicate = '''    const formatReviewTime = (seconds: number): string => {
      const total = Math.max(0, Math.floor(seconds));
      const minutes = Math.floor(total / 60);
      const remaining = total % 60;

      return `${minutes}:${remaining.toString().padStart(2, "0")}`;
    };

'''

count = text.count(duplicate)

if count != 2:
    raise SystemExit(
        f"Expected exactly two occurrences of formatReviewTime, found {count}."
    )

# Remove only the first, older standalone definition.
text = text.replace(duplicate, "", 1)
path.write_text(text, encoding="utf-8")

print("Removed duplicate formatReviewTime definition.")
