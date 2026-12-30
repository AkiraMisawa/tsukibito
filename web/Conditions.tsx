import { useState, type KeyboardEvent, type SubmitEvent } from "react";
import { isWanted, MAX_CONDITION, standingOf, type Condition, type ConditionList, type Standing } from "../shared/conditions.ts";
import { Edge } from "./Edge.tsx";
import { EvidenceList } from "./Evidence.tsx";
import { useTexts } from "./language.ts";
import { usePeople } from "./people.ts";
import { Rewriting } from "./Rewriting.tsx";
import { FailedMark, StateMark } from "./State.tsx";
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
  const wanted = list.conditions.filter(isWanted);
  const verified = wanted.filter((condition) => standingOf(condition) === "verified").length;
  return (
    <section className="condition-box" aria-label={texts.title}>
      <p className="dim small">
        <span>{texts.title}</span>
        {wanted.length > 0 && <span>{texts.verified(verified, wanted.length)}</span>}
      </p>
      <ul>
        {wanted.map((condition) => {
          const standing = standingOf(condition);
          return (
            <li key={condition.id} className={standing}>
              <StandingMark standing={standing} />
              <button type="button" aria-current={condition.id === shown} onClick={() => onShow(condition.id)}>
                {condition.what}
              </button>
              <small>
                {standing === "open" && describe(condition)}
                {standing === "outdated" && texts.changedSince}
                {(standing === "verified" || standing === "failed") && (condition.evidence!.at(-1)!.said || texts.evidence.looked)}
              </small>
            </li>
          );
        })}
      </ul>
      {onAdd && <Adding place={`${chatId} condition`} onAdd={onAdd} />}
      {onAdd && list.changed && !running && <p className="small">{texts.toldLater(name)}</p>}
    </section>
  );
}

function StandingMark({ standing }: { standing: Standing }) {
  const label = useTexts().conditions.standings[standing];
  if (standing === "failed") return <FailedMark label={label} />;
  return <StateMark state={standing === "verified" ? "done" : "queued"} label={label} />;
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
  onChange?: (change: { what: string } | { how: string }) => Promise<boolean>;
  onDrop: () => void;
  onClose: () => void;
  /** Set while the user is asked to look themselves. `what` they should look at, if somebody has said it */
  look?: { what?: string; onLook: (id: string, seen: { holds: boolean; said: string }) => Promise<boolean> };
};

/** One of them, beside the conversation, with what shows whether it holds */
export function ConditionPane({ condition, chatId, name, onChange, onDrop, onClose, look }: PaneProps) {
  const texts = useTexts().conditions;
  const describe = useDescription(name);
  const { id, what, how = "", evidence = [] } = condition;
  const place = `${chatId} condition ${id}`;
  /** What of it the user is writing */
  const { value: writing, set: setWriting } = useUnfinished<"what" | "how" | null>(`${place} writing`, null);
  useEscape(onClose);

  async function save(text: string): Promise<boolean> {
    const isSaved = await onChange!(writing === "how" ? { how: text } : { what: text });
    if (isSaved) setWriting(null);
    return isSaved;
  }

  return (
    <aside className="panel pane beside condition" aria-label={texts.evidence.title}>
      <Edge of="pane" />
      <header>
        <h2>{texts.evidence.title}</h2>
        <button type="button" className="icon" aria-label={texts.close} title={`${texts.close} (Esc)`} onClick={onClose}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" />
          </svg>
        </button>
      </header>
      <div className="scroll">
        {writing && onChange ? (
          <>
            {writing === "how" && <h3>{what}</h3>}
            <p className="dim small">{writing === "how" ? texts.way : texts.added}</p>
            <Rewriting
              key={writing}
              place={`${place} ${writing}`}
              label={writing === "how" ? texts.way : texts.added}
              text={writing === "how" ? how : what}
              required={writing === "what"}
              onSave={save}
              onCancel={() => setWriting(null)}
            />
          </>
        ) : (
          <>
            <h3>{what}</h3>
            <p className="dim small">{describe(condition)}</p>
            {look && <Looking place={`${place} seen`} what={look.what} onLook={(seen) => look.onLook(id, seen)} />}
            {onChange && !look && (
              <div className="choices">
                <button type="button" className="plain" onClick={() => setWriting("what")}>
                  {texts.rewrite}
                </button>
                <button type="button" className="plain" onClick={() => setWriting("how")}>
                  {texts.changeWay}
                </button>
                <button type="button" className="plain" onClick={onDrop}>
                  {texts.drop}
                </button>
              </div>
            )}
            {evidence.length === 0 && !look && <p className="dim">{onChange ? texts.evidence.later : texts.evidence.none}</p>}
            <EvidenceList evidence={evidence} name={name} />
          </>
        )}
      </div>
    </aside>
  );
}

type LookingProps = {
  place: string;
  what?: string;
  /** Says whether it was saved */
  onLook: (seen: { holds: boolean; said: string }) => Promise<boolean>;
};

/** The user looks themselves whether a condition holds. */
function Looking({ place, what, onLook }: LookingProps) {
  const texts = useTexts().conditions.look;
  const { value: said, set: setSaid, finish } = useUnfinished(place, "");
  const [saving, setSaving] = useState(false);

  async function save(holds: boolean) {
    setSaving(true);
    if (await onLook({ holds, said: said.trim() })) finish();
    setSaving(false);
  }

  return (
    <section className="looking" aria-label={texts.title}>
      <h4>{texts.title}</h4>
      {what && <p>{what}</p>}
      <label>
        <span className="dim small">{texts.what}</span>
        <input type="text" maxLength={MAX_CONDITION} value={said} onChange={({ target }) => setSaid(target.value)} />
      </label>
      <div className="choices">
        <button type="button" className="main" disabled={saving} onClick={() => void save(true)}>
          {texts.holds}
        </button>
        <button type="button" disabled={saving} onClick={() => void save(false)}>
          {texts.fails}
        </button>
      </div>
    </section>
  );
}

/** How a condition is verified, and who wants it */
function useDescription(name: string): (condition: Condition) => string {
  const texts = useTexts().conditions;
  const people = usePeople();
  return ({ how, isUsersWay, from }) => {
    const way = how === undefined ? texts.howLater(name) : isUsersWay ? texts.yourWay(how) : how;
    return `${way} · ${"user" in from ? texts.fromUser : texts.fromExpert(people(from.expert).name)}`;
  };
}
