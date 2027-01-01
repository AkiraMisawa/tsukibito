import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useReducer,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from "react";
import type { Brief } from "../shared/brief.ts";
import {
  applyChatEvent,
  emptyChat,
  startsReply,
  type ChatSummary,
  type Decision,
  type Message,
  type Models,
  type RequestResult,
} from "../shared/chat.ts";
import { isOpen, stateOf, threadsOf } from "../shared/chatState.ts";
import { isWanted, type ConditionList, type Way } from "../shared/conditions.ts";
import { localDay } from "../shared/days.ts";
import { closestEffort, type Effort } from "../shared/effort.ts";
import type { Inquiry, Reply } from "../shared/inquiries.ts";
import { canSwitch, providerOf } from "../shared/models.ts";
import type { NamedFile } from "../shared/namedFiles.ts";
import { findReplies, type ReplyKey } from "../shared/notes.ts";
import { explain, type Problem } from "../shared/problems.ts";
import type { ConfigFile } from "../shared/config.ts";
import type { StoppedStep } from "../shared/permissions.ts";
import { OUTSIDE, type Project, type ProjectFile, type SavedFile } from "../shared/projects.ts";
import type { PullRequest } from "../shared/pullRequests.ts";
import { isMeant } from "../shared/requestId.ts";
import { saidIn } from "../shared/said.ts";
import type { Shown } from "../shared/shown.ts";
import type { Task } from "../shared/tasks.ts";
import { isPassedOn, mayAnswer, plainYes, readYesNo } from "../shared/yesNo.ts";
import {
  addCondition,
  changeCondition,
  allowStopped,
  answerApproval,
  answerInWords,
  answerInquiry,
  answerOffer,
  changeLead,
  closeInquiry,
  correctDiagrams,
  createChat,
  decideMerge,
  deleteChat,
  dropCondition,
  fetchSaid,
  finishRequest,
  keepAttached,
  forgetNotes,
  moveChat,
  noteLook,
  passFeedback,
  replyTo,
  sendMessage,
  retryChat,
  setOnComments,
  stopChat,
  takeBackMessage,
  toProblem,
  undoCorrection,
  watchChat,
} from "./api.ts";
import { AppEdits } from "./AppEdits.tsx";
import { ApprovalCard, offersAll } from "./ApprovalCard.tsx";
import { takePressed, useGo } from "./beside.ts";
import { BlockedCard } from "./BlockedCard.tsx";
import { asksInBrief, briefOf, BriefView } from "./BriefView.tsx";
import { BrowserLine } from "./BrowserLine.tsx";
import { BrowserPane } from "./BrowserPane.tsx";
import { CallView } from "./CallView.tsx";
import { ChangesButton, ChangesPane } from "./ChangesPane.tsx";
import { CheckupCard } from "./CheckupCard.tsx";
import { ChecksPane } from "./ChecksPane.tsx";
import { CommentsSwitch } from "./CommentsSwitch.tsx";
import { Composer } from "./Composer.tsx";
import { ConditionBox, ConditionPane } from "./Conditions.tsx";
import { CorrectedLine, type Corrected } from "./Corrected.tsx";
import { Crew } from "./Crew.tsx";
import { formatMoment } from "./dates.ts";
import { EffortPicker } from "./EffortPicker.tsx";
import { GoneFile, SavedCard } from "./FileCard.tsx";
import { FilePane } from "./FilePane.tsx";
import { FixCard } from "./FixCard.tsx";
import { ImprovementCard } from "./ImprovementCard.tsx";
import { InquiryCard } from "./InquiryCard.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { Made } from "./Made.tsx";
import { MergeCard } from "./MergeCard.tsx";
import { Line, Messages, OwnMessage, PartLine, isSpeaking, type Placed } from "./Messages.tsx";
import { ModelPicker } from "./ModelPicker.tsx";
import { NotDone } from "./NotDone.tsx";
import { NotesLine } from "./NotesLine.tsx";
import { OfferCard } from "./OfferCard.tsx";
import { PartList } from "./PartList.tsx";
import { toAddedPart, type AddPart, type Offer, type Part } from "./parts.ts";
import { useNamedFiles, type OpenFile } from "./namedFiles.ts";
import { crewOf, expertsIn, REVIEWER, usePeople, workerOn, type Person } from "./people.ts";
import {
  chatLink,
  expertLink,
  homeLink,
  newProjectLink,
  givenLink,
  noteLink,
  pageLink,
  projectLink,
  readPlace,
  resultsLink,
  secretsLink,
  settingsLink,
  tasksLink,
} from "./place.ts";
import { usePlaceNames } from "./placeNames.ts";
import { useProjectFiles } from "./ProjectFiles.tsx";
import { ProjectPause } from "./ProjectPause.tsx";
import { ReplyContext, type Said } from "./replies.ts";
import { Receiver, ReplyBar, toQuote } from "./ReplyBar.tsx";
import { ReplyText } from "./ReplyText.tsx";
import { ReplyUsage } from "./ReplyUsage.tsx";
import { canFinish, describeActivity, describeProgress, describeWait } from "./requests.ts";
import { ShownCard } from "./ShownCard.tsx";
import { ShownPane, type OpenPage } from "./ShownPane.tsx";
import { StartLine, StartPage } from "./StartPage.tsx";
import { ChatChip, StateChip } from "./State.tsx";
import { StepBox, StepLine } from "./StepList.tsx";
import { TaskBrief } from "./TaskBrief.tsx";
import { TaskEdits } from "./TaskEdits.tsx";
import { useTaskTexts } from "./taskTexts.ts";
import { BegunThread, TopicLink } from "./ThreadLink.tsx";
import { SeenPane, TrialBox, type Seen } from "./Trials.tsx";
import { describeStart } from "./triggerTexts.ts";
import { forget } from "./unfinished.ts";
import { UsageLine } from "./UsageLine.tsx";
import { useLooks } from "./looks.ts";
import { diagramPartsOf, receiverOf, useAbout, type About } from "./useAbout.ts";
import { useAlike } from "./useAlike.ts";
import type { Board } from "./useBoard.ts";
import { useCaughtUp } from "./useCaughtUp.ts";
import { emptyOverview, type Overview } from "./useOverview.ts";
import { useFormer } from "./useFormer.ts";
import { useShortcut } from "./useShortcut.ts";
import { usePointed } from "./usePointed.ts";
import { useKeptState } from "./useWayBack.ts";
import { useWritten } from "./useWritten.ts";
import { VerifiedCount } from "./VerifiedCount.tsx";

/**
 * What the automatic mode has checked, the browser, the changes to code, a page as it was when an expert
 * tried something, a condition, a file, or a page of the app
 */
type Beside =
  | "checks"
  | "browser"
  | "changes"
  | { seen: Seen }
  | { condition: string }
  | { file: OpenFile }
  | { page: OpenPage };

const pageIn = (beside: Beside | null | undefined) =>
  beside && typeof beside === "object" && "page" in beside ? beside.page : undefined;

/** The conversations that the user has begun in this window, until they are on the screen */
const begunHere = new Set<string>();

export type TalkProps = {
  /** The open conversation, or null for a new one */
  chatId: string | null;
  /** Who the conversation is with. tsukibito if null */
  expertId: string | null;
  /** Whether the page has a pane of its own. If not, the keys for it are for what stands beside the conversation */
  hasPane?: boolean;
  /** The start of a message for the user to finish */
  draft?: string;
  /** The user's tasks and meetings, for what tsukibito says about them. null until they are loaded */
  board?: Board | null;
  /** Whether it is the ongoing conversation with tsukibito, or what the user writes becomes a part of it */
  isOngoing?: boolean;
  /** Whether the user begins with something else there, and not with a new day */
  isTopic?: boolean;
  /** The project that it belongs to */
  project?: Project;
  /** Shows a result that was saved in the project. Not set outside of projects, whose results are the same everywhere */
  renderFile?: (saved: SavedFile) => ReactNode;
  /** Whether it is a request in the pane beside another conversation, which names it already */
  inPane?: boolean;
  /** The request that is in the pane beside this conversation, and asks its questions there */
  besideId?: string | null;
  /** The results of the project, once they are loaded */
  files?: ProjectFile[];
  /** What stands above the conversation instead of its title */
  heading?: ReactNode;
  /** What the user could add to a message from beside the conversation */
  offer?: Offer;
  /** Gets what adds something to the next message. */
  addRef?: Ref<AddPart>;
  /** Loads the files of the project again. */
  onFiles?: () => Promise<void>;
  overview: Overview;
  models: Models | null;
  settings?: ConfigFile;
  /** What went wrong elsewhere on the page */
  problem: Problem | null;
  onProblem: (problem: Problem | null) => void;
  /** Called with the id of a new conversation before it opens */
  onStart: (chatId: string) => void;
  /** Loads the overview again. */
  onChange: () => Promise<void>;
};

/** A conversation, or the page to start one from */
export function Talk(props: TalkProps) {
  const { chatId, expertId, hasPane = true, draft, board = null, isOngoing = false, isTopic, project } = props;
  const { inPane = false, besideId, files, heading } = props;
  const { overview, models, settings, problem, onProblem, onStart, onChange } = props;
  const { chats, experts, triggers } = overview;
  const texts = useTexts();
  const language = useLanguage();
  const people = usePeople();
  const go = useGo();
  const [chat, dispatch] = useReducer(applyChatEvent, emptyChat);
  const report = (error: unknown) => onProblem(toProblem(error));
  const summary = chats.find(({ id }) => id === chatId);
  const former = useFormer(isOngoing ? chats : [], chatId, report);
  const before = useMemo(() => [...former.messages, ...chat.before], [former.messages, chat.before]);
  /** Everything of the thread or the ongoing conversation, whoever was in charge of it */
  const messages = useMemo(() => withShownLast(withLastOnly([...before, ...chat.messages])), [before, chat.messages]);
  const isOutside = ({ outside }: SavedFile) => outside === true;
  const namesResults = [...messages, ...chat.queue].some(
    ({ saved, results = [] }) => (saved && isOutside(saved)) || results.some(({ files }) => files?.some(isOutside)),
  );
  /** What belongs to no project, if the conversation has any of it */
  const [results, reloadResults] = useProjectFiles(namesResults ? OUTSIDE : null);
  function renderFile(saved: SavedFile): ReactNode {
    const key = `${saved.file}:${saved.version}`;
    if (isOutside(saved)) return <SavedCard key={key} project={OUTSIDE} saved={saved} files={results} onMissing={reloadResults} />;
    // The conversation can have left its project.
    return props.renderFile?.(saved) ?? <GoneFile key={key} file={saved.file} />;
  }
  /** The last of the steps, which the work is at */
  const current = messages.findLast(({ steps }) => steps);
  const [stepList, setStepList] = useState<HTMLElement | null>(null);
  const replyEnds = useMemo(() => findReplies(messages, chatId ?? ""), [messages, chatId]);
  /** A model chosen in this view. Used from the next message on */
  const [picked, setPicked] = useState<string | null>(null);
  /** The same for the effort. null stands for the default of the model */
  const [pickedEffort, setPickedEffort] = useState<Effort | null>();
  /** How many messages were sent in this view */
  const [sent, setSent] = useState(0);
  /**
   * Where the user writes the message, which stays there until it is sent: in the ongoing conversation
   * also when a day ends, and when they go on to another topic.
   */
  const place =
    isOngoing && !draft ? "ongoing" : (chatId ?? project?.id ?? ["new", expertId, draft].filter(Boolean).join(" "));
  const aboutIt = useAbout(place);
  const { about, change, add, takeOut, drop } = aboutIt;
  // The answer of an expert needs a conversation to come to.
  const receiver = chatId ? receiverOf(about) : null;
  /** What stands beside the conversation. Undefined until the user has chosen */
  const [beside, setBeside] = useKeptState<Beside | null | undefined>(`${place} beside`, undefined);
  const { browser } = chat;
  const hasBrowser = window.desktop !== undefined && chatId !== null;
  const showsBrowser = beside === "browser" && hasBrowser;
  const seen = beside && typeof beside === "object" && "seen" in beside ? beside.seen : undefined;
  const conditionId = beside && typeof beside === "object" && "condition" in beside ? beside.condition : undefined;
  const openFile = beside && typeof beside === "object" && "file" in beside ? beside.file : undefined;
  const openPage = pageIn(beside);
  const pointed = usePointed(!!(openFile || openPage));
  /** `hasCovered` is whether it stood over the conversation. */
  function closeOpen(hasCovered: boolean) {
    pointed.close(hasCovered);
    setBeside(null);
  }
  const nameOfPlace = usePlaceNames(overview);
  // Where there is room, whoever hasn't closed it sees at once what the agent opens.
  if (beside === undefined && !inPane && hasBrowser && browser?.tabs.some(({ page }) => page)) setBeside("browser");
  const signIn = chat.approvals.find(({ kind }) => kind === "signIn");
  useEffect(() => {
    if (signIn && hasBrowser) setBeside("browser");
  }, [signIn?.id]);
  /** The same whenever they send it from the note that they have just written */
  const [sendOn, setSendOn] = useState<object | null>(null);
  /** The note that the user wants to see among the changes */
  const [sought, setSought] = useState<{ note: string } | null>(null);
  /** Set anew whenever the user has said what the message is about, and goes on in the text */
  const [aim, setAim] = useState<{ proposal?: string } | null>(null);

  const written = useWritten(chat.changes);
  const hasChanges = !!chat.changes?.length;
  /** Whether the user has opened the changes to go through them with the keys */
  const [entersAtOnce, setEntersAtOnce] = useState(false);
  function openChanges(entersAtOnce: boolean) {
    setBeside("changes");
    setEntersAtOnce(entersAtOnce);
  }
  // Once they are open, it is theirs.
  useShortcut("changes", hasChanges && beside !== "changes" ? () => openChanges(true) : null);

  /** What a model took for an answer to a question, and what for. The user sees that until they write again */
  const [understood, setUnderstood] = useState<{ text: string; decision: Decision; asker?: string } | null>(null);
  /** What became of the last words about diagrams. The same goes for it */
  const [corrected, setCorrected] = useState<Corrected | null>(null);
  const correcting = useRef<AbortController>(null);
  const { remember } = useLooks();
  useEffect(() => () => correcting.current?.abort(), []);
  /** Whether the app tries first to do itself what the message says */
  const corrects = project !== undefined && !about.said && diagramPartsOf(about) !== null;
  const hasNotes = about.parts.some(({ note }) => note);
  const alike = useAlike(project?.id, files, chats, about.parts);
  /** What stood beside the conversation last */
  const [lastBeside, setLastBeside] = useState<Beside>("changes");
  if (beside && beside !== lastBeside) setLastBeside(beside);
  function toggleBeside() {
    // Whoever was in it goes on in the message.
    if (document.activeElement?.closest(".beside")) setAim({});
    setBeside(beside ? null : lastBeside);
    setEntersAtOnce(false);
  }
  const isToggled = !hasPane && (!!beside || lastBeside !== "changes" || hasChanges);
  useShortcut("pane", isToggled ? toggleBeside : null);

  function reply(said: Said) {
    change({ said, direct: true });
    setAim({});
  }

  /** Puts what is attached here into the project. */
  async function keep(name: string): Promise<string | null> {
    try {
      const { file } = await keepAttached(project!.id, chatId!, name);
      return projectLink(project!.id, "files", file);
    } catch (error) {
      report(error);
      return null;
    }
  }

  function addPart(part: Part | null, proposal?: string) {
    if (part) add(part);
    setAim({ proposal });
  }
  useImperativeHandle(props.addRef, () => addPart, [place]);

  useEffect(() => {
    if (!chatId) return;
    return watchChat(chatId, dispatch, () => onProblem({ code: "chat-not-found" }));
  }, [chatId]);

  // Shows at once that an expert has been asked or has answered.
  useEffect(() => void onChange().catch(() => {}), [chatId, chat.running, chat.activity, chat.queue]);

  const show = ({ thing, others }: Shown) =>
    setBeside((beside) => {
      const { link, before = [] } = pageIn(beside) ?? {};
      const isNew = link !== undefined && link !== thing.link;
      return { page: { link: thing.link, found: [thing, ...others], before: isNew ? [...before, link] : before } };
    });

  /** What belongs to no project opens beside the conversation that names it. */
  function follow(event: MouseEvent) {
    // What is itself beside another conversation opens there.
    const link = inPane ? null : takePressed(event, `a[href^="${resultsLink}/"]`);
    if (link !== null) show({ thing: { link, kind: "file", title: "" }, others: [], opens: true });
  }

  // What was shown before stays closed, except in a conversation that the user has just begun.
  const known = useRef<Set<string>>(null);
  useEffect(() => {
    if (!chatId || chat === emptyChat) return;
    const all = chat.messages.filter(({ shown }) => shown);
    const isBegun = begunHere.delete(chatId);
    known.current ??= new Set(isBegun ? [] : all.map(({ id }) => id));
    const news = all.filter(({ id }) => !known.current!.has(id));
    for (const { id, shown } of news) {
      known.current.add(id);
      if (shown!.opens) show(shown!);
    }
  }, [chatId, chat.messages]);

  const conditionList = chat.conditions.find(({ conditions }) => conditions.some(({ id }) => id === conditionId));
  const condition = conditionList?.conditions.find((each) => each.id === conditionId && isWanted(each));
  const { blocked } = summary?.inquiry ?? {};
  const canChange = ({ over }: ConditionList) => !over && request !== undefined && request.state !== "done";
  /** Says why it hasn't, if it hasn't */
  const succeeds = (change: Promise<void>) =>
    change.then(
      () => true,
      (error: unknown) => {
        report(error);
        return false;
      },
    );

  const hasCaughtUp = useCaughtUp(messages, onChange, report);

  /** Whether the app knows where a message goes. Without the overview it would begin something new. */
  const isPlaced = chatId !== null || overview !== emptyOverview;
  const isLoaded = overview !== emptyOverview && (!chatId || chat !== emptyChat) && !former.isLoading;
  const request = summary?.request;
  const person = people(request?.review ? REVIEWER : expertId);
  const expert = experts.find(({ id }) => id === expertId);

  const options = (models?.options ?? []).filter(
    ({ id }) => !chat.model || canSwitch(chat.model, id),
  );
  const usual = {
    model: expert ? (expert.usual.model ?? project?.model) : project?.managerModel,
    effort: expert ? (expert.usual.effort ?? project?.effort) : project?.managerEffort,
  };
  const wanted = picked ?? chat.model ?? usual.model;
  const { id: model, efforts = [] } = options.find(({ id }) => id === wanted) ?? options[0] ?? {};
  const currentEffort = chat.model ? chat.effort : (usual.effort ?? settings?.defaultEffort);
  const effort = closestEffort(pickedEffort === undefined ? currentEffort : pickedEffort, efforts);

  /** Does something that has a reply, or lets one go on. Returns whether it has worked. */
  async function act(action: () => Promise<void>): Promise<boolean> {
    onProblem(null);
    try {
      await action();
      setSent((count) => count + 1);
      await onChange();
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  }

  /** The user has looked themselves whether a condition holds. The next one that is still open follows. */
  async function noteSeen(id: string, seen: { holds: boolean; said: string }): Promise<boolean> {
    const text = texts.conditions.look.answer(seen.holds, seen.said);
    const isSaved = await act(() => noteLook(chatId!, id, { ...seen, text }));
    const next = blocked?.conditions.find((each) => each.id !== id);
    if (isSaved && next) setBeside({ condition: next.id });
    return isSaved;
  }

  /** Sends what the user has written: to an expert if it is about their work, or else to this conversation. */
  async function submit(text: string, files: File[], asked?: string): Promise<boolean> {
    const { said, parts } = about;
    setUnderstood(null);
    setCorrected(null);
    if (simple && simple.approval.id === asked && !said && parts.length + files.length === 0) {
      const { approval, chatId, from } = simple;
      const answer = readYesNo(text);
      if (answer !== null) return act(() => answerApproval(chatId!, approval.id, answer ? plainYes(approval) : "deny"));
      if (mayAnswer(text)) {
        let more = true;
        const isRead = await act(async () => {
          const consent = await answerInWords(chatId!, approval.id, { text, offersAll: offersAll(approval, texts) });
          const isKnown = isPassedOn(consent);
          if (consent.decision) setUnderstood({ text, decision: consent.decision, asker: isKnown ? from.name : undefined });
          more = consent.more && !isKnown;
        });
        if (!isRead || !more) return isRead;
      }
    }
    if (corrects && files.length === 0) {
      const isDone = await correct(text);
      if (isDone !== null) return isDone;
    }
    return pass(text, files, about);
  }

  /** Sends it to whoever can answer. */
  async function pass(text: string, files: File[], about: About): Promise<boolean> {
    const { said, parts, direct } = about;
    const receiver = chatId ? receiverOf(about) : null;
    const isStraight = receiver !== null && direct;
    // An expert who gets an answer straight doesn't know what is open here.
    const all = [...(isStraight ? [] : pointed.added), ...parts.map(toAddedPart)];
    const message = {
      text,
      quote: said ? toQuote(said, direct) : undefined,
      parts: all.length > 0 ? all : undefined,
    };
    const isSent = isStraight
      ? await act(() => replyTo(receiver.request, chatId!, message, files))
      : await send(message, files);
    if (isSent) {
      drop(about);
      pointed.drop();
    }
    return isSent;
  }

  /** Has a small model change diagrams. Returns whether that has worked, or null if somebody has to do it who knows more. */
  async function correct(text: string): Promise<boolean | null> {
    if (!model) return false;
    onProblem(null);
    setCorrected({ text, about, correction: null });
    const { signal } = (correcting.current = new AbortController());
    try {
      const wish = { text, parts: diagramPartsOf(about)!, model, ...(chatId && { chat: chatId }) };
      const correction = await correctDiagrams(project!.id, wish, signal);
      if (!correction) {
        setCorrected(null);
        return null;
      }
      drop(about);
      const forget = (correction.always && (await remember(correction.always).catch(report))) || undefined;
      setCorrected({ text, about, correction, forget });
      await props.onFiles?.();
      return true;
    } catch (error) {
      setCorrected(null);
      // Whoever has gone still has the words in the message field.
      if (!signal.aborted) report(error);
      return false;
    }
  }

  async function undo(corrected: Corrected) {
    onProblem(null);
    try {
      await undoCorrection(project!.id, corrected.correction!);
      await corrected.forget?.();
      setCorrected({ ...corrected, isUndone: true });
      await props.onFiles?.();
    } catch (error) {
      report(error);
    }
  }

  /** Returns whether the message was sent. Creates the conversation if there is none yet. */
  async function send(message: Reply, files: File[]): Promise<boolean> {
    if (!model) return false;
    onProblem(null);
    try {
      const begun = chatId ?? (await createChat(model, expert?.id, project?.id));
      const id = await sendMessage(begun, message, model, effort, files);
      if (chatId) {
        setSent((count) => count + 1);
        chooseUsual();
      }
      if (id !== chatId) {
        begunHere.add(id);
        onStart(id);
        go(isOngoing ? homeLink : chatLink(id));
      }
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  }

  /** What was chosen counts for the message that has just been sent. The conversation keeps it. */
  function chooseUsual() {
    setPicked(null);
    setPickedEffort(undefined);
  }

  /** Puts someone else in charge of this thread. */
  async function passOn(expert: string | null) {
    onProblem(null);
    try {
      const id = await changeLead(chatId!, expert);
      await onChange();
      go(chatLink(id));
    } catch (error) {
      report(error);
    }
  }

  async function remove() {
    try {
      await deleteChat(chatId!);
      forget(chatId!);
      if (isOngoing) {
        forget("ongoing");
        go(homeLink);
      } else if (project) go(projectLink(project.id, inPane ? "requests" : "new"));
      else if (expertId) go(expertLink(expertId, "requests"));
      else go(pageLink(request?.review ? "reviews" : "requests"));
      await onChange();
    } catch (error) {
      report(error);
    }
  }

  /** What a reply has read and changed of the knowledge of experts, once it is complete */
  function renderNotes(key: ReplyKey, isBelow = false): ReactNode {
    const from = chats.find(({ id }) => id === key.chat);
    const notes = from?.notes?.find(({ reply }) => reply === key.reply);
    if (!notes) return null;
    // A part has no place of its own in the list of threads.
    const thread = threads.get(from!.request?.helps ?? "") ?? from;
    const line = (
      <NotesLine
        notes={notes}
        linkTo={(note) => noteLink(note, thread)}
        onForget={() => void act(() => forgetNotes(key))}
      />
    );
    return isBelow ? line : (
      <div className="line">
        <span />
        {line}
      </div>
    );
  }

  /** What a complete reply has used, if the user wants to see that */
  function renderUsage(key: ReplyKey): ReactNode {
    return settings?.appearance?.replyUsage && <ReplyUsage {...key} onError={report} />;
  }

  /** What whoever is in charge here has asked others, and what came of it, by the id of the call */
  const answers = request ? matchAnswers([...messages, ...chat.queue], findAsked) : new Map<string, RequestResult>();

  function findAsked({ id, requestId }: Message): ChatSummary | undefined {
    return chats.find((chat) => (requestId && isMeant(chat.id, requestId)) || chat.request?.askedBy?.callId === id);
  }

  const threads = new Map(threadsOf(chats).map((thread) => [thread.id, thread]));
  const linkToNamed = useCallback(
    (chat: string, file: NamedFile) => {
      if (file.kind === "beside") return undefined;
      if (file.kind === "project") return projectLink(file.project, "files", file.file);
      if (file.kind === "given") return givenLink(file.project, file.path);
      const from = chats.find(({ id }) => id === chat);
      return noteLink(file, chats.find(({ id }) => id === from?.request?.helps) ?? from);
    },
    [chats],
  );
  const named = useNamedFiles({
    chat: chatId ?? "",
    // Somebody can have written them since.
    stamp: `${chat.running} ${(files ?? results)?.map(({ file, version }) => `${file} ${version}`).join("\n") ?? ""}`,
    linkTo: linkToNamed,
    open: openFile,
    onOpen: useCallback((file) => setBeside({ file }), []),
  });
  const linked = (thread: ChatSummary) => ({ thread, project, files, isOpen: thread.id === besideId });

  /** Names the thread that something comes from. Within a thread, everything is about the same one. */
  function topicOf(asked: ChatSummary | undefined): ReactNode {
    const thread = threads.get(asked?.request?.helps ?? asked?.id ?? "");
    return request || !thread ? undefined : <TopicLink {...linked(thread)} />;
  }

  function renderResult(result: RequestResult) {
    // It stands where the question is.
    return [...answers.values()].includes(result) ? null : renderAnswer(result);
  }

  function renderAnswer(result: RequestResult) {
    const { id, title, state, text, problem, files = [], replies = [], reply = 0 } = result;
    const asked = chats.find((chat) => chat.id === id);
    const { waiting, failed } = texts.chats.results;
    // Whoever has just got an answer sees by themselves whether it asks something back.
    const isAsking = state === "waiting" && replies.length === 0;
    const note = problem ? `${failed} ${explain(texts, problem)}` : isAsking && waiting;
    return (
      <>
        {replies.map((message, index) => (
          <OwnMessage key={index} message={message} />
        ))}
        <Line
          person={people(workerOn(asked?.request))}
          topic={asked ? topicOf(asked) : <p className="topic-link">{title}</p>}
          said={asked && text ? text : undefined}
          request={id}
        >
          {note && <p className="dim">{note}</p>}
          <div className="message assistant">
            <ReplyText text={text} writing={false} chat={id} />
          </div>
          {files.length > 0 && <div className="file-cards">{files.map(renderFile)}</div>}
          {renderNotes({ chat: id, reply }, true)}
          {renderUsage({ chat: id, reply })}
        </Line>
      </>
    );
  }

  /** Shows a request made to an expert in this conversation with its progress. */
  function renderRequest(message: Message) {
    const { id, text, order } = message;
    const asked = findAsked(message);
    if (!asked?.request) return <span className="chat-chip">{text}</span>;
    if (project && !request) return <BegunThread {...linked(threads.get(asked.id) ?? asked)} />;
    const worker = people(workerOn(asked.request));
    const chip = <ChatChip chat={{ ...asked, title: text }} />;
    const progress = describeProgress(asked, worker.name, overview.projects, texts);
    const answer = answers.get(id);
    if (!request) {
      const place = overview.projects.find(({ id }) => id === asked.project)?.name;
      return (
        <p>
          {chip} {place && <span className="dim">{place} · </span>}
          {progress}
        </p>
      );
    }
    return (
      <CallView person={worker} title={chip} order={order}>
        {answer ? renderAnswer(answer) : <p className="dim">{progress}</p>}
      </CallView>
    );
  }

  /** The thread that this conversation is a part of */
  const helped = chats.find(({ id }) => id === request?.helps);
  /** Whoever had this request begun */
  const requester = people(workerOn(chats.find(({ id }) => id === request?.askedBy?.chatId)?.request));
  /** The conversations of the SDK that are on the screen as one */
  const shown = new Set([chatId, ...before.flatMap(({ by }) => (isOngoing && by ? by.request : []))]);
  function isAskedHere(asked: ChatSummary): boolean {
    const asker = asked.request?.askedBy?.chatId;
    if (!chatId || !asker) return false;
    // What is open stays on the screen, on whatever day it was asked.
    return shown.has(asker) || (isOngoing && isOpen(asked) && chats.some(({ id, part }) => id === asker && part));
  }
  const isPartOf = ({ request }: ChatSummary) => chats.some((chat) => chat.id === request?.helps && isAskedHere(chat));
  /** The requests that were made in this conversation, with their parts, and don't ask beside it */
  const askedHere = chats
    .filter((chat) => isAskedHere(chat) || isPartOf(chat))
    .filter(({ id, request }) => !besideId || ![id, request!.helps].includes(besideId))
    .toSorted((a, b) => a.startedAt.localeCompare(b.startedAt));
  /** Questions of this conversation, and of the experts that were asked in it */
  const approvals = [
    ...chat.approvals.map((approval) => ({ approval, chatId, from: person })),
    ...askedHere.flatMap(({ id, request }) =>
      request!.approvals.map((approval) => ({
        approval,
        chatId: id,
        from: people(workerOn(request)),
      })),
    ),
  ];
  /** The question that words can answer. Not set if it could also answer something else */
  const simple = approvals.length === 1 && !isAskedOtherwise() ? approvals[0] : undefined;
  function isAskedOtherwise(): boolean {
    const isWaiting = askedHere.some(({ request, inquiry }) => inquiry || (request!.state === "waiting" && request!.approvals.length === 0));
    if (summary?.inquiry || isWaiting) return true;
    // A reply that is held up by its own question can't have asked anything else.
    if (chat.approvals.length > 0) return false;
    const said = [...messages, ...chat.queue].flatMap(({ role, text, results = [] }) => {
      return role === "assistant" ? [text] : results.map(({ text }) => text);
    });
    return /[?？]\s*$/.test(said.at(-1) ?? "");
  }
  const { passed, stopped, open, offer } = chat.judged;
  /** What was stopped here and is still needed, and the same of the experts that were asked here */
  const stops: { id: string; steps: StoppedStep[]; from: Person }[] = [
    { id: chatId!, steps: chat.running ? [] : open, from: person },
    ...askedHere.map(({ id, request }) => ({
      id,
      steps: request!.stoppedSteps ?? [],
      from: people(workerOn(request)),
    })),
  ].filter(({ steps }) => steps.length > 0);
  function allow(id: string, ids: string[]) {
    const asker = id === chatId ? undefined : chatId!;
    void act(() => allowStopped(id, ids, texts.checks.goAhead(ids.length), asker));
  }

  /** Those with choices. `request` is that of the expert who asks, if it isn't this conversation */
  const allInquiries: { inquiry: Inquiry; request: string | null; from: Person }[] = [
    ...(summary?.inquiry ? [{ inquiry: summary.inquiry, request: null, from: person }] : []),
    ...askedHere.flatMap(({ id, request, inquiry }) =>
      inquiry ? { inquiry, request: id, from: people(workerOn(request)) } : [],
    ),
  ];
  const { brief } = messages.findLast(({ brief }) => brief) ?? {};
  const inquiries = allInquiries.filter(({ inquiry }) => !brief || !asksInBrief(brief, inquiry.id));
  /** What experts are still to answer that the user has told them here */
  const unanswered = chats.filter(({ id, request }) => {
    const { replies } = request ?? {};
    return chatId && replies?.chatId === chatId && !hasAnswered(id, replies.at);
  });

  /** The answer arrives here before the list of conversations, which loads now and then, knows of it. */
  function hasAnswered(id: string, at: string): boolean {
    const results = chat.queue.flatMap(({ results = [] }) => results);
    return results.some((result) => result.id === id && result.replies && result.at! >= at);
  }

  function renderInquiry({ inquiry, request, from }: (typeof inquiries)[number]) {
    const asker = request ?? chatId!;
    const { id, blocked } = inquiry;
    const place = `${asker} inquiry ${id}`;
    const answer = (answers: string[], way?: Way) =>
      void act(() => answerInquiry(asker, id, answers, request ? chatId! : undefined, way));
    const onAsk = (text: string) => reply({ text, name: from.name, request });
    const onClose = () => void act(() => closeInquiry(asker, id));
    return (
      <Line person={from} topic={topicOf(chats.find(({ id }) => id === request))}>
        {blocked ? (
          <BlockedCard
            {...{ place, blocked, onAsk, onClose }}
            onAnswer={(text, way) => answer([text], way)}
            look={request ? { href: chatLink(request) } : { onOpen: (condition) => setBeside({ condition }) }}
          />
        ) : (
          <InquiryCard {...{ place, inquiry, onAsk, onClose }} onAnswer={(answers) => answer(answers)} />
        )}
      </Line>
    );
  }

  function renderUnanswered(asked: ChatSummary) {
    const { request } = asked;
    const worker = people(workerOn(request));
    return (
      <>
        {request!.replies!.sent.map((reply, index) => (
          <OwnMessage key={index} message={reply} />
        ))}
        <Line person={worker} topic={topicOf(asked)}>
          <p className="dim">{describeProgress(asked, worker.name, overview.projects, texts)}</p>
        </Line>
      </>
    );
  }

  /** The requests whose pull requests the user can decide about. In a paused project the app leaves them alone. */
  const free = [...(summary ? [summary] : []), ...askedHere].filter(({ request, inquiry }) => {
    const isFree = request && ["waiting", "done"].includes(request.state) && request.approvals.length === 0;
    return isFree && !inquiry && (!project || project.state === "active");
  });
  const fixes = free
    .map((asked) => ({ asked, needy: asked.request!.pullRequests.filter(({ needsWork }) => needsWork) }))
    .filter(({ needy }) => needy.length > 0);
  /** Pull requests that the user can have merged now, or has */
  const merges: { pullRequest: PullRequest; asked: ChatSummary }[] = free.flatMap((asked) =>
    asked
      .request!.pullRequests.filter(({ needsWork }) => !needsWork)
      .filter(({ merge }) => merge.commit || (merge.done && asked.id !== chatId))
      .map((pullRequest) => ({ pullRequest, asked })),
  );

  const offers = merges.filter(({ pullRequest: { merge } }) => merge.commit && !merge.waitsFor);

  function renderMerge({ pullRequest, asked }: (typeof merges)[number]) {
    const { url, repository, number, merge } = pullRequest;
    const from = people(workerOn(asked.request));
    if (merge.done) {
      return <p className="event">{texts.merge.done(texts.review.name(repository, number))}</p>;
    }
    return (
      <Line person={from} topic={topicOf(asked)}>
        <MergeCard
          place={`${asked.id} merge ${url}`}
          pullRequest={pullRequest}
          ready={asked.id !== chatId || model !== undefined}
          onDecide={(decision) => void act(() => decideMerge(asked.id, url, merge.commit!, decision))}
          onAnswer={(question, answer) => tell(asked, question, answer)}
        />
      </Line>
    );
  }

  function renderFix({ needy, asked }: (typeof fixes)[number]) {
    const from = people(workerOn(asked.request));
    return (
      <Line person={from} topic={topicOf(asked)}>
        <FixCard
          place={`${asked.id} fix`}
          pullRequests={needy}
          name={from.name}
          ready={asked.id !== chatId || model !== undefined}
          onFix={() => void fixPullRequests(asked)}
          onAnswer={(question, answer) => tell(asked, question, answer)}
          onLeave={() => void act(() => leave(asked.id, needy))}
        />
      </Line>
    );
  }

  /** Answers a card about pull requests in the user's own words. */
  function tell({ id, request }: ChatSummary, question: string, text: string): Promise<boolean> {
    const said = { text: question, name: people(workerOn(request)).name, request: id };
    const answer = { text, quote: toQuote(said, true) };
    return id === chatId ? send(answer, []) : act(() => replyTo(id, chatId!, answer, []));
  }

  /** Has the expert go on with what checks and people say about its pull requests. */
  async function fixPullRequests({ id }: ChatSummary): Promise<void> {
    if (id !== chatId) await act(() => passFeedback(id, { from: chatId! }));
    else if (await act(() => passFeedback(id, { model: model!, effort }))) chooseUsual();
  }

  async function leave(id: string, pullRequests: PullRequest[]): Promise<void> {
    for (const { url, merge } of pullRequests) await decideMerge(id, url, merge.commit!, "leave");
  }

  /** Below the last result of the request that it comes from */
  function placeOf(asked: ChatSummary): Pick<Placed, "after" | "at"> {
    const has = ({ results = [] }: Message) => results.some(({ id }) => id === asked.id);
    const held = chat.queue.findLast(has)?.results?.findLast(({ id }) => id === asked.id);
    const index = held ? -1 : messages.findLastIndex(has);
    if (index < 0) return { at: held?.at ?? asked.updatedAt };
    return { after: messages.slice(0, index).filter(({ role }) => role === "user").length, at: "" };
  }

  const earlier = before.filter(({ role }) => role === "user").length;
  const placed: Placed[] = [
    ...inquiries.map((asked) => {
      const { id, after: { [chatId!]: after }, askedAt } = asked.inquiry;
      return { id, after: after === undefined ? after : earlier + after, at: askedAt, content: renderInquiry(asked) };
    }),
    ...unanswered.map((asked) => ({
      id: asked.id,
      at: asked.request!.replies!.at,
      content: renderUnanswered(asked),
    })),
    ...fixes.map(({ needy, asked }) => ({
      id: needy[0]!.url,
      ...placeOf(asked),
      content: renderFix({ needy, asked }),
    })),
    ...merges.map(({ pullRequest, asked }) => ({
      id: pullRequest.url,
      ...placeOf(asked),
      content: renderMerge({ pullRequest, asked }),
    })),
  ];

  /** What this thread has made, or this part of one */
  const made = (threads.get(chatId ?? "")?.request ?? request)?.pullRequests ?? [];

  function placeholder() {
    if (hasNotes) return texts.notes.more;
    if (about.said) {
      const { name, isFormer } = about.said;
      return texts.replies.replyTo(isFormer ? person.name : about.direct ? name : people().name);
    }
    if (receiver && about.direct) return texts.composer.askExpert(receiver.name);
    if (simple) return texts.composer.yesOrNo;
    if (request?.review) return texts.review.ask;
    if (expertId) return texts.composer.askExpert(person.name);
    return project && !inPane ? texts.project.ask(project.name) : texts.composer.askManager;
  }

  /** What the user has written here, newest first */
  function saidHere(): string[] {
    const isAsked = Boolean(request?.askedBy || request?.trigger);
    const waiting = unanswered.flatMap(({ request }) => request!.replies!.sent.map(({ text }) => text));
    return [...saidIn(chat.queue, false), ...waiting.reverse(), ...saidIn(messages, isAsked)];
  }

  /** Those that the user has begun in the same project, or else with the same expert, newest first */
  function chatsLikeThis(): string[] {
    const worker = request ? workerOn(request) : expertId;
    return chats
      .filter(({ id, request, project: other }) => {
        const isOwn = !request?.askedBy && !request?.trigger;
        return !shown.has(id) && isOwn && other === project?.id && (project || workerOn(request) === worker);
      })
      .map(({ id }) => id);
  }

  function describeOpening() {
    if (request?.askedBy) return requester;
    if (!request?.trigger) return null;
    const trigger = triggers.triggers.find(({ id }) => id === request.trigger);
    const start = trigger && describeStart(trigger, texts, language);
    return { event: [texts.chats.startedByItself, start].filter(Boolean).join(": ") };
  }

  /** Who can take over this thread */
  const others = [people(), ...(project ? expertsIn(project, experts).map(({ id }) => people(id)) : [])].filter(
    ({ id }) => id !== person.id,
  );

  function newLink(): Link | undefined {
    // A request is made in the conversation of the project.
    if (inPane) return undefined;
    if (project) return { label: texts.chats[request ? "newRequest" : "new"], href: projectLink(project.id, "new") };
    if (expertId) return { label: texts.chats.newRequest, href: expertLink(expertId) };
    if (!summary?.part?.isCurrent) return { label: texts.chats.ongoing, href: homeLink };
    // The reply ends in the topic in which it has begun.
    return chat.running ? undefined : { label: texts.chats.newTopic, href: pageLink("new-topic") };
  }

  async function move(target: string | null) {
    try {
      await moveChat(chatId!, target);
      if (target) go(chatLink(chatId!));
      await onChange();
    } catch (error) {
      report(error);
    }
  }

  const nameReceiver = (about: About) => (about.direct && chatId && receiverOf(about)?.name) || people(null).name;

  const receiverLine = receiver && (
    <Receiver
      name={receiver.name}
      direct={about.direct}
      corrects={corrects}
      onChange={(direct) => {
        change({ direct });
        setAim({});
      }}
    />
  );

  const noExperts = experts.length === 0 && overview !== emptyOverview && (
    <p>
      {texts.home.noExperts} <a href={pageLink("new-expert")}>{texts.sidebar.newExpert}</a>
    </p>
  );
  const actions = { onChange, onError: report };
  const proposals = isOngoing
    ? [
        ...overview.improvements.map((one) => <ImprovementCard key={one.id} improvement={one} {...actions} />),
        ...overview.checkups.map((one) => <CheckupCard key={one.place} checkup={one} {...actions} />),
      ]
    : [];
  const start = {
    person,
    chats: project ? [] : overview.current,
    projects: overview.projects,
    proposals: proposals.length,
    greeting: project ? texts.project.greeting(project.goal || project.name) : expert?.description,
    children: (
      <>
        {noExperts}
        {isOngoing && board && <TaskBrief board={board} />}
        {proposals}
      </>
    ),
  };

  function renderBrief(brief: Brief, more?: ReactNode, proposals?: ReactNode[]) {
    return (
      <BriefView
        brief={brief}
        proposals={proposals}
        chatId={chatId}
        overview={overview}
        board={board}
        onAsk={reply}
        onChange={onChange}
        onError={report}
      >
        {more}
      </BriefView>
    );
  }

  /** How a conversation begins. Another topic of the same day begins with how things stand by then. */
  function renderStart() {
    if (!isOngoing || isTopic || draft) return <StartLine {...start} />;
    return board && renderBrief(briefOf(board, overview), noExperts, proposals);
  }

  const claudeIsOff = chat.model && providerOf(chat.model) === "claude" && !settings?.claude?.enabled;
  const working = chat.running && chat.approvals.length === 0;
  const error = problem ? explain(texts, problem) : chat.resumesAt ? null : chat.error;
  const requestError = request?.problem ? explain(texts, request.problem) : null;
  const missing = expert?.folders.filter(({ path }) => !path).map(({ name }) => name) ?? [];
  const notices: { text: string; link?: ReactNode; error?: boolean }[] = [
    ...(models && options.length === 0
      ? [
          {
            text: claudeIsOff ? explain(texts, { code: "claude-off" }) : texts.home.noModels,
            link: <a href={settingsLink}>{texts.home.openSettings}</a>,
          },
        ]
      : []),
    ...(models?.problems ?? []).map((problem) => ({ text: explain(texts, problem) })),
    ...Object.entries(chat.brokenServers).map(([name, reason]) => ({
      text: texts.home.serverProblem(name, explain(texts, reason)),
    })),
    ...(expert?.problem
      ? [{ text: texts.expert.problem(explain(texts, expert.problem)), error: true }]
      : []),
    ...(expert && missing.length > 0
      ? [
          {
            text: texts.expert.foldersMissing(missing.join(", ")),
            link: <a href={expertLink(expert.id, "settings")}>{texts.home.openSettings}</a>,
          },
        ]
      : []),
    ...(project?.problem && !inPane
      ? [{ text: texts.project.problem(explain(texts, project.problem)), error: true }]
      : []),
    // Automatic work that has failed has the same reason in both.
    ...[...new Set([requestError, error])].flatMap((text) => (text ? { text, error: true } : [])),
  ];

  return (
    <ReplyContext value={reply}>
      {!summary && heading && (
        <div className="topic">
          <div>{heading}</div>
        </div>
      )}
      {summary && (
        <TopicLine
          chat={summary}
          name={summary.title}
          inPane={inPane}
          thread={helped}
          requester={requester}
          heading={summary.part ? <PartName day={summary.part.day} /> : heading}
          newLink={newLink()}
          task={overview.tasks?.tasks.find(({ help }) => help?.request === summary.id)}
          projects={overview.projects}
          others={others}
          onLead={(expert) => void passOn(expert)}
          onMove={(target) => void move(target)}
          canFinish={!!request && canFinish(request) && !chat.running}
          onFinish={() => void finishRequest(summary.id).then(onChange).catch(report)}
          onDelete={() => void remove()}
        />
      )}
      {chatId || former.messages.length > 0 ? (
        <Messages
          place={place}
          named={named}
          onFollow={follow}
          inPane={inPane}
          messages={messages}
          person={person}
          running={working}
          activity={working ? describeActivity(chat.activity, texts) : null}
          opening={describeOpening()}
          renderRequest={renderRequest}
          renderResult={renderResult}
          renderFile={renderFile}
          renderOpened={({ role, text }) => (
            <BrowserLine
              open={role === "webApp" ? { webApp: text } : { site: text }}
              browser={browser}
              onOpen={hasBrowser && !showsBrowser ? () => setBeside("browser") : undefined}
            />
          )}
          renderTrials={(trials) => <TrialBox trials={trials} shown={seen} onShow={(seen) => setBeside({ seen })} />}
          renderSteps={({ id, steps }) => {
            const isCurrent = id === current?.id;
            const state = (isCurrent && request?.state) || "queued";
            return <StepBox steps={steps!} state={state} ref={isCurrent ? setStepList : undefined} />;
          }}
          renderConditions={(id) => {
            const list = chat.conditions.find((each) => each.id === id);
            if (!list) return null;
            return (
              <ConditionBox
                list={list}
                chatId={chatId!}
                name={person.name}
                running={chat.running}
                shown={conditionId}
                onShow={(condition) => setBeside({ condition })}
                onAdd={canChange(list) ? (what) => succeeds(addCondition(chatId!, what)) : undefined}
              />
            );
          }}
          renderEdits={({ id, edits }) => (
            <TaskEdits
              edits={edits!}
              tasks={hasCaughtUp(id) ? overview.tasks?.tasks : undefined}
              onChange={onChange}
              onError={report}
            />
          )}
          renderAppEdits={({ id, appEdits, appActions }) => (
            <AppEdits
              edits={appEdits!}
              actions={appActions!}
              overview={overview}
              settings={hasCaughtUp(id) ? settings : undefined}
              models={models?.options}
              onChange={onChange}
              onError={report}
            />
          )}
          renderShown={({ shown }) => {
            const { thing } = shown!;
            return (
              <ShownCard
                thing={thing}
                name={thing.title || nameOfPlace(readPlace(thing.link))}
                isOpen={openPage?.link === thing.link}
                onOpen={() => show(shown!)}
              />
            );
          }}
          renderBrief={renderBrief}
          renderNotes={({ id }) => {
            const isComplete = !chat.running || id !== messages.at(-1)?.id;
            const key = replyEnds.get(id);
            if (!isComplete || !key) return null;
            return (
              <>
                {renderNotes(key)}
                {renderUsage(key)}
              </>
            );
          }}
          queue={chat.queue}
          queueNote={
            chat.running
              ? texts.chats.afterReply
              : describeWait(person.name, project, chat.resumesAt !== null, texts)
          }
          onKeep={project && chatId ? keep : undefined}
          onTakeBack={({ id }) => void takeBackMessage(chatId!, id).then(onChange).catch(report)}
          sent={sent}
          placed={placed}
          onEarlier={former.more}
          questions={approvals.length + inquiries.length + fixes.length + offers.length}
        >
          {approvals.map(({ approval, chatId, from }) => (
            <Line
              key={approval.id}
              person={from}
              topic={topicOf(askedHere.find(({ id }) => id === chatId))}
              goesOn={from.id === person.id && isSpeaking(messages)}
            >
              <ApprovalCard
                approval={approval}
                chatId={chatId!}
                shown={conditionId}
                onCondition={chat.approvals.includes(approval) ? (condition) => setBeside({ condition }) : undefined}
                onAnswer={(decision, said) =>
                  void answerApproval(chatId!, approval.id, decision, said).then(onChange).catch(report)
                }
              />
            </Line>
          ))}
          {stops.map(({ id, steps, from }) => (
            <Line
              key={id}
              person={from}
              topic={topicOf(askedHere.find((asked) => asked.id === id))}
              goesOn={from.id === person.id && isSpeaking(messages)}
            >
              <NotDone steps={steps} onAllow={(ids) => allow(id, ids)} />
            </Line>
          ))}
          {offer && !chat.running && (
            <Line person={people()}>
              <OfferCard offer={offer} onAnswer={(answer) => void answerOffer(chatId!, answer).catch(report)} />
            </Line>
          )}
          {!chatId && (
            <>
              <PartLine day={isTopic ? "" : localDay(new Date())} isNext />
              {isTopic && <p className="event">{texts.chats.newTopicHint}</p>}
              {renderStart()}
            </>
          )}
        </Messages>
      ) : (
        // The days before belong above it.
        isPlaced && (!former.isLoading || problem) ? <StartPage>{renderStart()}</StartPage> : <main />
      )}
      <footer>
        {notices.map(({ text, link, error }) => (
          <p key={text} className={error ? "notice error" : "notice"} role={error ? "alert" : undefined}>
            {text} {link}
          </p>
        ))}
        {understood && (
          <p className="small dim" role="status">
            {texts.composer.understood(understood.text, understood.decision, understood.asker)}
          </p>
        )}
        {corrected && (
          <CorrectedLine
            corrected={corrected}
            receiver={nameReceiver(corrected.about)}
            onUndo={() => void undo(corrected)}
            onPass={() => {
              setCorrected(null);
              void pass(corrected.text, [], corrected.about);
            }}
          />
        )}
        {chatId && chat.resumesAt && project?.state !== "paused" && (
          <p className="notice choice">
            <span>{texts.home.resumesAt(formatMoment(chat.resumesAt, language))}</span>
            <span>
              <button type="button" className="plain" onClick={() => void retryChat(chatId).catch(report)}>
                {texts.home.retry}
              </button>
              <button type="button" className="plain" onClick={() => void stopChat(chatId).catch(report)}>
                {texts.home.giveUp}
              </button>
            </span>
          </p>
        )}
        {request && current && <StepLine list={stepList} steps={current.steps!} state={request.state} />}
        <Made pullRequests={made}>
          {hasChanges && (
            <ChangesButton
              changes={chat.changes!}
              isOpen={beside === "changes"}
              onPress={() => (beside === "changes" ? setBeside(null) : openChanges(false))}
            />
          )}
        </Made>
        {made.some(({ state }) => state === "open") && (
          <CommentsSwitch
            state={request?.onComments}
            asksBefore={request?.asksBefore ?? true}
            onChange={(on) => void setOnComments(chatId!, on).then(onChange).catch(report)}
          />
        )}
        {about.said && (
          <ReplyBar said={about.said} onCancel={() => change({ said: null, direct: true })}>
            {receiverLine}
          </ReplyBar>
        )}
        {project && project.state !== "active" ? (
          <ProjectPause project={project} onChange={onChange} onError={report} />
        ) : summary?.part && !summary.part.isCurrent ? (
          <p className="notice choice">
            <span>{texts.chats.formerPart}</span>
            <a href={homeLink}>{texts.chats.ongoing}</a>
          </p>
        ) : (
          <Composer
            place={place}
            placeholder={placeholder()}
            initialText={draft}
            expert={expertId ?? undefined}
            project={project?.id}
            running={chat.running || !!request?.waitsForParts}
            disabled={!model || !isPlaced || (expertId !== null && !!expert?.problem)}
            earlier={isLoaded ? { here: saidHere, elsewhere: chatsLikeThis, read: fetchSaid } : undefined}
            asked={simple?.approval.id}
            onSend={submit}
            focusOn={aim}
            proposal={aim?.proposal}
            sendOn={sendOn}
            saysMore={hasNotes}
            about={
              <PartList
                parts={about.parts}
                // It covers what the page has open there.
                offer={openPage ? undefined : props.offer}
                pointed={pointed}
                alike={alike}
                onAdd={(...parts) => {
                  add(...parts);
                  setAim({});
                }}
                onRemove={takeOut}
                onOpen={({ note }) => {
                  openChanges(false);
                  setSought({ note: note!.id });
                }}
              >
                {!about.said && (receiverLine ?? (corrects && <p className="receiver dim small">{texts.replies.corrects(null)}</p>))}
              </PartList>
            }
            onStop={() => chatId && stopChat(chatId).catch(report)}
          >
            <ModelPicker options={options} value={model} onChange={setPicked} />
            <EffortPicker offered={efforts} value={effort} onChange={setPickedEffort} />
            {hasBrowser && !showsBrowser && (
              <button type="button" className="kept" onClick={() => setBeside("browser")}>
                {texts.browser.label}
              </button>
            )}
            {passed + stopped > 0 && (
              <button
                type="button"
                className="kept"
                aria-expanded={beside === "checks"}
                onClick={() => setBeside(beside === "checks" ? null : "checks")}
              >
                {texts.checks.open(stopped)}
              </button>
            )}
            {chat.kept > 0 && (
              <a className="kept" href={secretsLink}>
                {texts.secrets.kept(chat.kept)}
              </a>
            )}
            {chat.usage.input > 0 && <UsageLine usage={chat.usage} />}
          </Composer>
        )}
      </footer>
      {showsBrowser && (
        <BrowserPane
          key={chatId}
          chatId={chatId!}
          browser={browser}
          person={person}
          running={chat.running}
          isAsking={chat.approvals.length > 0}
          onSignedIn={signIn && (() => void answerApproval(chatId!, signIn.id, "once").then(onChange).catch(report))}
          onAdd={addPart}
          onClose={() => setBeside(null)}
          onError={report}
        />
      )}
      {beside === "changes" && (
        <ChangesPane
          key={chatId}
          chatId={chatId!}
          changes={chat.changes}
          writing={chat.activity?.file}
          running={chat.running}
          written={written}
          entersAtOnce={entersAtOnce}
          message={aboutIt}
          lineNotes={chat.lineNotes}
          sought={sought}
          onAdd={addPart}
          onSend={() => setSendOn({})}
          onLeave={() => setAim({})}
          onClose={() => setBeside(null)}
          onError={report}
        />
      )}
      {seen && (
        <SeenPane
          seen={seen}
          onBack={hasBrowser && browser ? () => setBeside("browser") : undefined}
          onClose={() => setBeside(null)}
        />
      )}
      {conditionList && condition && (
        <ConditionPane
          key={conditionId}
          condition={condition}
          chatId={chatId!}
          name={person.name}
          onChange={
            canChange(conditionList) ? (change) => succeeds(changeCondition(chatId!, condition.id, change)) : undefined
          }
          onDrop={() => void dropCondition(chatId!, condition.id).catch(report)}
          look={blocked?.conditions.some(({ id }) => id === condition.id) ? { what: blocked.look, onLook: noteSeen } : undefined}
          onClose={() => setBeside(null)}
        />
      )}
      {openFile && (
        <FilePane
          key={`${openFile.chat} ${openFile.name}`}
          file={openFile}
          stamp={named.stamp}
          offer={pointed.offer}
          onClose={closeOpen}
        />
      )}
      {openPage && (
        <ShownPane
          page={openPage}
          nameOf={nameOfPlace}
          offer={pointed.offer}
          onChange={(page) => setBeside({ page })}
          onClose={closeOpen}
        />
      )}
      {beside === "checks" && (
        <ChecksPane
          chatId={chatId!}
          judged={chat.judged}
          running={chat.running}
          onAllow={(ids) => allow(chatId!, ids)}
          onClose={() => setBeside(null)}
          onError={report}
        />
      )}
    </ReplyContext>
  );
}

/**
 * Leaves out what was opened in the browser before the last time, separately for web apps and sites, and
 * what has to hold where someone else has named more of it after they had taken over.
 */
function withLastOnly(messages: Message[]): Message[] {
  const keys = messages.map(({ id, role }) => {
    if (role === "webApp" || role === "site") return role;
    return role === "conditions" ? id : null;
  });
  return messages.filter((_, index) => keys[index] === null || keys.lastIndexOf(keys[index]!) === index);
}

/** Puts what tsukibito has shown below what it says about it. */
function withShownLast(messages: Message[]): Message[] {
  if (!messages.some(({ shown }) => shown)) return messages;
  const sorted: Message[] = [];
  let shown: Message[] = [];
  for (const message of messages) {
    if (message.shown) {
      shown.push(message);
      continue;
    }
    if (startsReply(message) || ["handover", "part"].includes(message.role)) {
      sorted.push(...shown);
      shown = [];
    }
    sorted.push(message);
  }
  return [...sorted, ...shown];
}

/** Finds which answer belongs to which question. The same expert can have been asked several times. */
function matchAnswers(
  messages: Message[],
  findAsked: (message: Message) => ChatSummary | undefined,
): Map<string, RequestResult> {
  const answers = new Map<string, RequestResult>();
  /** The question that has no answer yet, by the id of the request */
  const open = new Map<string, string>();
  for (const message of messages) {
    if (message.role === "request") open.set(findAsked(message)?.id ?? "", message.id);
    for (const result of message.results ?? []) {
      const question = open.get(result.id);
      // The user has talked to the expert here meanwhile.
      if (!question || result.replies) continue;
      answers.set(question, result);
      open.delete(result.id);
    }
  }
  return answers;
}

/** The day of the ongoing conversation that is on the screen */
function PartName({ day }: { day: string }) {
  return <p className="day-name">{useTaskTexts().nameDay(day)}</p>;
}

type Link = { label: string; href: string };

type TopicProps = {
  chat: ChatSummary;
  name: string;
  /** Whether the title stands above it already */
  inPane: boolean;
  /** The one that it is a part of */
  thread?: ChatSummary;
  /** Whoever had it begun, if the user didn't do that themselves */
  requester: Person;
  /** Shown instead of the name */
  heading?: ReactNode;
  newLink?: Link;
  /** The task of the user that it is about */
  task?: Task;
  /** Where it can go */
  projects: Project[];
  canFinish: boolean;
  onFinish: () => void;
  /** Who can be in charge of it */
  others: Person[];
  onLead: (id: string | null) => void;
  onMove: (project: string | null) => void;
  onDelete: () => void;
};

/** What the open conversation is about, and what can be done with it */
function TopicLine(props: TopicProps) {
  const { chat, name, inPane, thread, requester, heading, newLink, task, projects } = props;
  const { canFinish, onFinish, others, onLead, onMove, onDelete } = props;
  const { title, request } = chat;
  const { chats: texts, requests, tasks } = useTexts();
  const people = usePeople();
  const [deleting, setDeleting] = useState(false);
  const { origins } = requests;
  const state = stateOf(chat);
  const isAutomatic = request?.trigger || request?.automatic;
  const isBusy = !!request?.since || state === "queued";
  const canChange = !thread && !request?.review && others.length > 0;
  const origin = request?.askedBy ? requester.name : origins[isAutomatic ? "automatic" : "user"];

  return (
    <div className="topic">
      <div>
        {state && <StateChip state={state} />}
        <VerifiedCount chat={chat} />
        {request && inPane ? (
          <p>
            <Crew
              crew={crewOf(request, people)}
              change={canChange ? { others, disabled: isBusy, onChange: onLead } : undefined}
            />
            {thread && (
              <span>
                {texts.partOf} <a href={chatLink(thread.id)}>{thread.title}</a>
              </span>
            )}
            {isAutomatic && <span>{origins.automatic}</span>}
          </p>
        ) : (
          (heading ?? <p title={title}>{request ? `${name} · ${origin}` : name}</p>)
        )}
        {deleting ? (
          <>
            <span>{texts[chat.part ? "deletePart" : "deleteWarning"]}</span>
            <button type="button" className="plain alert" onClick={onDelete}>
              {texts.confirmDelete}
            </button>
            <button type="button" className="plain" onClick={() => setDeleting(false)}>
              {texts.cancel}
            </button>
          </>
        ) : (
          <>
            {task && (
              <a className="plain" href={tasksLink("list", task.id)}>
                {tasks.helper.see}
              </a>
            )}
            {newLink && (
              <a className="plain" href={newLink.href}>
                {newLink.label}
              </a>
            )}
            {/* What was asked in a conversation goes with it. */}
            {!request?.askedBy && !request?.review && <MovePicker chat={chat} projects={projects} onMove={onMove} />}
            {canFinish && (
              <button type="button" className="plain" onClick={onFinish}>
                {texts.finish}
              </button>
            )}
            <button type="button" className="plain" onClick={() => setDeleting(true)}>
              {texts.delete}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const NEW = "new";
const NO_PROJECT = "outside";

/** Works like a menu: choosing something moves the conversation there. */
function MovePicker({ chat, projects, onMove }: Pick<TopicProps, "chat" | "projects" | "onMove">) {
  const texts = useTexts();
  const go = useGo();
  const others = projects.filter(({ id, state, problem }) => {
    return id !== chat.project && state === "active" && !problem;
  });

  function choose(value: string) {
    if (value === NEW) go(newProjectLink(chat.id));
    else onMove(value === NO_PROJECT ? null : value.slice(1));
  }

  return (
    <select
      aria-label={texts.chats.moveTo}
      value=""
      onChange={(event) => choose(event.target.value)}
    >
      <option value="" disabled hidden>
        {texts.chats.move}
      </option>
      {others.map(({ id, name }) => (
        <option key={id} value={`/${id}`}>
          {name}
        </option>
      ))}
      {chat.project && <option value={NO_PROJECT}>{texts.project.outside}</option>}
      <option value={NEW}>{texts.sidebar.newProject}</option>
    </select>
  );
}
