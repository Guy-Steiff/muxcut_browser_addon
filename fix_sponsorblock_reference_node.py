from pathlib import Path

notice_path = Path(
    "sponsorblock-port/sponsorblock-src/render/SubmissionNotice.tsx"
)
wrapper_path = Path("sponsorblock-port/index.ts")
content_path = Path("entrypoints/content.ts")

# Adapt SubmissionNotice to accept an explicit reference node.
notice_text = notice_path.read_text(encoding="utf-8")

old_constructor = '''    constructor(contentContainer: ContentContainer, callback: () => Promise<boolean>) {
        this.noticeRef = React.createRef();

        this.contentContainer = contentContainer;
        this.callback = callback;

        const referenceNode = utils.findReferenceNode();
    
        this.noticeElement = document.createElement("div");
        this.noticeElement.id = "submissionNoticeContainer";

        referenceNode.prepend(this.noticeElement);'''

new_constructor = '''    constructor(
        contentContainer: ContentContainer,
        callback: () => Promise<boolean>,
        referenceNode?: HTMLElement
    ) {
        this.noticeRef = React.createRef();

        this.contentContainer = contentContainer;
        this.callback = callback;

        const resolvedReferenceNode = referenceNode ?? utils.findReferenceNode();
    
        this.noticeElement = document.createElement("div");
        this.noticeElement.id = "submissionNoticeContainer";

        resolvedReferenceNode.prepend(this.noticeElement);'''

if old_constructor not in notice_text:
    raise SystemExit("Could not find SubmissionNotice constructor.")

notice_text = notice_text.replace(old_constructor, new_constructor, 1)
notice_path.write_text(notice_text, encoding="utf-8")

# Pass the reference node through the MuxCut wrapper.
wrapper_text = wrapper_path.read_text(encoding="utf-8")

old_wrapper = '''export function openMuxCutSubmissionMenu(
  contentContainer: unknown,
  callback: () => Promise<boolean>
) {
  return new SubmissionNotice(
    contentContainer as never,
    callback
  );
}'''

new_wrapper = '''export function openMuxCutSubmissionMenu(
  contentContainer: unknown,
  callback: () => Promise<boolean>,
  referenceNode?: HTMLElement
) {
  return new SubmissionNotice(
    contentContainer as never,
    callback,
    referenceNode
  );
}'''

if old_wrapper not in wrapper_text:
    raise SystemExit("Could not find MuxCut SponsorBlock wrapper.")

wrapper_text = wrapper_text.replace(old_wrapper, new_wrapper, 1)
wrapper_path.write_text(wrapper_text, encoding="utf-8")

# Give SponsorBlock the Rumble player container.
content_text = content_path.read_text(encoding="utf-8")

old_call = '''      openMuxCutSubmissionMenu(
        contentContainer,
        async () => {
          alert(
            "MuxCut submission is not enabled in this local port. Drafts remain local."
          );

          return false;
        }
      );'''

new_call = '''      const referenceNode = getTaskbar()?.parentElement ?? document.body;

      openMuxCutSubmissionMenu(
        contentContainer,
        async () => {
          alert(
            "MuxCut submission is not enabled in this local port. Drafts remain local."
          );

          return false;
        },
        referenceNode
      );'''

if old_call not in content_text:
    raise SystemExit("Could not find the SponsorBlock menu call in content.ts.")

content_text = content_text.replace(old_call, new_call, 1)
content_path.write_text(content_text, encoding="utf-8")

print("Adapted SponsorBlock SubmissionNotice to accept a Rumble reference node.")
