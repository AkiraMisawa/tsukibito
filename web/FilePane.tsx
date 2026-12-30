import { lazy, Suspense, useEffect, useState } from "react";
import type { FileBeside } from "../shared/namedFiles.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { fetchNamedFile, namedCopyLink, toProblem } from "./api.ts";
import { formatMoment } from "./dates.ts";
import { Edge } from "./Edge.tsx";
import { useLanguage, useTexts } from "./language.ts";
import type { OpenFile } from "./namedFiles.ts";
import { ShownFile } from "./SentView.tsx";
import { formatSize } from "./size.ts";
import { useEscape } from "./useEscape.ts";

const CodeText = lazy(() => import("./CodeText.tsx"));

type Props = {
  file: OpenFile;
  /** Loads the file again when it changes, because somebody can have written to it. */
  stamp: string;
  onClose: () => void;
};

/** A file that a message names, beside the conversation. It is for those that the app shows nowhere else. */
export function FilePane({ file: { chat, name }, stamp, onClose }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.project;
  const language = useLanguage();
  const [file, setFile] = useState<FileBeside | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  useEscape(onClose);

  useEffect(() => {
    let current = true;
    fetchNamedFile(chat, name).then(
      (file) => {
        if (!current) return;
        setFile(file);
        setProblem(null);
      },
      (error) => current && setProblem(toProblem(error)),
    );
    return () => {
      current = false;
    };
  }, [chat, name, stamp]);

  const title = file?.name ?? name;
  const { close } = allTexts.checks;
  return (
    <aside className="panel pane beside file-pane" aria-label={title}>
      <Edge of="file" />
      <header>
        <h2 title={name}>{title}</h2>
        <button type="button" className="icon" aria-label={close} title={`${close} (Esc)`} onClick={onClose}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" />
          </svg>
        </button>
      </header>
      <div className="scroll">
        {problem && <p className="notice">{explain(allTexts, problem)}</p>}
        {!problem && file && (
          <>
            <div className="file-bar">
              <small>
                {[file.inCopy, formatMoment(file.modifiedAt, language), formatSize(file.size, language)]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              <div className="choices">
                <a className="plain" href={namedCopyLink(chat, name)} download={file.name}>
                  {texts.save}
                </a>
              </div>
            </div>
            {isCode(file) ? (
              <>
                {file.cut && <p className="notice">{texts.cut}</p>}
                <Suspense>
                  <CodeText name={file.name} text={file.text!} lines={file.lines} />
                </Suspense>
              </>
            ) : (
              <ShownFile name={file.name} address={namedCopyLink(chat, name)} isImage={file.isImage} shown={file} />
            )}
          </>
        )}
      </div>
    </aside>
  );
}

/** Whoever goes to a line wants to see it as it is written. */
const isCode = ({ name, text, lines }: FileBeside) => text !== null && (!!lines || !/\.(?:md|[ct]sv)$/i.test(name));
