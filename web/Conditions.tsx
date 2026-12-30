import { useState, type KeyboardEvent, type SubmitEvent } from "react";
import { isWanted, MAX_CONDITION, type Condition, type ConditionList } from "../shared/conditions.ts";
import { Edge } from "./Edge.tsx";
import { useTexts } from "./language.ts";
import { usePeople } from "./people.ts";
import { Rewriting } from "./Rewriting.tsx";
import { useEscape } from "./useEscape.ts";
import { useUnfinished } from "./unfinished.ts";

type BoxProps = {
  list: ConditionList;
  /** The id of the conversation */
  chatId: string;
  /** Who works on it */
  name: string;
  /** Whether they do so right now */
  running: boolean;
  /** The id of the one beside the conversation */
  shown?: string;
  onShow: (id: string) => void;
  /** Says whether it was saved. Missing once the work is over */
  onAdd?: (what: string) => Promise<boolean>;
};

/** What has to hold before the work counts as done, in the conversation */
export function ConditionBox({ list, chatId, name, running, shown, onShow, onAdd }: BoxProps) {
  const texts = useTexts().conditions;
  const describe = useDescription(name);
  return (
    <section className="condition-box" aria-label={texts.title}>
      <p className="dim small">{texts.title}</p>
      <ul>
        {list.conditions.filter(isWanted).map((condition) => (
          <li key={condition.id}>
            <button type="button" aria-current={condition.id === shown} onClick={() => onShow(condition.id)}>
              {condition.what}
            </button>
            <small>{describe(condition)}</small>
          </li>
        ))}
      </ul>
      {onAdd && <Adding place={`${chatId} condition`} onAdd={onAdd} />}
      {onAdd && list.changed && !running && <p className="small">{texts.toldLater(name)}</p>}
    </section>
  );
}

type AddingProps = { place: string } & Required<Pick<BoxProps, "onAdd">>;

function Adding({ place, onAdd }: AddingProps) {
  const texts = useTexts().conditions;
  const { value: what, set: setWhat, finish } = useUnfinished(place, "", { lasting: true });
  const [opened, setOpened] = useState(false);
  const [saving, setSaving] = useState(false);

  function close() {
    finish();
    setOpened(false);
  }

  async function add(event: SubmitEvent) {
    event.preventDefault();
    setSaving(true);
    if (!what.trim() || (await onAdd(what))) close();
    setSaving(false);
  }

  function leave(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    // It is meant for this field and not for what stands beside the conversation.
    event.preventDefault();
    close();
  }

  if (!opened && !what) {
    return (
      <button type="button" className="plain" onClick={() => setOpened(true)}>
        {texts.add}
      </button>
    );
  }
  return (
    <form onSubmit={(event) => void add(event)}>
      <input
        autoFocus={opened}
        aria-label={texts.added}
        placeholder={texts.example}
        maxLength={MAX_CONDITION}
        value={what}
        onChange={({ target }) => setWhat(target.value)}
        onKeyDown={leave}
      />
      <button type="submit" disabled={saving}>
        {texts.addThis}
      </button>
    </form>
  );
}

type PaneProps = {
  condition: Condition;
  chatId: string;
  name: string;
  /** Says whether it was saved. Once the work is over, it is missing, and nothing changes any more */
  onRewrite?: (what: string) => Promise<boolean>;
  onDrop: () => void;
  onClose: () => void;
};

/** One of them, beside the conversation */
export function ConditionPane({ condition, chatId, name, onRewrite, onDrop, onClose }: PaneProps) {
  const texts = useTexts().conditions;
  const describe = useDescription(name);
  const { id, what } = condition;
  const place = `${chatId} condition ${id}`;
  const { value: writing, set: setWriting } = useUnfinished(`${place} writing`, false);
  useEscape(onClose);

  async function save(text: string): Promise<boolean> {
    const isSaved = await onRewrite!(text);
    if (isSaved) setWriting(false);
    return isSaved;
  }

  return (
    <aside className="panel pane beside condition" aria-label={texts.title}>
      <Edge of="pane" />
      <header>
        <h2>{texts.title}</h2>
        <button type="button" className="icon" aria-label={texts.close} title={`${texts.close} (Esc)`} onClick={onClose}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" />
          </svg>
        </button>
      </header>
      <div className="scroll">
        {writing && onRewrite ? (
          <Rewriting
            place={`${place} text`}
            label={texts.added}
            text={what}
            required
            onSave={save}
            onCancel={() => setWriting(false)}
          />
        ) : (
          <>
            <h3>{what}</h3>
            <p className="dim small">{describe(condition)}</p>
            {onRewrite && (
              <div className="choices">
                <button type="button" className="plain" onClick={() => setWriting(true)}>
                  {texts.rewrite}
                </button>
                <button type="button" className="plain" onClick={onDrop}>
                  {texts.drop}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

/** How a condition is verified, and who wants it */
function useDescription(name: string): (condition: Condition) => string {
  const texts = useTexts().conditions;
  const people = usePeople();
  return ({ how = texts.howLater(name), from }) => {
    return `${how} · ${"user" in from ? texts.fromUser : texts.fromExpert(people(from.expert).name)}`;
  };
}
