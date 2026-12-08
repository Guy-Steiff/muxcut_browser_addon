import * as React from "react";
import * as ReactDOMClient from "react-dom/client";

const { createRoot } = ReactDOMClient;

type Root = ReactDOMClient.Root;

import Utils from "../utils";
const utils = new Utils();

import SubmissionNoticeComponent from "../components/SubmissionNoticeComponent";
import { ContentContainer } from "../types";

class SubmissionNotice {
    // Contains functions and variables from the content script needed by the skip notice
    contentContainer: () => unknown;

    callback: () => Promise<boolean>;

    noticeRef: React.MutableRefObject<SubmissionNoticeComponent>;

    noticeElement: HTMLDivElement;

    root: Root;

    constructor(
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

        resolvedReferenceNode.prepend(this.noticeElement);

        this.root = createRoot(this.noticeElement);
        this.root.render(
            <SubmissionNoticeComponent
                contentContainer={contentContainer}
                callback={callback} 
                ref={this.noticeRef}
                closeListener={() => this.close(false)} />
        );
    }

    update(): void {
        this.noticeRef.current.forceUpdate();
    }

    close(callRef = true): void {
        if (callRef) this.noticeRef.current.cancel();
        this.root.unmount();

        this.noticeElement.remove();
    }

    submit(): void {
        this.noticeRef.current?.submit?.();
    }

    scrollToBottom(): void {
        this.noticeRef.current?.scrollToBottom?.();
    }
}

export default SubmissionNotice;