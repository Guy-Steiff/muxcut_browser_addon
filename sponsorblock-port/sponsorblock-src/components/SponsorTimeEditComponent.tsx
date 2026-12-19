import * as React from "react";
import * as CompileConfig from "../../config.json";
import Config from "../config";
import { ActionType, Category, ChannelIDStatus, ContentContainer, SponsorHideType, SponsorTime } from "../types";
import SubmissionNoticeComponent from "./SubmissionNoticeComponent";
import { RectangleTooltip } from "../render/RectangleTooltip";
import SelectorComponent, { SelectorOption } from "./SelectorComponent";
import { DEFAULT_CATEGORY } from "../utils/categoryUtils";
import { getFormattedTime, getFormattedTimeToSeconds } from "../../maze-utils/src/formating";
import { asyncRequestToServer } from "../utils/requests";
import { defaultPreviewTime } from "../utils/constants";
import { getVideo, getVideoDuration } from "../../maze-utils/src/video";
import { AnimationUtils } from "../../maze-utils/src/animationUtils";
import { Tooltip } from "../render/Tooltip";
import { logRequest } from "../../maze-utils/src/background-request-proxy";

export interface SponsorTimeEditProps {
    index: number;

    idSuffix: string;
    // Contains functions and variables from the content script needed by the skip notice
    contentContainer: ContentContainer;

    submissionNotice: SubmissionNoticeComponent;
    categoryList?: Category[];
    categoryChangeListener?: (index: number, category: Category) => void;
    children?: React.ReactNode;
}

export interface SponsorTimeEditState {
    editing: boolean;
    sponsorTimeEdits: [string, string];
    selectedCategory: Category;
    selectedActionType: ActionType;
    description: string;
    suggestedNames: SelectorOption[];
    chapterNameSelectorOpen: boolean;
    chapterNameSelectorHovering: boolean;
}

const safeI18nMessage = (key: string): string | null => {
  try {
    return chrome.i18n.getMessage(key) || null;
  } catch {
    return null;
  }
};

const categoryNamesGrams: string[] = [].concat(...CompileConfig.categoryList.filter((name) => !["chapter", "intro"].includes(name))
    .map((name) => safeI18nMessage("category_" + name) || name.split(/\/|\s|-/)));

class SponsorTimeEditComponent extends React.Component<SponsorTimeEditProps, SponsorTimeEditState> {

    idSuffix: string;

    categoryOptionRef: React.RefObject<HTMLSelectElement>;
    actionTypeOptionRef: React.RefObject<HTMLSelectElement>;
    descriptionOptionRef: React.RefObject<HTMLInputElement>;

    configUpdateListener: () => void;

    previousSkipType: ActionType;
    // Used when selecting POI or Full
    timesBeforeChanging: number[] = [];
    fullVideoWarningShown = false;
    categoryNameWarningShown = false;

    // For description auto-complete
    fetchingSuggestions: boolean;

    constructor(props: SponsorTimeEditProps) {
        super(props);

        this.categoryOptionRef = React.createRef();
        this.actionTypeOptionRef = React.createRef();
        this.descriptionOptionRef = React.createRef();

        this.idSuffix = this.props.idSuffix;
        this.previousSkipType = ActionType.Skip;

        const sponsorTime = this.props.contentContainer().sponsorTimesSubmitting[this.props.index];
        this.state = {
            editing: true,
            sponsorTimeEdits: this.getFormattedSponsorTimesEdits(sponsorTime),
            selectedCategory: sponsorTime.category ?? DEFAULT_CATEGORY as Category,
            selectedActionType: sponsorTime.actionType,
            description: sponsorTime.description || "",
            suggestedNames: [],
            chapterNameSelectorOpen: false,
            chapterNameSelectorHovering: false
        };
    }

    componentDidMount(): void {
        // Prevent inputs from triggering key events
        document.getElementById("sponsorTimeEditContainer" + this.idSuffix).addEventListener('keydown', (e) => {
            e.stopPropagation();
        });

        // Prevent scrolling while changing times
        document.getElementById("sponsorTimesContainer" + this.idSuffix).addEventListener('wheel', (e) => {
            if (this.state.editing) {
                e.preventDefault();
            }
        }, {passive: false});

        // Add as a config listener
        if (!this.configUpdateListener) {
            this.configUpdateListener = () => this.configUpdate();
            Config.configSyncListeners.push(this.configUpdate.bind(this));
        }

        this.checkToShowFullVideoWarning();
    }

    componentWillUnmount(): void {
        if (this.configUpdateListener) {
            Config.configSyncListeners.splice(Config.configSyncListeners.indexOf(this.configUpdate.bind(this)), 1);
        }
    }

    render(): React.ReactElement {
        this.checkToShowFullVideoWarning();
        this.checkToShowChapterWarning();

        const style: React.CSSProperties = {
            textAlign: "center"
        };

        if (this.props.index != 0) {
            style.marginTop = "15px";
        }

        const borderColor = this.state.selectedCategory === "chooseACategory" ? "#ff0000" : (this.state.selectedCategory ? Config.config.barTypes[this.state.selectedCategory]?.color : null);

        // Create time display
        let timeDisplay: JSX.Element;
        const timeDisplayStyle: React.CSSProperties = {};
        const sponsorTime = this.props.contentContainer().sponsorTimesSubmitting[this.props.index];
        const segment = sponsorTime.segment;
        if (this.state.selectedActionType === ActionType.Full) timeDisplayStyle.display = "none";
        if (this.state.editing) {
            timeDisplay = (
                <div id={"sponsorTimesContainer" + this.idSuffix}
                    style={timeDisplayStyle}
                    className="sponsorTimeDisplay">

                        {this.state.selectedActionType !== ActionType.Poi ? (
                            <span id={"startButton" + this.idSuffix}
                                className="sponsorNowButton"
                                onClick={() => this.setTimeTo(0, 0)}>
                                    {"(start)"}
                            </span>
                        ): ""}

                        <span id={"nowButton0" + this.idSuffix}
                            className="sponsorNowButton"
                            onClick={() => this.setTimeToNow(0)}>
                                {"(now)"}
                        </span>
                        <input id={"submittingTime0" + this.idSuffix}
                            className="sponsorTimeEdit sponsorTimeEditInput"
                            type="text"
                            style={{color: "inherit", backgroundColor: "inherit", borderColor}}
                            value={this.state.sponsorTimeEdits[0] ?? ""}
                            onKeyDown={(e) => e.stopPropagation()}
                            onKeyUp={(e) => e.stopPropagation()}
                            onChange={(e) => this.handleOnChange(0, e, sponsorTime, e.target.value)}
                            onWheel={(e) => this.changeTimesWhenScrolling(0, e, sponsorTime)}>
                        </input>

                        {this.state.selectedActionType !== ActionType.Poi ? (
                            <span>
                                <span>
                                    {" to "}
                                </span>

                                <input id={"submittingTime1" + this.idSuffix}
                                    className="sponsorTimeEdit sponsorTimeEditInput"
                                    type="text"
                                    style={{color: "inherit", backgroundColor: "inherit", borderColor}}
                                    value={this.state.sponsorTimeEdits[1] ?? ""}
                                    onKeyDown={(e) => e.stopPropagation()}
                                    onKeyUp={(e) => e.stopPropagation()}
                                    onChange={(e) => this.handleOnChange(1, e, sponsorTime, e.target.value)}
                                    onWheel={(e) => this.changeTimesWhenScrolling(1, e, sponsorTime)}>
                                </input>

                                <span id={"nowButton1" + this.idSuffix}
                                    className="sponsorNowButton"
                                    onClick={() => this.setTimeToNow(1)}>
                                        {"(now)"}
                                </span>

                                <span id={"endButton" + this.idSuffix}
                                    className="sponsorNowButton"
                                    onClick={() => this.setTimeToEnd()}>
                                        {"(end)"}
                                </span>
                            </span>
                        ): ""}
                </div>
            );
        } else {
            timeDisplay = (
                
                <div id={"sponsorTimesContainer" + this.idSuffix}
                    style={timeDisplayStyle}
                    className="sponsorTimeDisplay"
                    onClick={this.toggleEditTime.bind(this)}>
                        {(Number.isFinite(segment[0]) ? getFormattedTime(segment[0], true) : "") +
                            ((Number.isFinite(segment[1]) && this.state.selectedActionType !== ActionType.Poi)
                                ? " " + chrome.i18n.getMessage("to") + " " + getFormattedTime(segment[1], true) : "")}
                </div>
            );
        }

        return (
            <div id={"sponsorTimeEditContainer" + this.idSuffix} style={style}>
                
                {timeDisplay}

                {/* Category */}
                <div style={{position: "relative"}}>
                    <select id={"sponsorTimeCategories" + this.idSuffix}
                        className="sponsorTimeEditSelector sponsorTimeCategories"
                        ref={this.categoryOptionRef}
                        style={{color: "inherit", backgroundColor: "inherit", borderColor}}
                        value={this.state.selectedCategory}
                        onChange={(event) => this.categorySelectionChange(event)}>
                        {this.getCategoryOptions()}
                    </select>

                    {/* open in new tab */}
                    <a href={CompileConfig.wikiLinks[sponsorTime.category] 
                            || "https://wiki.sponsor.ajay.app/index.php/Segment_Categories"}
                        target="_blank" rel="noreferrer">
                        <img id={"sponsorTimeCategoriesHelpButton" + this.idSuffix}
                            className="helpButton"
                            src={chrome.runtime.getURL("icons/help.svg")}
                            title={chrome.i18n.getMessage("categoryGuidelines")} />
                    </a>
                </div>

                {/* Action Type */}
                {CompileConfig.categorySupport[sponsorTime.category] && 
                    (CompileConfig.categorySupport[sponsorTime.category]?.length > 1 
                        || CompileConfig.categorySupport[sponsorTime.category]?.[0] === ActionType.Full) ? (
                    <div style={{position: "relative"}}>
                        <select id={"sponsorTimeActionTypes" + this.idSuffix}
                            className="sponsorTimeEditSelector sponsorTimeActionTypes"
                            value={this.state.selectedActionType}
                            style={{color: "inherit", backgroundColor: "inherit", borderColor}}
                            ref={this.actionTypeOptionRef}
                            onChange={(e) => this.actionTypeSelectionChange(e)}>
                            {this.getActionTypeOptions(sponsorTime)}
                        </select>
                    </div>
                ): ""}

                {/* Chapter Name */}
                {this.state.selectedActionType=== ActionType.Chapter ? (
                    <div onBlur={() => this.setState({chapterNameSelectorOpen: false})}>
                        <input id={"chapterName" + this.idSuffix}
                            className="sponsorTimeEdit sponsorTimeEditInput sponsorChapterNameInput"
                            style={{color: "inherit", backgroundColor: "inherit", borderColor}}
                            ref={this.descriptionOptionRef}
                            type="text"
                            value={this.state.description}
                            onKeyDown={(e) => e.stopPropagation()}
                            onKeyUp={(e) => e.stopPropagation()}
                            onContextMenu={(e) => e.stopPropagation()}
                            onChange={(e) => this.descriptionUpdate(e.target.value)}
                            onFocus={() => this.setState({chapterNameSelectorOpen: true})}>
                        </input>
                        {this.state.description 
                            && (this.state.chapterNameSelectorOpen || this.state.chapterNameSelectorHovering) &&
                            <SelectorComponent
                                id={"chapterNameSelector" + this.idSuffix}
                                options={this.state.suggestedNames}
                                onMouseEnter={() => this.setState({chapterNameSelectorHovering: true})}
                                onMouseLeave={() => this.setState({chapterNameSelectorHovering: false})}
                                onChange={(v) => this.descriptionUpdate(v)}
                            />
                        }
                    </div>
                ): ""}

                {/* Editing Tools */}

                <div style={{ marginTop: "3px" }}>
                    <span id={"sponsorTimeDeleteButton" + this.idSuffix}
                        className="sponsorTimeEditButton"
                        onClick={this.deleteTime.bind(this)}>
                        {"Delete"}
                    </span>

                    {(!isNaN(segment[1]) && ![ActionType.Poi, ActionType.Full].includes(this.state.selectedActionType)) 
                        && this.state.selectedActionType !== ActionType.Chapter ? (
                        <span id={"sponsorTimePreviewButton" + this.idSuffix}
                            className="sponsorTimeEditButton"
                            onClick={(e) => this.previewTime(e.ctrlKey, e.shiftKey)}>
                            {"Preview"}
                        </span>
                    ): ""}

                    {(!isNaN(segment[0]) && this.state.selectedActionType != ActionType.Full) ? (
                        <span id={"sponsorTimeInspectButton" + this.idSuffix}
                            className="sponsorTimeEditButton"
                            onClick={this.inspectTime.bind(this)}>
                            {"Inspect"}
                        </span>
                    ): ""}

                    {(!isNaN(segment[1]) && ![ActionType.Poi, ActionType.Full].includes(this.state.selectedActionType)) ? (
                        <span id={"sponsorTimePreviewEndButton" + this.idSuffix}
                            className="sponsorTimeEditButton"
                            onClick={(e) => this.previewTime(e.ctrlKey, e.shiftKey, true)}>
                            {"End"}
                        </span>
                    ): ""}

                    {(!isNaN(segment[1]) && this.state.selectedActionType != ActionType.Full) ? (
                        <span id={"sponsorTimeEditButton" + this.idSuffix}
                            className="sponsorTimeEditButton"
                            onClick={this.toggleEditTime.bind(this)}>
                            {this.state.editing ? "Save" : "Edit"}
                        </span>
                    ): ""}
                </div>

            </div>
        );
    }

    handleOnChange(index: number, e: React.ChangeEvent, sponsorTime: SponsorTime, targetValue: string): void {
        const sponsorTimeEdits = this.state.sponsorTimeEdits;
        
        // check if change is small engough to show tooltip
        const before = getFormattedTimeToSeconds(sponsorTimeEdits[index]);
        const after = getFormattedTimeToSeconds(targetValue);
        const difference = Math.abs(before - after);
        if (0 < difference && difference < 0.5) this.showScrollToEditToolTip();

        sponsorTimeEdits[index] = targetValue;
        if (index === 0 && sponsorTime.actionType === ActionType.Poi) sponsorTimeEdits[1] = targetValue;

        this.setState({sponsorTimeEdits}, () => {
            this.saveEditTimes();
            const container = this.props.contentContainer() as unknown as {
                updateDraftTimes?: (start: number, end: number, index: number) => void;
            };
            if (container.updateDraftTimes) {
                container.updateDraftTimes(
                    sponsorTime.segment[0],
                    sponsorTime.segment[1],
                    this.props.index
                );
            }
        });
    }

    changeTimesWhenScrolling(index: number, e: React.WheelEvent, sponsorTime: SponsorTime): void {
        if (!Config.config.allowScrollingToEdit) return;
        let step = 0;
        // shift + ctrl = 1
        // ctrl = 0.1
        // default = 0.01
        // shift = 0.001
        if (e.shiftKey) {
            step = (e.ctrlKey) ? 1 : 0.001;
        } else {
            step = (e.ctrlKey) ? 0.1 : 0.01;
        }
        
        const sponsorTimeEdits = this.state.sponsorTimeEdits;
        let timeAsNumber = getFormattedTimeToSeconds(this.state.sponsorTimeEdits[index]);
        if (timeAsNumber !== null && e.deltaY != 0) {
            if (e.deltaY < 0) {
                timeAsNumber += step;
            } else if (timeAsNumber >= step) {
                timeAsNumber -= step;
            } else {
                timeAsNumber = 0;
            }
            
            sponsorTimeEdits[index] = getFormattedTime(timeAsNumber, true);
            if (sponsorTime.actionType === ActionType.Poi) sponsorTimeEdits[1] = sponsorTimeEdits[0];

            this.setState({sponsorTimeEdits});
            this.saveEditTimes();
        }
    }

    showScrollToEditToolTip(): void {
        if (!Config.config.scrollToEditTimeUpdate && document.getElementById("sponsorRectangleTooltip" + "sponsorTimesContainer" + this.idSuffix) === null) {
            this.showToolTip(chrome.i18n.getMessage("SponsorTimeEditScrollNewFeature"), "scrollToEdit", () => { Config.config.scrollToEditTimeUpdate = true });
        }
    }

    showToolTip(text: string, id: string, buttonFunction?: () => void): boolean {
        const element = document.getElementById("sponsorTimesContainer" + this.idSuffix);
        if (element) {
            const htmlId = `sponsorRectangleTooltip${id + this.idSuffix}`;
            if (!document.getElementById(htmlId)) {
                new RectangleTooltip({
                    text,
                    referenceNode: element.parentElement,
                    prependElement: element,
                    timeout: 15,
                    bottomOffset: 0 + "px",
                    leftOffset: -318 + "px",
                    backgroundColor: "rgba(28, 28, 28, 1.0)",
                    htmlId,
                    buttonFunction,
                    fontSize: "14px",
                    maxHeight: "200px"
                });
            }

            return true;
        } else {
            return false;
        }
    }

    checkToShowFullVideoWarning(): void {
        const sponsorTime = this.props.contentContainer().sponsorTimesSubmitting[this.props.index];
        const duration = getVideoDuration();
        const segmentEnd = sponsorTime.segment[1];

        // An open MuxCut draft has no real end yet. The editor temporarily
        // fills that end with the video duration, which must not trigger the
        // long-segment warning.
        if (!Number.isFinite(segmentEnd) || Math.abs(segmentEnd - duration) < 0.01) {
            return;
        }

        const segmentDuration = segmentEnd - sponsorTime.segment[0];
        const videoPercentage = segmentDuration / duration;

        if (videoPercentage > 0.6 && !this.fullVideoWarningShown 
                && (sponsorTime.category === "sponsor" || sponsorTime.category === "selfpromo" || sponsorTime.category === "chooseACategory")) {
            if (this.showToolTip(chrome.i18n.getMessage("fullVideoTooltipWarning"), "fullVideoWarning")) {
                this.fullVideoWarningShown = true;
            }
        }
    }

    checkToShowChapterWarning(): void {
        const sponsorTime = this.props.contentContainer().sponsorTimesSubmitting[this.props.index];

        if (sponsorTime.actionType === ActionType.Chapter && sponsorTime.description
                && !this.categoryNameWarningShown
                && categoryNamesGrams.some(
                    (category) => sponsorTime.description.toLowerCase().includes(category.toLowerCase()))) {
            if (this.showToolTip(chrome.i18n.getMessage("chapterNameTooltipWarning"), "chapterWarning")) {
                this.categoryNameWarningShown = true;
            }
        }
    }

    getCategoryOptions(): React.ReactElement[] {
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

getCategoryLockedClass(category: string): string {
        return this.props.contentContainer().lockedCategories.includes(category) ? "sponsorBlockLockedColor" : "";
    }

    categorySelectionChange(event: React.ChangeEvent<HTMLSelectElement>): void {
        const chosenCategory = event.target.value as Category;
        this.props.contentContainer().updateDraftCategory(chosenCategory, this.props.index);
        this.setState({
            selectedCategory: chosenCategory
        });

        // Rumble port: no options menu — every category is submittable without enabling

        // Hook update
        if (!Config.config.hookUpdate && chosenCategory === "preview") {
            Config.config.hookUpdate = true;

            const target = event.target.closest(".sponsorSkipNotice tbody");
            if (target) {
                new Tooltip({
                    text: chrome.i18n.getMessage("hookNewFeature"),
                    referenceNode: target.parentElement,
                    prependElement: target as HTMLElement,
                    bottomOffset: "30px",
                    opacity: 0.9,
                    timeout: 100
                });
            }
        }

        const sponsorTime = this.props.contentContainer().sponsorTimesSubmitting[this.props.index];
        const hadEndBeforeCategory =
            sponsorTime.segment.length > 1 &&
            typeof sponsorTime.segment[1] === "number" &&
            Number.isFinite(sponsorTime.segment[1]);

        this.handleReplacingLostTimes(chosenCategory, sponsorTime.actionType, sponsorTime);
        this.saveEditTimes();

        if (this.props.categoryChangeListener) {
            // MuxCut: category selection must never finish an open draft.
            // Pass whether an end already existed so the draft layer can
            // undo any implicit end the action type just added.
            (this.props.categoryChangeListener as unknown as (
                index: number,
                category: Category,
                hadEndBefore: boolean
            ) => void)(
                this.props.index,
                chosenCategory,
                hadEndBeforeCategory
            );
        }
    }

    actionTypeSelectionChange(event: React.ChangeEvent<HTMLSelectElement>): void {
        const sponsorTime = this.props.contentContainer().sponsorTimesSubmitting[this.props.index];

        this.setState({
            selectedActionType: event.target.value as ActionType
        });

        this.handleReplacingLostTimes(sponsorTime.category, event.target.value as ActionType, sponsorTime);
        this.saveEditTimes();
    }

    private handleReplacingLostTimes(category: Category, actionType: ActionType, segment: SponsorTime): void {
        if (CompileConfig.categorySupport[category]?.includes(ActionType.Poi)) {
            if (this.previousSkipType !== ActionType.Poi) {
                this.timesBeforeChanging = [null, segment.segment[1]];
            }

            this.setTimeTo(1, null);
            this.props.contentContainer().updateEditButtonsOnPlayer();

            if (this.props.contentContainer().sponsorTimesSubmitting
                    .some((segment, i) => segment.category === category && i !== this.props.index)) {
                alert(chrome.i18n.getMessage("poiOnlyOneSegment"));
            }

            this.previousSkipType = ActionType.Poi;
        } else if (CompileConfig.categorySupport[category]?.length === 1 
                && CompileConfig.categorySupport[category]?.[0] === ActionType.Full) {
            if (this.previousSkipType !== ActionType.Full) {
                this.timesBeforeChanging = [...segment.segment];
            }

            this.previousSkipType = ActionType.Full;
        } else if ((category === "chooseACategory" || ((CompileConfig.categorySupport[category]?.includes(ActionType.Skip)
                        || CompileConfig.categorySupport[category]?.includes(ActionType.Chapter))
                        && ![ActionType.Poi, ActionType.Full].includes(this.getNextActionType(category, actionType))))
                    && this.previousSkipType !== ActionType.Skip) {
            if (this.timesBeforeChanging[0]) {
                this.setTimeTo(0, this.timesBeforeChanging[0]);
            }
            if (this.timesBeforeChanging[1]) {
                this.setTimeTo(1, this.timesBeforeChanging[1]);
            }

            this.previousSkipType = ActionType.Skip;
        }
    }

    getActionTypeOptions(sponsorTime: SponsorTime): React.ReactElement[] {
        const elements = [];
        const labelMap: Record<string, string> = {
            skip: "Skip",
            mute: "Mute",
            full: "Full Video",
            poi: "Highlight",
            chapter: "Chapter"
        };

        for (const actionType of CompileConfig.categorySupport[sponsorTime.category]) {
            elements.push(
                <option value={actionType}
                        key={actionType}>
                    {labelMap[actionType] ?? actionType}
                </option>
            );
        }

        return elements;
    }

    setTimeToNow(index: number): void {
        this.setTimeTo(index, this.props.contentContainer().getRealCurrentTime());
    }

    setTimeToEnd(): void {
        this.setTimeTo(1, getVideoDuration());
    }

    /**
     * @param index 
     * @param time If null, will set time to the first index's time
     */
    setTimeTo(index: number, time: number): void {
        const sponsorTime = this.props.contentContainer().sponsorTimesSubmitting[this.props.index];
        if (time === null) time = sponsorTime.segment[0];

        const addedTime = sponsorTime.segment.length === 1;
        sponsorTime.segment[index] = time;
        if (sponsorTime.actionType === ActionType.Poi) sponsorTime.segment[1] = time;

        if (addedTime) {
            this.props.contentContainer().updateEditButtonsOnPlayer();
        }

        this.setState({
            sponsorTimeEdits: this.getFormattedSponsorTimesEdits(sponsorTime)
        }, () => this.saveEditTimes());
    }

    toggleEditTime(): void {
        if (this.state.editing) {
            
            this.setState({
                editing: false
            });

            this.saveEditTimes();            
        } else {
            const sponsorTime = this.props.contentContainer().sponsorTimesSubmitting[this.props.index];

            this.setState({
                editing: true,
                sponsorTimeEdits: this.getFormattedSponsorTimesEdits(sponsorTime)
            });
        }
    }

    /** Returns an array in the sponsorTimeEdits form (formatted time string) from a normal seconds sponsor time */
    getFormattedSponsorTimesEdits(sponsorTime: SponsorTime): [string, string] {
        const formatOrBlank = (value: number): string =>
            Number.isFinite(value) ? getFormattedTime(value, true) : "";

        return [
            formatOrBlank(sponsorTime.segment[0]),
            formatOrBlank(sponsorTime.segment[1])
        ];
    }

    lastEditTime = 0;
    editTimeTimeout: NodeJS.Timeout | null = null;
    saveEditTimes(): void {
        // Rate limit edits
        const timeSinceLastEdit = Date.now() - this.lastEditTime;
        const rateLimitTime = 200;
        if (timeSinceLastEdit < rateLimitTime) {
            if (!this.editTimeTimeout) {
                this.editTimeTimeout = setTimeout(() => {
                    this.saveEditTimes();
                }, rateLimitTime - timeSinceLastEdit)
            }

            return;
        }

        this.lastEditTime = Date.now();
        this.editTimeTimeout = null;

        const sponsorTimesSubmitting = this.props.contentContainer().sponsorTimesSubmitting;
        const category = this.categoryOptionRef.current.value as Category

        if (this.state.editing) {
            const startTime = this.state.sponsorTimeEdits[0].trim() === ""
                ? null
                : getFormattedTimeToSeconds(this.state.sponsorTimeEdits[0]);
            const endTime = this.state.sponsorTimeEdits[1].trim() === ""
                ? null
                : getFormattedTimeToSeconds(this.state.sponsorTimeEdits[1]);

            // Change segment time only if the format was correct
            if (startTime !== null && endTime !== null) {
                const addingTime = sponsorTimesSubmitting[this.props.index].segment.length === 1;
                sponsorTimesSubmitting[this.props.index].segment = [startTime, endTime];

                if (addingTime) {
                    this.props.contentContainer().updateEditButtonsOnPlayer();
                }
            } else if (startTime !== null) {
                // Only start time is valid, still an incomplete segment
                sponsorTimesSubmitting[this.props.index].segment[0] = startTime;
            }
        }

        sponsorTimesSubmitting[this.props.index].category = category;

        // Mirror committed times into the MuxCut draft layer. This covers
        // typed values, the "Now" button, and the "End" button, not just the
        // one input handler that previously called updateDraftTimes.
        const committedSegment = sponsorTimesSubmitting[this.props.index]?.segment;
        const muxCutContainer = this.props.contentContainer() as unknown as {
            updateDraftTimes?: (start: number, end: number, index: number) => void;
        };
        if (
            committedSegment &&
            committedSegment.length > 1 &&
            typeof muxCutContainer.updateDraftTimes === "function"
        ) {
            muxCutContainer.updateDraftTimes(
                committedSegment[0],
                committedSegment[1],
                this.props.index
            );
        }

        const actionType = this.getNextActionType(category, this.actionTypeOptionRef?.current?.value as ActionType);
        sponsorTimesSubmitting[this.props.index].actionType = actionType;
        this.setState({
            selectedActionType: actionType
        });

        const description = actionType === ActionType.Chapter ? this.descriptionOptionRef?.current?.value : "";
        sponsorTimesSubmitting[this.props.index].description = description;

        Config.local.unsubmittedSegments[this.props.contentContainer().sponsorVideoID] = sponsorTimesSubmitting;
        Config.forceLocalUpdate("unsubmittedSegments");

        this.props.contentContainer().updatePreviewBar();

        if (sponsorTimesSubmitting[this.props.index].actionType === ActionType.Full 
                && (sponsorTimesSubmitting[this.props.index].segment[0] !== 0 || sponsorTimesSubmitting[this.props.index].segment[1] !== 0)) {
            this.setTimeTo(0, 0);
            this.setTimeTo(1, 0);
        }
    }

    private getNextActionType(category: Category, actionType: ActionType): ActionType {
        return actionType && CompileConfig.categorySupport[category]?.includes(actionType) ? actionType
            : CompileConfig.categorySupport[category]?.[0] ?? ActionType.Skip
    }

    previewTime(ctrlPressed = false, shiftPressed = false, skipToEndTime = false): void {
        const sponsorTimes = this.props.contentContainer().sponsorTimesSubmitting;
        const index = this.props.index;
        let seekTime = defaultPreviewTime;
        if (ctrlPressed) seekTime = 0.5;
        if (shiftPressed) seekTime = 0.25;

        const startTime = sponsorTimes[index].segment[0];
        const endTime = sponsorTimes[index].segment[1];

        // If segment starts at 0:00, start playback at the end of the segment
        const skipTime = (startTime === 0 || skipToEndTime) ? endTime : (startTime - (seekTime * getVideo().playbackRate));

        this.props.contentContainer().previewSegmentRange(startTime, endTime);
    }

    inspectTime(): void {
        const sponsorTimes = this.props.contentContainer().sponsorTimesSubmitting;
        const index = this.props.index;

        const skipTime = sponsorTimes[index].segment[0];

        this.props.contentContainer().previewTime(skipTime + 0.0001, false);
    }

    deleteTime(): void {
        this.props.contentContainer().deleteSponsorTime(this.props.index);

        const sponsorTimes = this.props.contentContainer().sponsorTimesSubmitting;
        if (sponsorTimes.length === 0) {
            this.props.submissionNotice?.cancel?.();
        }
    }

    descriptionUpdate(description: string): void {
        this.setState({
            description
        }, () => {
            this.saveEditTimes();
        });

        if (!this.fetchingSuggestions) {
            this.fetchSuggestions(description);
        }
    }

    async fetchSuggestions(description: string): Promise<void> {
        if (this.props.contentContainer().channelIDInfo.status !== ChannelIDStatus.Found) return;

        this.fetchingSuggestions = true;
        try {
            const result = await asyncRequestToServer("GET", "/api/chapterNames", {
                description,
                channelID: this.props.contentContainer().channelIDInfo.id
            });
            if (result.ok) {
                const names = JSON.parse(result.responseText) as {description: string}[];
                this.setState({
                    suggestedNames: names.map(n => ({
                        label: n.description
                    }))
                });
            } else if (result.status !== 404) {
                logRequest(result, "SB", "chapter suggestion")
            }
        } catch (e) {
            console.warn("[SB] Caught error while fetching chapter suggestions", e);
        } finally {
            this.fetchingSuggestions = false;
        }
    }

    configUpdate(): void {
        this.forceUpdate();
    }
}

export default SponsorTimeEditComponent;
