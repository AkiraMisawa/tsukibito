import type { FileBeside, NamedFiles } from "../shared/namedFiles.ts";
import type { Correction, LookChange } from "../shared/diagram.ts";
import type { DiagramData, FigureData } from "../shared/figures.ts";
import type { CalendarView } from "../shared/calendar.ts";
import type {
  BrowserWish,
  ChangedText,
  Compared,
  ChatEvent,
  ChatSummary,
  Decision,
  Expert,
  Message,
  Models,
  UploadedFile,
  Usage,
} from "../shared/chat.ts";
import type { TemplateProgram } from "../shared/config.ts";
import type { Effort } from "../shared/effort.ts";
import type { Term, TermDraft } from "../shared/glossary.ts";
import type { Checkup } from "../shared/checkups.ts";
import type { EvidenceDetails, Way } from "../shared/conditions.ts";
import type { Improvement, ProposalAnswer } from "../shared/improvements.ts";
import type { FilePart, PagePart, Reply } from "../shared/inquiries.ts";
import type { KnownWay } from "../shared/knownWays.ts";
import type { Language } from "../shared/locales/index.ts";
import type { Note, ReplyKey } from "../shared/notes.ts";
import type { AppEdit } from "../shared/operations.ts";
import type { Allowed, Judged, ShownJudged, ShownAsked, AlwaysAsked, Offer, Target } from "../shared/permissions.ts";
import type { Problem } from "../shared/problems.ts";
import type {
  AddedFile,
  FileVersion,
  GivenView,
  Origin,
  OriginState,
  Outside,
  SentFile,
  Project,
  ProjectDraft,
  ProjectFile,
  ProjectRoom,
  ProjectShare,
  ProjectState,
  Result,
  SavedFile,
  ShownFile,
} from "../shared/projects.ts";
import type { MergeDecision } from "../shared/pullRequests.ts";
import type { Remark, ReviewDecision, ReviewRequests, ReviewView } from "../shared/reviews.ts";
import type { ShownSecret } from "../shared/secrets.ts";
import type { Solution } from "../shared/solutions.ts";
import type { StandardDraft, Standards } from "../shared/standards.ts";
import type { Accounts, SettingsView } from "../shared/settings.ts";
import type { SpeechView, Spoken } from "../shared/speech.ts";
import type { Personal, Sharing, Unshared } from "../shared/sharing.ts";
import type { Task, TaskDraft, TaskEdit, TaskHelper, TaskMode, TaskView } from "../shared/tasks.ts";
import type { TriggerDraft, Triggers } from "../shared/triggers.ts";
import type { UsageReport } from "../shared/usage.ts";
import type { Week } from "../shared/week.ts";
import type { Consent } from "../shared/yesNo.ts";

export class RequestError extends Error {
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem.code);
    this.problem = problem;
  }
}

export function toProblem(error: unknown): Problem {
  if (error instanceof RequestError) return error.problem;
  return { code: "unexpected", detail: (error as Error).message };
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, init).catch(() => {
    throw new RequestError({ code: "no-connection" });
  });
  if (response.ok) return response;
  const body = await response.json().catch(() => null);
  throw new RequestError(body?.error ?? { code: "unexpected", detail: `HTTP ${response.status}` });
}

function send(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body: unknown = {},
  signal?: AbortSignal,
): Promise<Response> {
  return request(path, {
    method,
    signal,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function fetchSettings(): Promise<SettingsView> {
  return (await request("/api/settings")).json();
}

/** Without a value, the setting gets its default again. */
export async function changeSetting(path: string[], value: unknown): Promise<SettingsView> {
  return (await send("PATCH", "/api/settings", { path, value })).json();
}

/** Returns null if the settings name no repository. */
export async function fetchSharing(): Promise<Sharing | null> {
  return (await request("/api/sharing")).json();
}

export async function updateSharedExperts(): Promise<Sharing | null> {
  return (await send("POST", "/api/sharing/update")).json();
}

/** Returns null if the settings name no repository. */
export async function fetchPersonal(): Promise<Personal | null> {
  return (await request("/api/personal")).json();
}

export async function updatePersonal(): Promise<Personal | null> {
  return (await send("POST", "/api/personal/update")).json();
}

/** What the user has allowed for good */
export async function fetchPermissions(): Promise<Allowed[]> {
  return (await request("/api/permissions")).json();
}

/** What has ended, because it wasn't used for long */
export async function fetchUnused(): Promise<Allowed[]> {
  return (await request("/api/permissions/unused")).json();
}

/** Which sites the user could allow together */
export async function fetchOffers(): Promise<Offer[]> {
  return (await request("/api/permissions/offers")).json();
}

/** What the judge has decided, newest first */
export async function fetchJudged(): Promise<ShownJudged[]> {
  return (await request("/api/permissions/judged")).json();
}

/** What the user is asked about each time */
export async function fetchAsked(): Promise<ShownAsked[]> {
  return (await request("/api/permissions/asked")).json();
}

export async function alwaysAsk(asked: AlwaysAsked): Promise<void> {
  await send("POST", "/api/permissions/asked", asked);
}

export async function askNoMore({ kind, target }: AlwaysAsked): Promise<void> {
  await send("DELETE", "/api/permissions/asked", { kind, target });
}

export async function allowForGood(targets: Target[]): Promise<void> {
  await send("POST", "/api/permissions", targets.map(onlyTarget));
}

export async function takeBack(target: Target): Promise<void> {
  await send("DELETE", "/api/permissions", onlyTarget(target));
}

export async function fetchSpeech(): Promise<SpeechView> {
  return (await request("/api/speech")).json();
}

/** Begins to fetch the model for speech. */
export async function fetchSpeechModel(): Promise<SpeechView> {
  return (await send("POST", "/api/speech/model")).json();
}

/** Also stops fetching it. */
export async function deleteSpeechModel(): Promise<SpeechView> {
  return (await send("DELETE", "/api/speech/model")).json();
}

/** Tells that a recording will come, so that the model is ready then. */
export async function beginSpeech(): Promise<void> {
  await send("POST", "/api/speech/begin");
}

/** Returns null if nobody speaks. The terms of the expert and the project are the most likely ones. */
export async function transcribe(
  recording: Blob,
  about: { language: Language; expert?: string; project?: string },
): Promise<Spoken | null> {
  const known = Object.entries(about).filter(([, id]) => id !== undefined) as [string, string][];
  const path = `/api/speech?${new URLSearchParams(known)}`;
  return (await request(path, { method: "POST", body: recording })).json();
}

export async function fetchGlossary(): Promise<Term[]> {
  return (await request("/api/glossary")).json();
}

export async function addTerm({ write, heard, origin }: TermDraft): Promise<void> {
  await send("POST", "/api/glossary", { write, heard, origin });
}

export async function removeTerm(write: string): Promise<void> {
  await send("DELETE", "/api/glossary", { write });
}

/** Leaves out what the list says besides, such as how often it was used. */
const onlyTarget = ({ kind, target, repository }: Target): Target => ({ kind, target, repository });

/** What has got commands past the sandbox on this computer, the latest first */
export async function fetchKnownWays(): Promise<KnownWay[]> {
  return (await request("/api/known-ways")).json();
}

export async function forgetKnownWay(id: string): Promise<void> {
  await send("DELETE", `/api/known-ways/${id}`);
}

export async function fetchSolutions(): Promise<Solution[]> {
  return (await request("/api/solutions")).json();
}

export async function forgetSolution(id: string): Promise<void> {
  await send("DELETE", `/api/solutions/${id}`);
}

/** What the sandbox stops again and again, for the user to have the app improved */
export async function fetchImprovements(): Promise<Improvement[]> {
  return (await request("/api/improvements")).json();
}

/** `title` and `text` are what the user has seen, and what the expert gets. */
export type AnsweredProposal = { answer: ProposalAnswer; title: string; text: string };

export async function answerImprovement(id: string, said: AnsweredProposal): Promise<void> {
  await send("POST", `/api/improvements/${id}`, said);
}

/** Repositories whose verification is worth another look */
export async function fetchCheckups(): Promise<Checkup[]> {
  return (await request("/api/checkups")).json();
}

export async function answerCheckup(place: string, said: AnsweredProposal): Promise<void> {
  await send("POST", `/api/checkups/${encodeURIComponent(place)}`, said);
}

/** What was kept from the models and from others, newest first */
export async function fetchSecrets(): Promise<ShownSecret[]> {
  return (await request("/api/secrets")).json();
}

export async function setHarmless(id: string, harmless: boolean): Promise<void> {
  await send("POST", `/api/secrets/${encodeURIComponent(id)}`, { harmless });
}

export async function fetchSettingsFile(): Promise<string> {
  return (await request("/api/settings/file")).text();
}

/** `base` is the text that was edited. */
export async function saveSettingsFile(text: string, base: string): Promise<SettingsView> {
  return (await send("PUT", "/api/settings/file", { text, base })).json();
}

export async function fetchAccounts(): Promise<Accounts> {
  return (await request("/api/accounts")).json();
}

/** The answer has the page to open in `signInUrl`. */
export async function startSignIn(): Promise<Accounts> {
  return (await send("POST", "/api/accounts/sign-in")).json();
}

export async function activateAccount(id: string): Promise<void> {
  await send("POST", `/api/accounts/${encodeURIComponent(id)}/use`);
}

export async function signOut(id: string): Promise<void> {
  await request(`/api/accounts/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Asks GitHub what waits for the user's review. */
export async function fetchReviewRequests(): Promise<ReviewRequests> {
  return (await request("/api/review-requests")).json();
}

/** Whether the review agent begins by itself with what others ask the user to review */
export async function changeAutomaticReviews(automatic: boolean): Promise<void> {
  await send("PATCH", "/api/review-requests", { automatic });
}

/** `text` names the pull request. Returns the id of the conversation with the review agent. */
export async function createReview(text: string, model: string, effort: Effort | null, files: File[]): Promise<string> {
  const message = { text, model, effort, files: await Promise.all(files.map(encode)) };
  return (await (await send("POST", "/api/reviews", message)).json()).id;
}

export async function fetchReview(id: string): Promise<ReviewView> {
  return (await request(`/api/reviews/${id}`)).json();
}

export async function changeReviewSummary(id: string, summary: string): Promise<void> {
  await send("PATCH", `/api/reviews/${id}`, { summary });
}

export async function addReviewComment(id: string, remark: Omit<Remark, "start">): Promise<void> {
  await send("POST", `/api/reviews/${id}/comments`, remark);
}

export async function changeReviewComment(id: string, comment: string, text: string): Promise<void> {
  await send("PATCH", `/api/reviews/${id}/comments/${comment}`, { text });
}

export async function deleteReviewComment(id: string, comment: string): Promise<void> {
  await request(`/api/reviews/${id}/comments/${comment}`, { method: "DELETE" });
}

/** Puts the drafts on GitHub. */
export async function sendReview(id: string, decision: ReviewDecision): Promise<void> {
  await send("POST", `/api/reviews/${id}/send`, { decision });
}

export async function fetchTasks(): Promise<TaskView> {
  return (await request("/api/tasks")).json();
}

export async function fetchFinishedTasks(): Promise<Task[]> {
  return (await request("/api/tasks/finished")).json();
}

/** Returns the id. */
export async function addTask(draft: TaskDraft): Promise<string> {
  const { id } = await (await send("POST", "/api/tasks", draft)).json();
  return id;
}

export type TaskChange = Partial<TaskDraft> & { done?: boolean; reply?: string };

export async function changeTask(id: string, change: TaskChange): Promise<void> {
  await send("PATCH", `/api/tasks/${id}`, change);
}

export async function deleteTask(id: string): Promise<void> {
  await request(`/api/tasks/${id}`, { method: "DELETE" });
}

export async function undoTaskEdit({ before, after }: TaskEdit): Promise<void> {
  await send("POST", "/api/tasks/undo", { before, after });
}

/** Takes back what tsukibito has changed about the app. */
export async function undoAppEdit(edit: AppEdit): Promise<void> {
  await send("POST", "/api/operations/undo", edit);
}

/** Who could do the open tasks that nobody works on, by the id of the task */
export async function fetchHelpers(): Promise<Record<string, TaskHelper>> {
  return (await request("/api/tasks/helpers")).json();
}

/** Finds an expert for a task that isn't added yet. */
export async function findHelper(draft: TaskDraft): Promise<TaskHelper | null> {
  return (await send("POST", "/api/tasks/helpers", draft)).json();
}

export async function giveTask(id: string, helper: TaskHelper): Promise<void> {
  await send("POST", `/api/tasks/${id}/help`, helper);
}

export async function takeBackTask(id: string): Promise<void> {
  await request(`/api/tasks/${id}/help`, { method: "DELETE" });
}

export async function setTaskMode(expert: string, mode: TaskMode): Promise<void> {
  await send("PUT", `/api/tasks/modes/${encodeURIComponent(expert)}`, { mode });
}

export async function setDayOff(day: string, off: boolean): Promise<void> {
  await send("POST", "/api/tasks/days-off", { day, off });
}

export async function fetchCalendars(): Promise<CalendarView> {
  return (await request("/api/calendars")).json();
}

export async function addCalendar(name: string, address: string): Promise<void> {
  await send("POST", "/api/calendars", { name, address });
}

export async function removeCalendar(id: string): Promise<void> {
  await request(`/api/calendars/${id}`, { method: "DELETE" });
}

export async function fetchTriggers(): Promise<Triggers> {
  return (await request("/api/triggers")).json();
}

/** Adds automatic work, or changes the one with the given id. */
export async function saveTrigger(
  draft: TriggerDraft,
  enabled: boolean,
  id?: string,
): Promise<void> {
  if (id) await send("PUT", `/api/triggers/${id}`, { ...draft, enabled });
  else await send("POST", "/api/triggers", { ...draft, enabled });
}

export async function deleteTrigger(id: string): Promise<void> {
  await request(`/api/triggers/${id}`, { method: "DELETE" });
}

export async function runTrigger(id: string): Promise<void> {
  await send("POST", `/api/triggers/${id}/run`);
}

export async function pauseTriggers(paused: boolean): Promise<void> {
  await send("POST", "/api/triggers/pause", { paused });
}

/** `month` is yyyy-mm. */
export async function fetchUsage(month: string): Promise<UsageReport> {
  return (await request(`/api/usage?${new URLSearchParams({ month })}`)).json();
}

/** null if nothing is known of it */
export async function fetchReplyUsage(chatId: string, reply: number): Promise<Usage | null> {
  return (await request(`/api/chats/${chatId}/replies/${reply}/usage`)).json();
}

/** The week that a day is in */
export async function fetchWeek(day: string): Promise<Week> {
  return (await request(`/api/week?${new URLSearchParams({ day })}`)).json();
}

export async function fetchModels(): Promise<Models> {
  return (await request("/api/models")).json();
}

export async function fetchExperts(): Promise<Expert[]> {
  return (await request("/api/experts")).json();
}

export async function fetchNotes(expert: string): Promise<Note[]> {
  return (await request(`/api/experts/${encodeURIComponent(expert)}/notes`)).json();
}

/** Takes back what an expert has written down in a reply. */
export async function forgetNotes({ chat, reply }: ReplyKey): Promise<void> {
  await request(`/api/chats/${chat}/notes/${reply}`, { method: "DELETE" });
}

export async function fetchNote(expert: string, file: string): Promise<string> {
  const query = new URLSearchParams({ file });
  return (await request(`/api/experts/${encodeURIComponent(expert)}/note?${query}`)).text();
}

export async function fetchProjects(): Promise<Project[]> {
  return (await request("/api/projects")).json();
}

/** Returns the id. */
export async function createProject(draft: ProjectDraft): Promise<string> {
  const { id } = await (await send("POST", "/api/projects", draft)).json();
  return id;
}

export async function fetchStandards(): Promise<Standards> {
  return (await request("/api/standards")).json();
}

export async function addStandard(draft: StandardDraft): Promise<void> {
  await send("POST", "/api/standards", draft);
}

export async function changeStandard(id: string, draft: StandardDraft): Promise<void> {
  await send("PUT", standardPath(id), draft);
}

/** Deletes an own one. What it stood in for counts again. */
export async function deleteStandard(id: string): Promise<void> {
  await request(standardPath(id), { method: "DELETE" });
}

const standardPath = (id: string) => `/api/standards/${encodeURIComponent(id)}`;

export async function changeProject(id: string, change: Partial<ProjectDraft>): Promise<void> {
  await send("PATCH", projectPath(id), change);
}

export async function setProjectState(id: string, state: ProjectState): Promise<void> {
  await send("PUT", `${projectPath(id)}/state`, { state });
}

/** Closes tsukibito's conversations in a project and has it go on with its replies. */
export async function restartProject(id: string): Promise<void> {
  await send("POST", `${projectPath(id)}/restart`);
}

/** Moves a conversation into a project, or out of its project with null. */
/** Puts an expert in charge of a thread, or tsukibito with null. Returns the id that the thread has from then on. */
export async function changeLead(id: string, expert: string | null): Promise<string> {
  const response = await send("PUT", `/api/chats/${id}/lead`, { expert });
  return (await response.json()).id;
}

export async function moveChat(id: string, project: string | null): Promise<void> {
  await send("PUT", `/api/chats/${id}/project`, { project });
}

export async function deleteProject(id: string): Promise<void> {
  await request(projectPath(id), { method: "DELETE" });
}

/** The results of all projects, and those that belong to none */
export async function fetchResults(): Promise<Result[]> {
  return (await request("/api/results")).json();
}

export async function fetchProjectFiles(id: string): Promise<ProjectFile[]> {
  return (await request(`${projectPath(id)}/files`)).json();
}

/** Adds a copy of a file, or of what is at a path. */
export async function copyToProject(id: string, from: File | string): Promise<AddedFile> {
  if (typeof from === "string") return (await send("POST", `${projectPath(id)}/files`, { path: from })).json();
  const query = new URLSearchParams({ name: from.name });
  return (await request(`${projectPath(id)}/files?${query}`, { method: "PUT", body: from })).json();
}

/** Adds a copy of what is attached to a conversation. */
export async function keepAttached(id: string, chat: string, name: string): Promise<AddedFile> {
  return (await send("POST", `${projectPath(id)}/files`, { chat, name })).json();
}

/** Undoes one of these. */
export async function takeBackCopy(id: string, { file, version }: SavedFile): Promise<void> {
  await send("POST", `${projectPath(id)}/take-back`, { file, version });
}

export async function fetchRoom(id: string): Promise<ProjectRoom> {
  return (await request(`${projectPath(id)}/storage`)).json();
}

/** Deletes the earlier versions of all files. */
export async function cleanVersions(id: string): Promise<void> {
  await send("DELETE", `${projectPath(id)}/versions`);
}

/** Whether every conversation of the project knows of a file from the beginning, also when it is old */
export async function pinFile(id: string, file: string, pinned: boolean): Promise<void> {
  await send("POST", `${projectPath(id)}/pins`, { file, pinned });
}

/** How the user wants to see a diagram */
export async function changeLook(id: string, file: string, change: LookChange): Promise<void> {
  await send("POST", `${projectPath(id)}/look`, { file, ...change });
}

/** Has a small model change diagrams. null if somebody has to do it who knows more */
export async function correctDiagrams(
  id: string,
  wish: { text: string; parts: FilePart[]; model: string; chat?: string },
  signal: AbortSignal,
): Promise<Correction | null> {
  return (await send("POST", `${projectPath(id)}/corrections`, wish, signal)).json();
}

export async function undoCorrection(id: string, { files, looks }: Correction): Promise<void> {
  await send("POST", `${projectPath(id)}/corrections/undo`, { files, looks });
}

export async function fetchOutside(id: string): Promise<Outside> {
  return (await request(`${projectPath(id)}/outside`)).json();
}

/** What is in a folder or a file that a project uses where it is */
export async function fetchGiven(id: string, path: string): Promise<GivenView> {
  return (await request(`${projectPath(id)}/given?${new URLSearchParams({ path })}`)).json();
}

/** What was attached to messages in a project, newest first */
export async function fetchSent(id: string): Promise<SentFile[]> {
  return (await request(`${projectPath(id)}/attached`)).json();
}

export async function fetchFileVersions(id: string, file: string): Promise<FileVersion[]> {
  return (await request(filePath(id, "versions", file))).json();
}

export async function fetchProjectFile(id: string, file: string, version?: number): Promise<ShownFile> {
  return (await request(filePath(id, "file", file, version))).json();
}

/** Where a report shows something: its project and file, and for an earlier version of it, when that was written */
export type FigurePlace = { project: string; file: string; at: string | null };

/** The table that a report shows, or the data of a chart */
export const fetchFigure = async (address: string, place: FigurePlace): Promise<FigureData> =>
  (await request(figurePath(address, place))).json();

/** The diagram that a report shows */
export const fetchDrawn = async (address: string, place: FigurePlace): Promise<DiagramData> =>
  (await request(figurePath(address, place))).json();

const figurePath = (address: string, { project, file, at }: FigurePlace) =>
  `${projectPath(project)}/figure?${new URLSearchParams({ from: file, address, ...(at && { at }) })}`;

/** What a file or its sheets were taken from, and whether that has changed since */
export async function fetchOrigins(id: string, file: string): Promise<OriginState[]> {
  return (await request(filePath(id, "origins", file))).json();
}

/** Reads files again, as a new version. Returns false if they hold what is there already. */
export async function readOrigins(
  id: string,
  file: string,
  origins: Pick<Origin, "sheet" | "path">[],
): Promise<boolean> {
  return (await (await send("POST", `${projectPath(id)}/read-again`, { file, origins })).json()).changed;
}

/** Makes an earlier version the newest one. */
export async function restoreProjectFile(id: string, file: string, version: number): Promise<void> {
  await send("POST", `${projectPath(id)}/restore`, { file, version });
}

/** Saves a note that the user has corrected by hand. `updatedAt` is that of the one they have seen. */
export async function correctFile(id: string, file: string, text: string, updatedAt: string): Promise<void> {
  await send("PUT", `${projectPath(id)}/file`, { file, text, updatedAt });
}

export async function fetchProjectShare(id: string): Promise<ProjectShare> {
  return (await request(`${projectPath(id)}/share`)).json();
}

export async function deleteProjectFile(id: string, file: string): Promise<void> {
  await request(filePath(id, "file", file), { method: "DELETE" });
}

/** Where the browser gets a file to save it */
export const projectCopyLink = (id: string, file: string, version?: number) =>
  filePath(id, "copy", file, version);

export const projectPageLink = (id: string, file: string, version: number) =>
  filePath(id, "page", file, version);

/** A file as it is, or a table as an Excel file */
export async function fetchProjectBytes(
  id: string,
  way: "copy" | "workbook",
  file: string,
  version: number,
): Promise<Blob> {
  return (await request(filePath(id, way, file, version))).blob();
}

/** null if the settings name none */
export async function fetchHandOverFolder(): Promise<string | null> {
  return (await (await request("/api/hand-over")).json()).folder;
}

/** The bytes of the template that the settings name for this program. null if they name none */
export async function fetchTemplate(program: TemplateProgram): Promise<Uint8Array | null> {
  const response = await request(`/api/templates/${program}`);
  return response.status === 204 ? null : new Uint8Array(await response.arrayBuffer());
}

/** Puts a file there and returns its path. null if there is one of this name already */
export async function handOver(name: string, bytes: Blob, replace: boolean): Promise<string | null> {
  const query = new URLSearchParams({ name, replace: String(replace) });
  return (await (await request(`/api/hand-over?${query}`, { method: "PUT", body: bytes })).json()).path;
}

/** A spreadsheet, and when it was saved. Without a version, the newest one */
export async function fetchSpreadsheet(
  id: string,
  file: string,
  version: number | null,
): Promise<{ bytes: Blob; updatedAt: string }> {
  const response = await request(filePath(id, "copy", file, version));
  return { bytes: await response.blob(), updatedAt: JSON.parse(response.headers.get("etag")!) };
}

/**
 * Saves a spreadsheet that the user has changed. Fails if it is not the one of `updatedAt` any more.
 * `goesOn` adds no version if the newest one is the user's, too.
 */
export async function saveSpreadsheet(
  id: string,
  file: string,
  bytes: Blob,
  updatedAt: string,
  goesOn: boolean,
): Promise<FileVersion> {
  const query = new URLSearchParams({ file, updatedAt, goesOn: String(goesOn) });
  const path = `${projectPath(id)}/spreadsheet?${query}`;
  return (await request(path, { method: "PUT", body: bytes })).json();
}

const projectPath = (id: string) => `/api/projects/${encodeURIComponent(id)}`;
const filePath = (id: string, way: "file" | "copy" | "page" | "workbook" | "versions" | "origins", file: string, version?: number | null) =>
  `${projectPath(id)}/${way}?${new URLSearchParams({ file, ...(version && { version: `${version}` }) })}`;

/** With a query, only the conversations that contain its words. */
export async function fetchChats(query = ""): Promise<ChatSummary[]> {
  return (await request(`/api/chats?${new URLSearchParams({ q: query })}`)).json();
}

/** What the user has written there, newest first */
export async function fetchSaid(chatId: string): Promise<string[]> {
  return (await request(`/api/chats/${chatId}/said`)).json();
}

export async function deleteChat(chatId: string): Promise<void> {
  await request(`/api/chats/${chatId}`, { method: "DELETE" });
}

/** What an expert has and the others don't. null without a repository for shared experts */
export async function fetchUnshared(expert: string): Promise<Unshared | null> {
  return (await request(`/api/experts/${encodeURIComponent(expert)}/unshared`)).json();
}

/** Opens a pull request with files of an expert, or adds them to the one that is open. */
export async function proposeFiles(
  expert: string,
  choice: { version: string; paths: string[] },
): Promise<Unshared | null> {
  const path = `/api/experts/${encodeURIComponent(expert)}/propose`;
  return (await send("POST", path, choice)).json();
}

/** Creates a conversation, with an expert or in a project if one is given, and returns its id. */
/** Without an expert and a project, the ongoing conversation with tsukibito goes on there. */
export async function createChat(
  model: string,
  expert?: string,
  project?: string,
): Promise<string> {
  const ongoing = expert || project ? undefined : true;
  const { id } = await (await send("POST", "/api/chats", { model, expert, project, ongoing })).json();
  return id;
}

/** What was said in a part of the ongoing conversation */
export async function fetchPart(id: string): Promise<Message[]> {
  return (await request(`/api/chats/${id}/part`)).json();
}

/**
 * Gives the expert what checks and people say about its pull requests. `from` is the conversation of
 * tsukibito in which the user has decided that, if it isn't the one of the request.
 */
export async function passFeedback(
  chatId: string,
  choice: { model: string; effort: Effort | null } | { from: string },
): Promise<void> {
  await send("POST", `/api/chats/${chatId}/feedback`, choice);
}

/** Whether the expert begins by itself with what is new on its pull requests */
export async function setOnComments(chatId: string, on: boolean): Promise<void> {
  await send("PUT", `/api/chats/${chatId}/on-comments`, { on });
}

/** One more thing that has to hold before the work counts as done */
export async function addCondition(chatId: string, what: string): Promise<void> {
  await send("POST", `/api/chats/${chatId}/conditions`, { what });
}

/** Says one in other words, or how it has to be verified */
export async function changeCondition(chatId: string, condition: string, change: { what: string } | { how: string }): Promise<void> {
  await send("PUT", `/api/chats/${chatId}/conditions/${condition}`, change);
}

/** `id` is that of an `Evidence` */
export async function fetchEvidence(id: string): Promise<EvidenceDetails> {
  return (await request(`/api/evidence/${id}`)).json();
}

export async function dropCondition(chatId: string, condition: string): Promise<void> {
  await send("DELETE", `/api/chats/${chatId}/conditions/${condition}`);
}

/** Takes a note on lines away, with its answer. */
export async function putAwayNote(chatId: string, note: string): Promise<void> {
  await send("DELETE", `/api/chats/${chatId}/line-notes/${note}`);
}

export async function finishRequest(chatId: string): Promise<void> {
  await send("POST", `/api/chats/${chatId}/finish`);
}

/** Puts a request away, or gets it back. */
export async function tidyRequest(chatId: string, tidied: boolean): Promise<void> {
  await send("PUT", `/api/chats/${chatId}/tidied`, { tidied });
}

export async function renameRequest(chatId: string, title: string): Promise<void> {
  await send("PUT", `/api/chats/${chatId}/title`, { title });
}

/** Asks a model for a title. It isn't saved. */
export async function suggestTitle(chatId: string, signal: AbortSignal): Promise<string> {
  const { title } = await (await request(`/api/chats/${chatId}/title-suggestion`, { method: "POST", signal })).json();
  return title;
}

/** Returns the conversation that it has gone to. The ongoing one can go on in another one. */
export async function sendMessage(
  chatId: string,
  message: Reply,
  model: string,
  effort: Effort | null,
  files: File[],
): Promise<string> {
  const encoded = await Promise.all(files.map(encode));
  const answer = await send("POST", `/api/chats/${chatId}/messages`, { ...message, model, effort, files: encoded });
  return (await answer.json()).id;
}

/** Says something to the expert of a request. `from` is the conversation of tsukibito that shows it. */
export async function replyTo(
  request: string,
  from: string,
  message: Reply,
  files: File[],
): Promise<void> {
  const encoded = await Promise.all(files.map(encode));
  await send("POST", `/api/chats/${request}/replies`, { ...message, from, files: encoded });
}

/** `from` is the conversation of tsukibito in which the user has answered, if it isn't the one that asks. */
export async function answerInquiry(
  chatId: string,
  id: string,
  answers: string[],
  from?: string,
  way?: Way,
): Promise<void> {
  await send("POST", `/api/chats/${chatId}/inquiry`, { id, answers, from, way });
}

/** The user has looked themselves whether a condition holds. `text` is what whoever works on it hears. */
export async function noteLook(chatId: string, condition: string, seen: { holds: boolean; said: string; text: string }): Promise<void> {
  await send("POST", `/api/chats/${chatId}/conditions/${condition}/evidence`, seen);
}

/** `sha` is the commit that the user has seen. */
export async function decideMerge(chatId: string, url: string, sha: string, decision: MergeDecision): Promise<void> {
  await send("POST", `/api/chats/${chatId}/merge`, { url, sha, decision });
}

export async function closeInquiry(chatId: string, id: string): Promise<void> {
  await request(`/api/chats/${chatId}/inquiry/${id}`, { method: "DELETE" });
}

/** Allows the sites that a conversation suggests, or not. */
export async function answerOffer(chatId: string, answer: NonNullable<Offer["answer"]>): Promise<void> {
  await send("POST", `/api/chats/${chatId}/offer`, { answer });
}

/** Allows once what the judge has stopped, and has the work go on. `from` is as in `answerInquiry`. */
export async function allowStopped(chatId: string, ids: string[], text: string, from?: string): Promise<void> {
  await send("POST", `/api/chats/${chatId}/stopped-steps`, { ids, text, from });
}

/** What the judge has decided in a conversation, newest first */
export async function fetchChecks(chatId: string): Promise<Judged[]> {
  return (await request(`/api/chats/${chatId}/judged-steps`)).json();
}

/** Finds out which of the names in a conversation are files that the app can show. */
export async function findNamedFiles(chatId: string, names: string[]): Promise<NamedFiles> {
  return (await send("POST", `/api/chats/${chatId}/named-files`, { names })).json();
}

export async function fetchNamedFile(chatId: string, name: string): Promise<FileBeside> {
  return (await request(`/api/chats/${chatId}/named-file?${new URLSearchParams({ name })}`)).json();
}

/** The same as it is */
export const namedCopyLink = (chatId: string, name: string) =>
  `/api/chats/${chatId}/named-file/copy?${new URLSearchParams({ name })}`;

/** A changed file of a copy, before and after. null if it can't be shown. `withoutSpaces` is as in `ChangedFile` */
export async function fetchTexts(
  chatId: string,
  repository: string,
  texts: ChangedText,
  withoutSpaces = false,
): Promise<Compared | null> {
  const wanted = new URLSearchParams(Object.entries(texts).flatMap(([name, hash]) => (hash ? [[name, hash]] : [])));
  if (withoutSpaces) wanted.set("withoutSpaces", "");
  return (await request(`/api/chats/${chatId}/changes/${encodeURIComponent(repository)}?${wanted}`)).json();
}

/** Does something with the browser beside a conversation. */
export async function wishBrowser(chatId: string, wish: BrowserWish): Promise<void> {
  await send("POST", `/api/chats/${chatId}/browser`, wish);
}

/** Waits until the user presses a part of a page to name it. null if they don't */
export async function pickPart(chatId: string, tab: string, signal: AbortSignal): Promise<PagePart | null> {
  return (await (await send("POST", `/api/chats/${chatId}/browser/pick`, { tab }, signal)).json()).part;
}

/** What the server of the web app has said lately */
export async function fetchBrowserLog(chatId: string): Promise<string> {
  return (await (await request(`/api/chats/${chatId}/browser/log`)).json()).log;
}

/** Takes back a message that hasn't been sent to the model yet. */
export async function takeBackMessage(chatId: string, messageId: string): Promise<void> {
  await request(`/api/chats/${chatId}/queue/${messageId}`, { method: "DELETE" });
}

function encode(file: File): Promise<UploadedFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      // For an empty file the result is only "data:", without a comma.
      const [, data = ""] = (reader.result as string).split(",");
      resolve({ name: file.name, data });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export async function answerApproval(
  chatId: string,
  approvalId: string,
  decision: Decision,
  /** What the user says with a refusal, for whoever has asked */
  said?: string,
): Promise<void> {
  await send("POST", `/api/chats/${chatId}/approvals/${approvalId}`, { decision, said });
}

/** Has a model read what the user has written about a question. It answers the question if they have decided. */
export async function answerInWords(
  chatId: string,
  approvalId: string,
  words: { text: string; offersAll: boolean },
): Promise<Consent> {
  return (await send("POST", `/api/chats/${chatId}/approvals/${approvalId}/words`, words)).json();
}

/** Goes on with a reply although a usage limit may not be over yet. */
export async function retryChat(chatId: string): Promise<void> {
  await send("POST", `/api/chats/${chatId}/retry`);
}

export async function stopChat(chatId: string): Promise<void> {
  await send("POST", `/api/chats/${chatId}/stop`);
}

/** Follows a conversation. After a lost connection the browser connects again and gets the state. */
export function watchChat(
  chatId: string,
  onEvent: (event: ChatEvent) => void,
  onMissing: () => void,
): () => void {
  const source = new EventSource(`/api/chats/${chatId}/events`);
  source.onmessage = (message) => onEvent(JSON.parse(message.data));
  source.onerror = () => {
    // CLOSED means that the server refused, for example with 404. Otherwise the browser retries.
    if (source.readyState === EventSource.CLOSED) onMissing();
  };
  return () => source.close();
}
