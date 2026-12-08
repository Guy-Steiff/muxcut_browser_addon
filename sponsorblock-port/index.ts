import SubmissionNotice from "./sponsorblock-src/render/SubmissionNotice";

export function openMuxCutSubmissionMenu(
  contentContainer: unknown,
  callback: () => Promise<boolean>,
  referenceNode?: HTMLElement
) {
  return new SubmissionNotice(
    contentContainer as never,
    callback,
    referenceNode
  );
}
