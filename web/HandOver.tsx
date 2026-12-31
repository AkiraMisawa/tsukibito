import { useId, useState } from "react";
import { fetchHandOverFolder, fetchProjectBytes, handOver } from "./api.ts";
import { useTexts } from "./language.ts";
import { settingsLink } from "./place.ts";

type Props = {
  project: string;
  file: string;
  version: number;
  /** What to give instead of the file. Empty for all other files, or if not all of it is shown */
  made: Made[];
  /** Opens the window of the browser for printing. Not set where that makes no sense */
  onPrint?: () => Promise<void>;
  onError: (error: unknown) => void;
};

const ENDINGS = { asDocument: ".docx", asSlides: ".pptx", asPaper: ".pdf", asPage: ".html", asPicture: ".png", asWorkbook: ".xlsx" };

/** What is made of a file that others can't open, as it is shown */
export type Made = { kind: keyof typeof ENDINGS; make: () => Promise<Blob> };

/** What others get. Without a kind, the file as it is */
type Form = { name: string; kind?: Made["kind"]; make: () => Promise<Blob> };

/** Gives a file to somebody who doesn't have the app, in a form that they can open */
export function HandOver({ project, file, version, made, onPrint, onError }: Props) {
  const id = useId();
  const texts = useTexts().project.handOver;
  /** null if the settings name none */
  const [folder, setFolder] = useState<string | null>();
  /** What has come of putting one there. Without a path, there is another file of this name */
  const [put, setPut] = useState<{ form: Form; path: string | null } | null>(null);
  const name = file.split("/").at(-1)!;
  const fetchBytes = (kind: "workbook" | "copy") => fetchProjectBytes(project, kind, file, version);
  const others: Made[] = /\.csv$/i.test(file) ? [{ kind: "asWorkbook", make: () => fetchBytes("workbook") }] : made;
  const forms = others.map(({ kind, make }): Form => ({ name: name.replace(/\.[^.]+$/, ENDINGS[kind]), kind, make }));
  /** What others can open as it is has a button of its own to save it. */
  const given = forms.length > 0 ? forms : [{ name, make: () => fetchBytes("copy") }];

  async function save({ name, make }: Form) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await make());
    link.download = name;
    link.click();
    // The browser has it by then.
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }

  async function putThere(form: Form, replace: boolean) {
    setPut({ form, path: await handOver(form.name, await form.make(), replace) });
  }

  function open() {
    setPut(null);
    fetchHandOverFolder().then(setFolder, onError);
  }

  return (
    <>
      <button type="button" className="plain" popoverTarget={id}>
        {texts.title}
      </button>
      <div
        id={id}
        popover="auto"
        role="group"
        aria-label={texts.title}
        className="hand-over"
        onToggle={({ newState }) => newState === "open" && open()}
      >
        {forms.map((form) => (
          <button key={form.name} type="button" onClick={() => void save(form).catch(onError)}>
            {texts.save(form.name)}
            <small>{texts[form.kind!]}</small>
          </button>
        ))}
        {onPrint && (
          <button type="button" onClick={() => void onPrint().catch(onError)}>
            {texts.print}
            <small>{texts.printHint}</small>
          </button>
        )}
        {folder &&
          given.map((form) => (
            <button key={form.name} type="button" onClick={() => void putThere(form, false).catch(onError)}>
              {texts.put(form.name)}
              <small>{folder}</small>
            </button>
          ))}
        {folder === null && (
          <a href={settingsLink}>
            {texts.chooseFolder}
            <small>{texts.chooseFolderHint}</small>
          </a>
        )}
        {put && (
          <p role="status">
            {put.path === null ? texts.exists(put.form.name) : texts.isThere(put.path)}{" "}
            {put.path === null && (
              <button type="button" className="plain" onClick={() => void putThere(put.form, true).catch(onError)}>
                {texts.replace}
              </button>
            )}
          </p>
        )}
      </div>
    </>
  );
}
