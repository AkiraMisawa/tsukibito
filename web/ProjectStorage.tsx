import { useState } from "react";
import type { FileRoom } from "../shared/projects.ts";
import { useLanguage, useTexts } from "./language.ts";
import { formatSize } from "./size.ts";

type Props = {
  files: FileRoom[];
  /** Bytes of what is attached in the conversations of the project */
  attached: number;
  /** Deletes the earlier versions. null if the project can't be changed */
  onClean: (() => Promise<void>) | null;
};

const total = (counts: number[]) => counts.reduce((sum, count) => sum + count, 0);

/** How much room a project takes and what for, at the end of the pane */
export function ProjectStorage({ files, attached, onClean }: Props) {
  const texts = useTexts().project.storage;
  const { cancel } = useTexts().chats;
  const language = useLanguage();
  const [isOpen, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const size = (bytes: number) => formatSize(bytes, language);
  const former = total(files.map((file) => file.former));
  const versions = total(files.map((file) => file.versions));
  const parts = [
    { look: "of-now", name: texts.now, bytes: total(files.map(({ now }) => now)) },
    { look: "of-before", name: texts.former(versions), bytes: former },
    { look: "of-messages", name: texts.attached, bytes: attached },
  ];

  return (
    <div className="storage small">
      {isOpen && (
        <div>
          <ul>
            {parts.map(({ look, name, bytes }) => (
              <li key={look}>
                <i className={look} />
                {name}
                {look === "of-before" && versions > 0 && onClean && !asking && (
                  <button type="button" className="plain" onClick={() => setAsking(true)}>
                    {texts.clean}
                  </button>
                )}
                <b>{size(bytes)}</b>
              </li>
            ))}
          </ul>
          {asking && (
            <div className="notice">
              <p>{texts.warning(versions)}</p>
              <div className="choices">
                <button
                  type="button"
                  className="alert"
                  onClick={() => {
                    setAsking(false);
                    void onClean!();
                  }}
                >
                  {texts.confirm(size(former))}
                </button>
                <button type="button" autoFocus onClick={() => setAsking(false)}>
                  {cancel}
                </button>
              </div>
            </div>
          )}
          <p className="dim">{texts.hint}</p>
        </div>
      )}
      <button
        type="button"
        className="plain"
        aria-expanded={isOpen}
        onClick={() => {
          setOpen(!isOpen);
          setAsking(false);
        }}
      >
        <span>
          {texts.title} <b>{size(total(parts.map(({ bytes }) => bytes)))}</b>
        </span>
        <span className="shares" aria-hidden="true">
          {parts.map(({ look, bytes }) => (
            <i key={look} className={look} style={{ flexGrow: bytes }} />
          ))}
        </span>
        <span className="dim">{isOpen ? texts.close : texts.open}</span>
      </button>
    </div>
  );
}
