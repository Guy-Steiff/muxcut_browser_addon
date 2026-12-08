from pathlib import Path

content_path = Path("entrypoints/content.ts")
text = content_path.read_text(encoding="utf-8")

# 1. Add active-draft and preview tracking.
old_state = '''    let pendingSegmentStart: number | null = null;
    let muxCutDrafts: ActiveDraft[] = [];
    let draftReviewOpen = false;'''

new_state = '''    let pendingSegmentStart: number | null = null;
    let activeDraftId: string | null = null;
    let hasPreviewedDraft = false;
    let muxCutDrafts: ActiveDraft[] = [];
    let draftReviewOpen = false;'''

if "let activeDraftId: string | null = null;" not in text:
    if old_state not in text:
        raise SystemExit("Could not find content state declarations.")
    text = text.replace(old_state, new_state, 1)

# 2. Replace the SponsorTime adapter with deduplication and incomplete-draft support.
start = text.index("    const syncSubmissionDrafts = (): SponsorTime[] => {")
end = text.index("    const refreshSubmissionMenu = () => {", start)

replacement = '''    const syncSubmissionDrafts = (): SponsorTime[] => {
      const next: SponsorTime[] = [];
      const seen = new Set<string>();

      for (const draft of muxCutDrafts) {
        if (seen.has(draft.id)) continue;
        seen.add(draft.id);

        let sponsorTime = submissionDraftCache.get(draft.id);

        if (!sponsorTime) {
          sponsorTime = {
            UUID: draft.id,
            segment: [draft.start, draft.end ?? 0],
            category: draft.category,
            actionType: ActionType.Skip,
            description: "",
            hidden: SponsorHideType.Visible
          } as SponsorTime;

          submissionDraftCache.set(draft.id, sponsorTime);
        }

        next.push(sponsorTime);
      }

      for (const uuid of Array.from(submissionDraftCache.keys())) {
        if (!muxCutDrafts.some((draft) => draft.id === uuid)) {
          submissionDraftCache.delete(uuid);
        }
      }

      return next;
    };

'''
text = text[:start] + replacement + text[end:]

# 3. Start creates an editable draft immediately; End completes the active draft.
start = text.index("    async function startOrEndTimingNewSegment(): Promise<void> {")
end = text.index("    const updateEditButtonsOnPlayer = () => {", start)

replacement = '''    async function startOrEndTimingNewSegment(): Promise<void> {
      const video = getVideo();

      if (!video || !Number.isFinite(video.currentTime)) return;

      const currentTime =
        Math.round((video.currentTime + Number.EPSILON) * 1000) / 1000;
      const identity = buildIdentity();

      if (!identity.externalId) {
        console.warn(
          "[MuxCut Rumble Segments] Cannot create a draft without a canonical external ID."
        );
        return;
      }

      if (activeDraftId) {
        return;
      }

      const draftId = typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `muxcut-${Date.now()}-${Math.random().toString(16).slice(2)}`;

      muxCutDrafts.push({
        id: draftId,
        start: currentTime,
        end: null,
        category: "sponsor",
        persisted: false
      });

      activeDraftId = draftId;
      refreshSubmissionMenu();
      updateEditButtonsOnPlayer();
    };

'''
text = text[:start] + replacement + text[end:]

# 4. Add a function to complete and persist the active draft.
marker = "    const updateEditButtonsOnPlayer = () => {"
addition = '''    const completeActiveDraft = async (): Promise<void> => {
      const video = getVideo();

      if (!video || !Number.isFinite(video.currentTime)) return;

      const draft = muxCutDrafts.find(
        (candidate) => candidate.id === activeDraftId && candidate.end === null
      );

      if (!draft) return;

      const identity = buildIdentity();

      if (!identity.externalId) {
        console.warn(
          "[MuxCut Rumble Segments] Cannot save a draft without a canonical external ID."
        );
        return;
      }

      draft.end = Math.round(
        (video.currentTime + Number.EPSILON) * 1000
      ) / 1000;

      refreshSubmissionMenu();

      try {
        const response = await browser.runtime.sendMessage({
          type: "MUXCUT_SAVE_DRAFT_SEGMENT",
          draftId: draft.id,
          externalId: identity.externalId,
          rumbleSlug: identity.urlSlug,
          rumbleUrl: identity.url,
          startSeconds: draft.start,
          endSeconds: draft.end,
          category: draft.category,
          action: "skip",
          label: "",
          notes: ""
        });

        if (!response?.ok) {
          console.warn(
            "[MuxCut Rumble Segments] Could not save local draft:",
            response?.error ?? "Unknown error"
          );
        } else if (response.segment?.id) {
          draft.id = response.segment.id;
          draft.persisted = true;
          refreshSubmissionMenu();
        }
      } catch (error) {
        console.warn(
          "[MuxCut Rumble Segments] Could not save local draft:",
          error
        );
      }

      activeDraftId = null;
      updateEditButtonsOnPlayer();
    };

'''
if "const completeActiveDraft = async (): Promise<void> => {" not in text:
    if marker not in text:
        raise SystemExit("Could not find updateEditButtonsOnPlayer().")
    text = text.replace(marker, addition + marker, 1)

# 5. Use the active draft, not the removed pending-start timestamp, for button state.
old_button_state = "      const creating = pendingSegmentStart !== null;"
new_button_state = "      const creating = activeDraftId !== null;"

if old_button_state not in text:
    raise SystemExit("Could not find updateEditButtonsOnPlayer state check.")

text = text.replace(old_button_state, new_button_state, 1)

# 6. Deduplicate persisted drafts loaded from local storage.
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

# 7. Make menu-open detection require an active notice, and clean all orphans.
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

# 8. Remove orphan menus before opening, ensuring first-click opens.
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

# 9. Add local pre-submit checks.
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

# 10. Mark preview use.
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

# 11. Validate before local-only submission.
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

# 12. Reset preview state when the Rumble video changes.
old_video_change = '''      currentExternalId = externalId;

      try {'''

new_video_change = '''      currentExternalId = externalId;
      hasPreviewedDraft = false;

      try {'''

if old_video_change not in text:
    raise SystemExit("Could not find currentExternalId assignment.")

text = text.replace(old_video_change, new_video_change, 1)

content_path.write_text(text, encoding="utf-8")

# 13. Open each draft directly in editing mode so Start/Now and Now/End are visible.
component_path = Path(
  "sponsorblock-port/sponsorblock-src/components/SponsorTimeEditComponent.tsx"
)
component_text = component_path.read_text(encoding="utf-8")

old_editing = '''        this.state = {
            editing: false,'''

new_editing = '''        this.state = {
            editing: true,'''

if old_editing not in component_text:
    raise SystemExit("Could not find SponsorTimeEditComponent editing state.")

component_text = component_text.replace(old_editing, new_editing, 1)

# 14. Populate the category dropdown with visible labels.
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

# 15. Ensure the action-type dropdown remains visible.
css_path = Path("entrypoints/muxcut-overrides.css")
css_text = css_path.read_text(encoding="utf-8") if css_path.exists() else ""

additions = []

if ".voteButton.hideSegmentSubmitButton" not in css_text:
    additions.append(
      ".voteButton.hideSegmentSubmitButton {\n  display: none !important;\n}"
    )

if ".sponsorTimeActionTypes" not in css_text:
    additions.append(
      ".sponsorTimeActionTypes {\n  display: block !important;\n}"
    )

if additions:
    css_path.write_text(
      css_text.rstrip() + "\n\n" + "\n\n".join(additions) + "\n",
      encoding="utf-8"
    )

print("Made drafts start immediately, editable, and preserved the action-type dropdown.")
