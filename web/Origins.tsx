import { useCallback, useEffect, useState, type SubmitEvent } from "react";
import type { Origin, OriginState } from "../shared/projects.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { fetchOrigins, readOrigins, toProblem } from "./api.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";

const REFRESH_INTERVAL_MS = 3000;

type Props = {
  project: string;
  file: string;
  /** The sheets that a spreadsheet has now. Not set for other files */
  sheets?: string[];
  /** Waits until the user's own changes are saved. Returns false if they can't be. */
  settle?: () => Promise<boolean>;
  /** Called when the file has a new version. */
  onRead: () => Promise<void>;
};

/** Says where a file or its sheets come from, whether that has changed since, and reads it again. */
export function Origins({ project, file, sheets, settle, onRead }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.project.origin;
  const language = useLanguage();
  const [all, setAll] = useState<OriginState[]>([]);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** Whether the last reading brought nothing new */
  const [same, setSame] = useState(false);
  /** The sheet that gets another file */
  const [choosing, setChoosing] = useState<string | null>(null);

  const look = useCallback(async () => setAll(await fetchOrigins(project, file)), [project, file]);

  useEffect(() => {
    // If this fails once, the next attempt will do.
    const lookNow = () => void look().catch(() => {});
    lookNow();
    const timer = setInterval(() => !document.hidden && lookNow(), REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [look]);

  /** Returns whether it worked. */
  async function read(wanted: Pick<Origin, "sheet" | "path">[]): Promise<boolean> {
    setReading(true);
    setProblem(null);
    setSame(false);
    try {
      if (settle && !(await settle())) return false;
      const changed = await readOrigins(project, file, wanted);
      setSame(!changed);
      await Promise.all([look(), changed && onRead()]);
      return true;
    } catch (error) {
      setProblem(toProblem(error));
      return false;
    } finally {
      setReading(false);
    }
  }

  const origins = all.filter(({ sheet }) => sheet === undefined || sheets?.includes(sheet));
  if (origins.length === 0) return null;
  const newer = origins.filter(({ now, modifiedAt }) => now && now !== modifiedAt);
  const isGone = origins.some(({ now }) => now === null);
  const timeOf = (iso: string) => formatMoment(iso, language);

  const others = origins.filter(({ sheet }) => sheet !== undefined);
  const chosen = others.find(({ sheet }) => sheet === choosing);
  return (
    <>
      <div className={newer.length > 0 || isGone ? "notice choice" : "origins"}>
        <div>
          {origins.map(({ sheet, path, modifiedAt, now }) => (
            <div key={sheet ?? ""}>
              {sheet === undefined ? texts.copy : texts.sheet(sheet)} <span className="path">{path}</span>{" "}
              {texts.asOf(timeOf(modifiedAt))}
              {now === null && ` ${texts.gone}`}
              {now && now !== modifiedAt && ` ${texts.changed(timeOf(now))}`}
            </div>
          ))}
        </div>
        <div>
          {newer.length > 0 && (
            <button
              type="button"
              disabled={reading}
              onClick={() => void read(newer.map(({ sheet, path }) => ({ sheet, path })))}
            >
              {reading ? texts.reading : texts.readAgain}
            </button>
          )}
          {!chosen &&
            others.map(({ sheet }) => (
              <button key={sheet} type="button" className="plain" onClick={() => setChoosing(sheet!)}>
                {others.length > 1 ? texts.anotherFor(sheet!) : texts.another}
              </button>
            ))}
        </div>
      </div>
      {chosen && (
        <OtherFile
          key={choosing}
          path={chosen.path}
          reading={reading}
          onChoose={async (path) => (await read([{ sheet: chosen.sheet, path }])) && setChoosing(null)}
          onCancel={() => setChoosing(null)}
        />
      )}
      {same && <p className="origins">{texts.same}</p>}
      {problem && (
        <p className="notice error" role="alert">
          {explain(allTexts, problem)}
        </p>
      )}
    </>
  );
}

type OtherFileProps = {
  path: string;
  reading: boolean;
  onChoose: (path: string) => void;
  onCancel: () => void;
};

function OtherFile({ path, reading, onChoose, onCancel }: OtherFileProps) {
  const { origin: texts, givenPlaceholder } = useTexts().project;
  const [chosen, setChosen] = useState(path);

  function choose(event: SubmitEvent) {
    event.preventDefault();
    if (chosen.trim()) onChoose(chosen.trim());
  }

  return (
    <form className="add-given" onSubmit={choose}>
      <input
        value={chosen}
        aria-label={givenPlaceholder}
        // The user has asked for this field.
        autoFocus
        onChange={({ target }) => setChosen(target.value)}
      />
      <button type="submit" disabled={reading}>
        {reading ? texts.reading : texts.read}
      </button>
      <button type="button" className="plain" onClick={onCancel}>
        {texts.cancel}
      </button>
    </form>
  );
}
