import { useEffect, useRef, useState } from "react";
import type { FileBeside } from "../shared/namedFiles.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { fetchNamedFile, namedCopyLink, toProblem } from "./api.ts";
import { formatMoment } from "./dates.ts";
import { Edge } from "./Edge.tsx";
import { useLanguage, useTexts } from "./language.ts";
import type { OpenFile } from "./namedFiles.ts";
import type { Offer } from "./parts.ts";
import { PointContext } from "./pointing.ts";
import { ShownFile } from "./SentView.tsx";
import { formatSize } from "./size.ts";
import { useEscape } from "./useEscape.ts";
import { isCovering, usePointer } from "./usePointed.ts";

type Props = {
  file: OpenFile;
  /** Loads the file again when it changes, because somebody can have written to it. */
  stamp: string;
  /** Gets what the user can call "this" */
  offer: Offer;
  /** `hasCovered` is whether it stood over the conversation. */
  onClose: (hasCovered: boolean) => void;
};

/** A file that a message names, beside the conversation. It is for those that the app shows nowhere else. */
export function FilePane({ file: { chat, name }, stamp, offer, onClose }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.project;
  const language = useLanguage();
  const [file, setFile] = useState<FileBeside | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const pane = useRef<HTMLElement>(null);
  const close = () => onClose(isCovering(pane.current!));
  useEscape(close);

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
  const { close: closeText } = allTexts.checks;
  const select = usePointer({ offer, open: name, title, view: pane });
  return (
    <aside className="panel pane beside file-pane" aria-label={title} ref={pane}>
      <Edge of="file" />
      <header>
        <h2 title={name}>{title}</h2>
        <button type="button" className="icon" aria-label={closeText} title={`${closeText} (Esc)`} onClick={close}>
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
            <PointContext value={select}>
              <ShownFile
                name={file.name}
                address={namedCopyLink(chat, name)}
                isImage={file.isImage}
                shown={file}
                lines={file.lines}
              />
            </PointContext>
          </>
        )}
      </div>
    </aside>
  );
}
