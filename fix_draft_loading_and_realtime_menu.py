from pathlib import Path

path = Path("entrypoints/content.ts")
text = path.read_text(encoding="utf-8")

# 1. Load persisted MuxCut drafts for the current Rumble video.
old_load = '''    const loadLocalDrafts = async () => {
      // Intentionally empty while the submission menu is being rebuilt.
    };'''

new_load = '''    const loadLocalDrafts = async (externalId?: string | null) => {
      const identity = buildIdentity();
      const targetExternalId = externalId ?? identity.externalId;

      if (!targetExternalId) {
        muxCutDrafts = [];
        refreshSubmissionMenu();
        return;
      }

      try {
        const response = await browser.runtime.sendMessage({
          type: "MUXCUT_GET_LOCAL_DRAFTS",
          externalId: targetExternalId
        });

        if (!response?.ok) {
          console.warn(
            "[MuxCut Rumble Segments] Could not load local drafts:",
            response?.error ?? "Unknown error"
          );
          return;
        }

        muxCutDrafts = (response.drafts ?? []).map((draft: any) => ({
          id: draft.id,
          start: Number(draft.startSeconds),
          end: Number(draft.endSeconds),
          category: draft.category ?? "sponsor",
          persisted: true
        }));

        refreshSubmissionMenu();
      } catch (error) {
        console.warn(
          "[MuxCut Rumble Segments] Could not load local drafts:",
          error
        );
      }
    };'''

if old_load not in text:
    raise SystemExit("Could not find loadLocalDrafts().")

text = text.replace(old_load, new_load, 1)

# 2. Load drafts when the Rumble video changes.
old_video_change = '''      try {
        await loadMuxCutSegments(externalId);
      } catch (error) {
        console.warn(
          "[MuxCut Rumble Segments] Could not auto-load segments",
          error
        );
      }
    };'''

new_video_change = '''      try {
        await loadMuxCutSegments(externalId);
      } catch (error) {
        console.warn(
          "[MuxCut Rumble Segments] Could not auto-load segments",
          error
        );
      }

      try {
        await loadLocalDrafts(externalId);
      } catch (error) {
        console.warn(
          "[MuxCut Rumble Segments] Could not auto-load local drafts",
          error
        );
      }
    };'''

if old_video_change not in text:
    raise SystemExit("Could not find checkForVideoChange().")

text = text.replace(old_video_change, new_video_change, 1)

# 3. Convert the segment handler into an async function.
old_handler_declaration = "    const startOrEndTimingNewSegment = () => {"
new_handler_declaration = "    async function startOrEndTimingNewSegment(): Promise<void> {"

if old_handler_declaration not in text:
    raise SystemExit("Could not find startOrEndTimingNewSegment().")

text = text.replace(old_handler_declaration, new_handler_declaration, 1)

# 4. Replace the optimistic save block with one that refreshes immediately,
# then adopts the persisted draft ID returned by the background.
old_save = '''      muxCutDrafts.push({
        id: draftId,
        start: Math.min(start, end),
        end: Math.max(start, end),
        category: "sponsor",
        persisted: false
      });

      refreshSubmissionMenu();

      void browser.runtime.sendMessage({
        type: "MUXCUT_SAVE_DRAFT_SEGMENT",
        draftId,
        externalId: identity.externalId,
        rumbleSlug: identity.urlSlug,
        rumbleUrl: identity.url,
        startSeconds: Math.min(start, end),
        endSeconds: Math.max(start, end),
        category: "sponsor",
        action: "skip",
        label: "",
        notes: ""
      });

      updateEditButtonsOnPlayer();'''

new_save = '''      muxCutDrafts.push({
        id: draftId,
        start: Math.min(start, end),
        end: Math.max(start, end),
        category: "sponsor",
        persisted: false
      });

      refreshSubmissionMenu();

      try {
        const response = await browser.runtime.sendMessage({
          type: "MUXCUT_SAVE_DRAFT_SEGMENT",
          draftId,
          externalId: identity.externalId,
          rumbleSlug: identity.urlSlug,
          rumbleUrl: identity.url,
          startSeconds: Math.min(start, end),
          endSeconds: Math.max(start, end),
          category: "sponsor",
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
          const localDraft = muxCutDrafts.find(
            (draft) => draft.id === draftId
          );

          if (localDraft) {
            localDraft.id = response.segment.id;
            localDraft.persisted = true;
          }

          refreshSubmissionMenu();
        }
      } catch (error) {
        console.warn(
          "[MuxCut Rumble Segments] Could not save local draft:",
          error
        );
      }

      updateEditButtonsOnPlayer();'''

if old_save not in text:
    raise SystemExit("Could not find the optimistic draft-save block.")

text = text.replace(old_save, new_save, 1)

# 5. Make the player Start/End button use the shared handler.
old_start_listener = '''        startButton.addEventListener("click", () => {
          const video = getVideo();

          if (!video || !Number.isFinite(video.currentTime)) return;

          if (pendingSegmentStart === null) {
            pendingSegmentStart = video.currentTime;
            startButton.title = "End segment";
            startButton.setAttribute("aria-label", "End segment");

            const icon = startButton.querySelector("svg path");
            icon?.setAttribute("d", "M7 7h10v10H7z");

            return;
          }

          const start = pendingSegmentStart;
          const end = video.currentTime;
          pendingSegmentStart = null;

          startButton.title = "Start segment";
          startButton.setAttribute("aria-label", "Start segment");

          const icon = startButton.querySelector("svg path");
          icon?.setAttribute("d", "M12 5v14M5 12h14");

          const identity = buildIdentity();

          if (!identity.externalId) {
            console.warn(
              "[MuxCut Rumble Segments] Cannot save a draft without a canonical external ID."
            );
            return;
          }

          void browser.runtime.sendMessage({
            type: "MUXCUT_SAVE_DRAFT_SEGMENT",
            externalId: identity.externalId,
            rumbleSlug: identity.urlSlug,
            rumbleUrl: identity.url,
            startSeconds: start,
            endSeconds: end,
            category: "sponsor",
            action: "skip",
            label: "",
            notes: ""
          }).then((response) => {
            if (!response?.ok) {
              console.warn(
                "[MuxCut Rumble Segments] Could not save local draft:",
                response?.error ?? "Unknown error"
              );
            }
          });
        });'''

new_start_listener = '''        startButton.addEventListener("click", () => {
          void startOrEndTimingNewSegment();
        });'''

if old_start_listener not in text:
    raise SystemExit("Could not find the inline Start/End segment listener.")

text = text.replace(old_start_listener, new_start_listener, 1)

path.write_text(text, encoding="utf-8")

print("Loaded persisted drafts and connected real-time draft creation to the submission menu.")
