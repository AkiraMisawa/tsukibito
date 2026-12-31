import { useEffect, useRef, useState, type ReactNode } from "react";
import type { TemplateProgram } from "../shared/config.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { toProblem } from "./api.ts";
import { knowsPaths, toChosen } from "./chosen.ts";
import { useTexts } from "./language.ts";
import { openTemplate } from "./templates.ts";

const ENDINGS: Record<TemplateProgram, string> = { powerpoint: ".pptx,.potx", word: ".docx,.dotx" };

type Props = { program: TemplateProgram; label: string; children: ReactNode; onChoose: (path: string) => void };

/** The field for the path of a template. A browser doesn't tell where a chosen file is, so that only the desktop app can offer that. */
export function TemplateField({ program, label, children, onChoose }: Props) {
  const texts = useTexts().settings;
  const picker = useRef<HTMLInputElement>(null);
  if (!knowsPaths()) return children;
  return (
    <div className="with-choice">
      {children}
      <button type="button" className="plain" onClick={() => picker.current!.click()}>
        {texts.chooseFile}
      </button>
      <input
        ref={picker}
        type="file"
        hidden
        accept={ENDINGS[program]}
        aria-label={`${label}: ${texts.chooseFile}`}
        onChange={({ target }) => {
          const path = target.files![0] && toChosen(target.files![0]).path;
          target.value = "";
          if (path) onChoose(path);
        }}
      />
    </div>
  );
}

/** Whether a template can be used, so that the user doesn't find out only when they hand something over */
export function TemplateState({ program }: { program: TemplateProgram }) {
  const texts = useTexts();
  const [state, setState] = useState<"works" | Problem | null>(null);

  useEffect(() => {
    let isGone = false;
    const set = (state: "works" | Problem) => !isGone && setState(state);
    openLater(program).then(() => set("works"), (error) => set(toProblem(error)));
    return () => {
      isGone = true;
    };
  }, [program]);

  if (!state) return null;
  if (state === "works") return <p className="dim">{texts.settings.templateWorks}</p>;
  return <p className="alert">{explain(texts, state)}</p>;
}

async function openLater(program: TemplateProgram): Promise<unknown> {
  if (program === "word") return openTemplate(program, (await import("./office/reportTemplate.ts")).readReportTemplate);
  return openTemplate(program, (await import("./office/deckTemplate.ts")).readDeckTemplate);
}
