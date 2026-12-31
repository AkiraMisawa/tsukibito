import { useEffect, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import type { Lines } from "../shared/namedFiles.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { nameOf, type SentFile, type ShownFile as Shown } from "../shared/projects.ts";
import { fetchProjectFile, fetchSent, keepAttached, projectCopyLink, toProblem } from "./api.ts";
import { useGo } from "./beside.ts";
import { formatMoment } from "./dates.ts";
import { Content } from "./FileView.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { chatLink, projectLink } from "./place.ts";
import { formatSize } from "./size.ts";

type Props = {
  project: string;
  /** As the project calls it */
  file: string;
  /** All conversations of the project */
  chats: ChatSummary[];
  /** Loads the files of the project again. */
  onFiles: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** A file that came with a message, to look at */
export function SentView({ project, file, chats, onFiles, onError }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.project;
  const go = useGo();
  const language = useLanguage();
  const [view, setView] = useState<{ sent: SentFile | undefined; shown: Shown } | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const name = nameOf(file);

  useEffect(() => {
    let current = true;
    Promise.all([fetchSent(project), fetchProjectFile(project, file)]).then(
      ([all, shown]) => current && setView({ sent: all.find((each) => each.file === file), shown }),
      (error) => current && setProblem(toProblem(error)),
    );
    return () => {
      current = false;
    };
  }, [project, file]);

  async function keep(chatId: string) {
    try {
      const kept = await keepAttached(project, chatId, name);
      await onFiles();
      go(projectLink(project, "files", kept.file));
    } catch (error) {
      onError(error);
    }
  }

  if (problem) return <p className="notice">{explain(allTexts, problem)}</p>;
  if (!view) return null;
  const { sent, shown } = view;
  const title = chats.find(({ id }) => id === sent?.chatId)?.title;
  const address = projectCopyLink(project, file);
  return (
    <>
      <div className="file-bar">
        {sent && (
          <small>
            {[title, formatMoment(sent.attachedAt, language), formatSize(sent.size, language)].filter(Boolean).join(" · ")}
          </small>
        )}
        <div className="choices">
          {sent && (
            <>
              <a className="plain" href={chatLink(sent.chatId)}>
                {texts.seeSource}
              </a>
              <button type="button" className="plain" onClick={() => void keep(sent.chatId)}>
                {texts.adding.keep}
              </button>
            </>
          )}
          <a className="plain" href={address} download={name}>
            {texts.save}
          </a>
        </div>
      </div>
      <ShownFile name={file} address={address} isImage={sent?.isImage ?? false} shown={shown} />
    </>
  );
}

type ShownProps = {
  name: string;
  /** Where the file is as it is */
  address: string;
  isImage: boolean;
  shown: Shown;
  /** Marks them. */
  lines?: Lines;
};

/** A file that the user can only read here */
export function ShownFile({ name, address, isImage, shown: { text, cut }, lines }: ShownProps) {
  const texts = useTexts().project;
  if (isImage) return <img className="sent-picture" src={address} alt={nameOf(name)} />;
  if (text === null) return <p>{texts.notText}</p>;
  return (
    <>
      {cut && <p className="notice">{texts.cut}</p>}
      <div className="assistant">
        <Content
          file={name}
          text={text}
          cut={cut}
          // The app doesn't look for what a text leads to.
          linkTo={() => location.hash}
          rewritable={false}
          onSelect={() => {}}
          lines={lines}
        />
      </div>
    </>
  );
}
