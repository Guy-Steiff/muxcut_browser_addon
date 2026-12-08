from pathlib import Path

content_path = Path("entrypoints/content.ts")
text = content_path.read_text(encoding="utf-8")

# 1. Track whether the user previewed a draft before submission.
marker = "    let draftReviewOpen = false;"
addition = '''    let draftReviewOpen = false;
    let hasPreviewedDraft = false;'''

if "let hasPreviewedDraft = false;" not in text:
    if marker not in text:
        raise SystemExit("Could not find draftReviewOpen declaration.")
    text = text.replace(marker, addition, 1)

# 2. Prevent duplicate SponsorTime rows if storage ever contains duplicate IDs.
old_sync = '''    const syncSubmissionDrafts = (): SponsorTime[] => {
      const next: SponsorTime[] = [];

      for (const draft of muxCutDrafts) {
        const uuid = draft.id;
        let sponsorTime = submissionDraftCache.get(uuid);'''

new_sync = '''    const syncSubmissionDrafts = (): SponsorTime[] => {
      const next: SponsorTime[] = [];
      const seen = new Set<string>();

      for (const draft of muxCutDrafts) {
        const uuid = draft.id;

        if (seen.has(uuid)) continue;
        seen.add(uuid);

        let sponsorTime = submissionDraftCache.get(uuid);'''

if old_sync not in text:
    raise SystemExit("Could not find syncSubmissionDrafts().")

text = text.replace(old_sync, new_sync, 1)

# 3. Deduplicate persisted drafts loaded from local storage.
old_load = '''        muxCutDrafts = (response.drafts ?? []).map((draft: any) => ({
          id: draft.id,
          start: Number(draft.startSeconds),
          end: Number(draft.endSeconds),
          category: draft.category ?? "sponsor",
          persisted: true
        }));'''

new_load = '''        const loadedDrafts = (response.drafts ?? []).map((draft: any) => ({
          id: draft.id,
          start: Number(draft.startSeconds),
          end: Number(draft.endSeconds),
          category: draft.category ?? "sponsor",
          persisted: true
        }));

        const seenDraftIds = new Set<string>();
        muxCutDrafts = loadedDrafts.filter((draft: any) => {
          if (seenDraftIds.has(draft.id)) return false;
          seenDraftIds.add(draft.id);
          return true;
        });'''

if old_load not in text:
    raise SystemExit("Could not find loadLocalDrafts mapping.")

text = text.replace(old_load, new_load, 1)

# 4. Treat a menu as open only when both its DOM container and active notice exist.
old_open = '''    const isSubmissionMenuOpen = () => {
      return document.getElementById("submissionNoticeContainer") !== null;
    };'''

new_open = '''    const isSubmissionMenuOpen = () => {
      const container = document.getElementById("submissionNoticeContainer");
      return Boolean(container && submissionNotice);
    };'''

if old_open not in text:
    raise SystemExit("Could not find isSubmissionMenuOpen().")

text = text.replace(old_open, new_open, 1)

# 5. Remove every orphaned submission-menu container, not just the first.
old_close = '''    const closeDraftReview = () => {
      if (submissionNotice) {
        submissionNotice.close(false);
      }

      document
        .getElementById("submissionNoticeContainer")
        ?.remove();

      submissionNotice = null;
      draftReviewOpen = false;
    };'''

new_close = '''    const closeDraftReview = () => {
      if (submissionNotice) {
        try {
          submissionNotice.close(false);
        } catch (error) {
          console.warn(
            "[MuxCut Rumble Segments] Could not close submission menu:",
            error
          );
        }
      }

      document
        .querySelectorAll("#submissionNoticeContainer")
        .forEach((element) => element.remove());

      submissionNotice = null;
      draftReviewOpen = false;
    };'''

if old_close not in text:
    raise SystemExit("Could not find closeDraftReview().")

text = text.replace(old_close, new_close, 1)

# 6. Remove orphaned menus before opening, so the first click opens the menu.
old_toggle = '''    const toggleDraftReview = () => {
      if (isSubmissionMenuOpen()) {
        closeDraftReview();
        return;
      }

      const identity = buildIdentity();'''

new_toggle = '''    const toggleDraftReview = () => {
      if (submissionNotice) {
        closeDraftReview();
        return;
      }

      document
        .querySelectorAll("#submissionNoticeContainer")
        .forEach((element) => element.remove());

      const identity = buildIdentity();'''

if old_toggle not in text:
    raise SystemExit("Could not find toggleDraftReview().")

text = text.replace(old_toggle, new_toggle, 1)

# 7. Add local pre-submit validation.
validation_marker = "    const toggleDraftReview = () => {"
validation = '''    const validateMuxCutSubmission = (): string | null => {
      const draftSegments = syncSubmissionDrafts();

      if (draftSegments.length === 0) {
        return "Add at least one segment before submitting.";
      }

      if (!hasPreviewedDraft) {
        return "Preview at least one segment before submitting.";
      }

      for (const draftSegment of draftSegments) {
        const [start, end] = draftSegment.segment;

        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
          return "Fix the highlighted segment times before submitting.";
        }

        if (draftSegment.category === "chooseACategory") {
          return "Choose a category for each segment.";
        }

        const overlaps = muxCutSegments.some((segment) => {
          const segmentEnd = segment.end === "end"
            ? Number.MAX_SAFE_INTEGER
            : segment.end;

          return start < segmentEnd && end > segment.start;
        });

        if (overlaps) {
          return "One or more drafts overlap an existing MuxCut segment.";
        }
      }

      return null;
    };

'''

if "const validateMuxCutSubmission = (): string | null => {" not in text:
    if validation_marker not in text:
        raise SystemExit("Could not find toggleDraftReview().")
    text = text.replace(validation_marker, validation + validation_marker, 1)

# 8. Mark a draft as previewed when the user uses Preview or Inspect.
old_preview = '''        previewTime: (time: number) => {
          const video = getVideo();

          if (video) {
            video.currentTime = Math.max(0, time);
          }
        },'''

new_preview = '''        previewTime: (time: number) => {
          hasPreviewedDraft = true;

          const video = getVideo();

          if (video) {
            video.currentTime = Math.max(0, time);
          }
        },'''

if old_preview not in text:
    raise SystemExit("Could not find previewTime().")

text = text.replace(old_preview, new_preview, 1)

# 9. Run local validation before the local-only submission callback.
old_callback = '''        async () => {
          alert(
            "MuxCut submission is not enabled in this local port. Drafts remain local."
          );

          return false;
        },'''

new_callback = '''        async () => {
          const validationError = validateMuxCutSubmission();

          if (validationError) {
            alert(validationError);
            return false;
          }

          alert(
            "MuxCut submission is not enabled in this local port. Drafts remain local."
          );

          return false;
        },'''

if old_callback not in text:
    raise SystemExit("Could not find the submission callback.")

text = text.replace(old_callback, new_callback, 1)

# 10. Reset preview state when the Rumble video changes.
old_video_change = '''      currentExternalId = externalId;

      try {'''

new_video_change = '''      currentExternalId = externalId;
      hasPreviewedDraft = false;

      try {'''

if old_video_change not in text:
    raise SystemExit("Could not find currentExternalId assignment.")

text = text.replace(old_video_change, new_video_change, 1)

content_path.write_text(text, encoding="utf-8")

# 11. Populate the category dropdown with visible labels.
component_path = Path(
  "sponsorblock-port/sponsorblock-src/components/SponsorTimeEditComponent.tsx"
)
component_text = component_path.read_text(encoding="utf-8")

start = component_text.index("getCategoryOptions(): React.ReactElement[] {")
end = component_text.index("getCategoryLockedClass(category: string): string {", start)

replacement = '''getCategoryOptions(): React.ReactElement[] {
        const options: Array<{ value: string; label: string }> = [
          { value: "chooseACategory", label: "Choose a Category" },
          { value: "sponsor", label: "Sponsor" },
          { value: "selfpromo", label: "Unpaid/Self Promotion" },
          { value: "exclusive_access", label: "Exclusive Access" },
          { value: "interaction", label: "Interaction Reminder (Subscribe)" },
          { value: "poi_highlight", label: "Highlight" },
          { value: "intro", label: "Intermission/Intro Animation" },
          { value: "outro", label: "Endcards/Credits" },
          { value: "preview", label: "Preview/Recap" },
          { value: "hook", label: "Hook/Greetings" },
          { value: "filler", label: "Tangents/Jokes" },
          { value: "chapter", label: "Chapter" },
          { value: "music_offtopic", label: "Music: Non-Music Section" }
        ];

        return options.map((option) => (
          <option
            key={option.value}
            value={option.value}
            className={this.getCategoryLockedClass(option.value)}
          >
            {option.label}
          </option>
        ));
    }

'''

component_text = component_text[:start] + replacement + component_text[end:]
component_path.write_text(component_text, encoding="utf-8")

# 12. Hide the visibility icon.
css_path = Path("entrypoints/muxcut-overrides.css")
css_text = css_path.read_text(encoding="utf-8") if css_path.exists() else ""

if ".voteButton.hideSegmentSubmitButton" not in css_text:
    css_path.write_text(
      css_text.rstrip() + "\n\n.voteButton.hideSegmentSubmitButton {\n  display: none !important;\n}\n",
      encoding="utf-8"
    )

print("Removed orphaned menus, populated categories, and added local submission checks.")
