import { useEffect, useReducer, useState, type SubmitEvent } from "react";
import { applyChatEvent, emptyChat, type ChatSummary, type ModelOption } from "../shared/chat.ts";
import { closestEffort, type Effort } from "../shared/effort.ts";
import { LISTED, type Project, type ProjectFile, type ProjectShare } from "../shared/projects.ts";
import {
  correctFile,
  createChat,
  deleteProjectFile,
  fetchProjectFile,
  fetchProjectShare,
  sendMessage,
  watchChat,
} from "./api.ts";
import { DeleteButton } from "./DeleteButton.tsx";
import { useOrigin } from "./fileTexts.ts";
import { useLanguage, useTexts } from "./language.ts";
import { NoteText } from "./NoteText.tsx";
import { chatLink, projectLink } from "./place.ts";
import { useProjectFiles } from "./ProjectFiles.tsx";
import { ReplyText } from "./ReplyText.tsx";
import { Rewriting } from "./Rewriting.tsx";
import { useUnfinished } from "./unfinished.ts";
import { formatRoughly } from "./usageTable.ts";

type Props = {
  project: Project;
  models: ModelOption[];
  /** The effort in the settings of the app */
  usualEffort: Effort | null;
  /** All conversations of the project */
  chats: ChatSummary[];
  /** Runs something and shows what goes wrong. Returns whether it worked. */
  run: (work: () => Promise<void>) => Promise<boolean>;
  onError: (error: unknown) => void;
};

/** What a project remembers, to correct in place, and what of it goes out with every conversation */
export function MemoryPart({ project, models, usualEffort, chats, run, onError }: Props) {
  const texts = useTexts();
  const [files, reload] = useProjectFiles(project.id);
  const notes = files?.filter(({ kind }) => kind === "memory");

  return (
    <>
      <Share project={project.id} files={files} onError={onError} />
      <section>
        <h2>{texts.project.memory}</h2>
        <p className="small dim">{texts.memoryPart.hint}</p>
        {notes?.length === 0 && <p className="small">{texts.project.noMemory}</p>}
        <ul className="notes">
          {notes?.map((note) => (
            <li key={note.file}>
              <Note
                {...{ project: project.id, note, run, onError }}
                hasSource={chats.some(({ id }) => id === note.chatId)}
                onChange={reload}
              />
            </li>
          ))}
        </ul>
        <Tell project={project} models={models} usualEffort={usualEffort} onError={onError} />
      </section>
    </>
  );
}

type ShareProps = { project: string; files: ProjectFile[] | undefined; onError: (error: unknown) => void };

function Share({ project, files, onError }: ShareProps) {
  const texts = useTexts().memoryPart;
  const language = useLanguage();
  const [share, setShare] = useState<ProjectShare>();

  useEffect(() => {
    if (files) fetchProjectShare(project).then(setShare, onError);
  }, [project, files]);

  if (!share || !files) return null;
  const total = Object.values(share).reduce((sum, count) => sum + count);
  const hasMore = (["memory", "files"] as const).some(
    (kind) => files.filter((file) => file.kind === kind && !file.pinned).length > LISTED[kind],
  );
  return (
    <section>
      <h2>{texts.share}</h2>
      <p className="small dim">{texts.shareHint}</p>
      <dl className="figures" aria-label={texts.share}>
        <div>
          <dt>{texts.total}</dt>
          <dd>{texts.about(formatRoughly(total, language))}</dd>
        </div>
        {(["goal", "instructions", "list", "rest"] as const).map((part) => (
          <div key={part}>
            <dt>{texts[part]}</dt>
            <dd className="addend">{formatRoughly(share[part], language)}</dd>
          </div>
        ))}
      </dl>
      {hasMore && <p className="small dim">{texts.listed(LISTED.memory, LISTED.files)}</p>}
    </section>
  );
}

type NoteProps = {
  project: string;
  note: ProjectFile;
  /** Whether the conversation that it comes from is still there */
  hasSource: boolean;
  run: Props["run"];
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** What a note says, and which state of the file that is. `text` is null if it can't be corrected here */
type Shown = { text: string | null; updatedAt: string };

/** A note that opens in place. What it says is loaded only then. */
function Note({ project, note, hasSource, run, onChange, onError }: NoteProps) {
  const { memoryPart: texts, project: projectTexts } = useTexts();
  const origin = useOrigin();
  const { file, title, chatId, updatedAt, version } = note;
  const place = `${project} corrected ${file}`;
  /** What the user is rewriting. That stays until they are done, so that nobody's change is lost unseen. */
  const { value: begun, set: begin, finish } = useUnfinished<Shown | null>(place, null);
  const [open, setOpen] = useState(begun !== null);
  const [loaded, setLoaded] = useState<Shown>();
  const shown = begun ?? loaded;
  const writing = begun !== null;

  useEffect(() => {
    if (!open || writing) return;
    let current = true;
    fetchProjectFile(project, file, version).then(({ text, cut }) => {
      if (current) setLoaded({ text: cut ? null : text, updatedAt });
    }, onError);
    return () => {
      current = false;
    };
  }, [open, project, file, updatedAt, writing]);

  async function save(text: string): Promise<boolean> {
    if (!(await run(() => correctFile(project, file, text, shown!.updatedAt)))) return false;
    await onChange();
    setLoaded({ ...shown!, text });
    finish();
    return true;
  }

  async function remove() {
    if (await run(() => deleteProjectFile(project, file))) await onChange();
  }

  return (
    <details open={open} onToggle={({ currentTarget }) => setOpen(currentTarget.open)}>
      <summary>
        <b>{title}</b> <small>{origin(note)}</small>
      </summary>
      {shown?.text === null && <a href={projectLink(project, "files", file)}>{texts.long}</a>}
      {typeof shown?.text === "string" && !writing && (
        <>
          <div className="message assistant">
            <NoteText
              // Its title stands above it.
              text={shown.text.replace(/^\s*#+\s.*/, "")}
              file={file}
              linkTo={(other) => projectLink(project, "files", other)}
            />
          </div>
          <div className="choices">
            <button type="button" className="plain" onClick={() => begin(shown)}>
              {texts.rewrite}
            </button>
            {hasSource && (
              <a className="plain" href={chatLink(chatId!)}>
                {projectTexts.seeSource}
              </a>
            )}
            {version > 1 && (
              <a className="plain" href={projectLink(project, "files", file)}>
                {texts.versions}
              </a>
            )}
            <DeleteButton onDelete={remove} />
          </div>
        </>
      )}
      {writing && (
        <Rewriting
          place={`${place} text`}
          label={title}
          text={shown!.text!}
          required
          isOutdated={shown!.updatedAt !== updatedAt}
          onSave={save}
          onCancel={finish}
        />
      )}
    </details>
  );
}

type TellProps = Pick<Props, "project" | "models" | "usualEffort" | "onError">;

/** Tells tsukibito in words what to correct, in a new and therefore short conversation. */
function Tell({ project, models, usualEffort, onError }: TellProps) {
  const texts = useTexts().memoryPart;
  const { value: text, set: setText } = useUnfinished(`${project.id} told`, "", { lasting: true });
  const [chatId, setChatId] = useState<string>();
  const { id: model, efforts = [] } =
    models.find(({ id }) => id === project.managerModel) ?? models[0] ?? {};

  async function tell(event: SubmitEvent) {
    event.preventDefault();
    const order = text.trim();
    if (!order || !model) return;
    setText("");
    try {
      const id = await createChat(model, undefined, project.id);
      await sendMessage(id, { text: texts.order(order) }, model, closestEffort(project.managerEffort ?? usualEffort, efforts), []);
      setChatId(id);
    } catch (error) {
      setText(order);
      onError(error);
    }
  }

  return (
    <>
      {chatId && <Told key={chatId} chatId={chatId} />}
      <form className="add-given" onSubmit={(event) => void tell(event)}>
        <input
          value={text}
          placeholder={texts.tellExample}
          aria-label={texts.tell}
          onChange={({ target }) => setText(target.value)}
        />
        <button type="submit" disabled={!model}>
          {texts.send}
        </button>
      </form>
      <p className="small dim">{texts.tellHint}</p>
    </>
  );
}

/** What tsukibito makes of it */
function Told({ chatId }: { chatId: string }) {
  const texts = useTexts().memoryPart;
  const [chat, dispatch] = useReducer(applyChatEvent, emptyChat);
  useEffect(() => watchChat(chatId, dispatch, () => {}), [chatId]);

  const answer = chat.messages.findLast(({ role }) => role === "assistant");
  const isDone = !chat.running && (answer !== undefined || chat.error !== null);
  return (
    <div className="told" role="status">
      {isDone ? (
        <>
          {answer && <ReplyText text={answer.text} writing={false} />}
          {chat.error && <p className="alert">{chat.error}</p>}
        </>
      ) : (
        <p>{texts.telling}</p>
      )}
      <a className="plain" href={chatLink(chatId)}>
        {texts.open}
      </a>
    </div>
  );
}
