import { useId, useState } from "react";
import { fetchHandOverFolder, fetchProjectBytes, handOver } from "./api.ts";
import { useTexts } from "./language.ts";
import { settingsLink } from "./place.ts";

type Props = {
  project: string;
  file: string;
  version: number;
  /** What to give instead of the file. null for all other files, or if not all of it is shown */
  made: Made | null;
  onError: (error: unknown) => void;
};

const ENDINGS = { asPage: ".html", asPicture: ".png" };

/** What is made of a file that others can't open, as it is shown */
export type Made = { kind: keyof typeof ENDINGS; make: () => Promise<Blob> };

/** Gives a file to somebody who doesn't have the app, in a form that they can open */
export function HandOver({ project, file, version, made, onError }: Props) {
  const id = useId();
  const texts = useTexts().project.handOver;
  /** null if the settings name none */
  const [folder, setFolder] = useState<string | null>();
  /** What has come of putting it there. Without a path, there is another file of this name */
  const [put, setPut] = useState<{ path: string | null } | null>(null);
  const isTable = /\.csv$/i.test(file);
  const name = file.split("/").at(-1)!;
  const given = name.replace(/\.[^.]+$/, (end) => (made ? ENDINGS[made.kind] : isTable ? ".xlsx" : end));

  const make = async () =>
    made ? made.make() : fetchProjectBytes(project, isTable ? "workbook" : "copy", file, version);

  async function save() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await make());
    link.download = given;
    link.click();
    // The browser has it by then.
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }

  async function putThere(replace: boolean) {
    setPut({ path: await handOver(given, await make(), replace) });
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
        {given !== name && (
          <button type="button" onClick={() => void save().catch(onError)}>
            {texts.save(given)}
            <small>{texts[made?.kind ?? "asWorkbook"]}</small>
          </button>
        )}
        {folder && (
          <button type="button" onClick={() => void putThere(false).catch(onError)}>
            {texts.put(given)}
            <small>{folder}</small>
          </button>
        )}
        {folder === null && (
          <a href={settingsLink}>
            {texts.chooseFolder}
            <small>{texts.chooseFolderHint}</small>
          </a>
        )}
        {put && (
          <p role="status">
            {put.path === null ? texts.exists(given) : texts.isThere(put.path)}{" "}
            {put.path === null && (
              <button type="button" className="plain" onClick={() => void putThere(true).catch(onError)}>
                {texts.replace}
              </button>
            )}
          </p>
        )}
      </div>
    </>
  );
}
