from pathlib import Path

content_path = Path("entrypoints/content.ts")
text = content_path.read_text(encoding="utf-8")

# 1. Replace the old pending-start timestamp with an active-draft ID.
old_state = '''    let pendingSegmentStart: number | null = null;
    let muxCutDrafts: ActiveDraft[] = [];'''

new_state = '''    let activeDraftId: string | null = null;
    let muxCutDrafts: ActiveDraft[] = [];'''

if old_state in text:
    text = text.replace(old_state, new_state, 1)
elif "let activeDraftId: string | null = null;" not in text:
    raise SystemExit("Could not find the draft state declaration.")

# 2. Replace the old two-step timing function with immediate draft creation.
start = text.index("    async function startOrEndTimingNewSegment(): Promise<void> {")
end = text.index("    const updateEditButtonsOnPlayer = () => {", start)

replacement = '''    async function startOrEndTimingNewSegment(): Promise<void> {
      if (activeDraftId) {
        await completeActiveDraft();
        return;
      }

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

    async function completeActiveDraft(): Promise<void> {
      const video = getVideo();

      if (!video || !Number.isFinite(video.currentTime)) return;

      const draft = muxCutDrafts.find(
        (candidate) => candidate.id === activeDraftId
      );

      if (!draft || draft.end !== null) return;

      const identity = buildIdentity();

      if (!identity.externalId) {
        console.warn(
          "[MuxCut Rumble Segments] Cannot save a draft without a canonical external ID."
        );
        return;
      }

      const cachedDraft = submissionDraftCache.get(draft.id);
      const editedStart = cachedDraft?.segment?.[0];
      const editedEnd = cachedDraft?.segment?.[1];

      const startTime = Number.isFinite(editedStart) && editedStart >= 0
        ? editedStart
        : draft.start;

      const endTime = Number.isFinite(editedEnd) && editedEnd > startTime
        ? editedEnd
        : video.currentTime;

      draft.start = startTime;
      draft.end = endTime;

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
text = text[:start] + replacement + text[end:]

# 3. Use the active draft, not the removed pending-start timestamp, for button state.
old_button_state = "      const creating = pendingSegmentStart !== null;"
new_button_state = "      const creating = activeDraftId !== null;"

if old_button_state in text:
    text = text.replace(old_button_state, new_button_state, 1)
elif "const creating = activeDraftId !== null;" not in text:
    raise SystemExit("Could not find updateEditButtonsOnPlayer state check.")

content_path.write_text(text, encoding="utf-8")

# 4. Open each draft in editing mode so Start/Now and Now/End controls appear.
component_path = Path(
  "sponsorblock-port/sponsorblock-src/components/SponsorTimeEditComponent.tsx"
)
component_text = component_path.read_text(encoding="utf-8")

old_editing = '''        this.state = {
            editing: false,'''

new_editing = '''        this.state = {
            editing: true,'''

if old_editing in component_text:
    component_text = component_text.replace(old_editing, new_editing, 1)
elif "editing: true," not in component_text:
    raise SystemExit("Could not find SponsorTimeEditComponent editing state.")

# 5. Populate the category dropdown only if it has not already been populated.
if "Choose a Category" not in component_text:
    start = component_text.index("getCategoryOptions(): React.ReactElement[] {")
    end = component_text.index(
      "getCategoryLockedClass(category: string): string {",
      start
    )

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

print("Applied active-draft creation and editing-mode controls.")
