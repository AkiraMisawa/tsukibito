import { useId, useState, type ReactNode } from "react";
import type { ProjectFile } from "../shared/projects.ts";
import type { PullRequest } from "../shared/pullRequests.ts";
import { useTexts } from "./language.ts";
import { projectLink } from "./place.ts";
import { describeStanding } from "./PullRequestLine.tsx";

type Props = {
  /** The id of the project that the files are in */
  project?: string;
  files: ProjectFile[];
  pullRequests: PullRequest[];
};

/** What a request has made so far, above its input. One thing is a link, several are a list to open. */
export function Made({ project, files, pullRequests }: Props) {
  const texts = useTexts().project.made;
  if (files.length + pullRequests.length === 0) return null;
  const open = pullRequests.filter(({ state }) => state === "open").length;
  return (
    <div className="made">
      {files.length === 1 && <FileLink project={project!} file={files[0]!} />}
      {files.length > 1 && (
        <Opener label={texts.files(files.length)} icon={<FileIcon />}>
          {files.map((file) => (
            <li key={file.file}>
              <FileLink project={project!} file={file} />
            </li>
          ))}
        </Opener>
      )}
      {/* One that needs work has a line of its own. */}
      {pullRequests.length === 1 && !pullRequests[0]!.needsWork && (
        <PullRequestLink pullRequest={pullRequests[0]!} />
      )}
      {pullRequests.length > 1 && (
        <Opener
          label={texts.pullRequests(pullRequests.length)}
          detail={texts.open(open)}
          icon={<BranchIcon merged={open === 0} />}
        >
          <PullRequestItems pullRequests={pullRequests} />
        </Opener>
      )}
    </div>
  );
}

/** The same below a request in a list. Merged pull requests are only counted until the user asks for them. */
export function MadeParts({ project, files, pullRequests }: Props) {
  const texts = useTexts().project.made;
  const [isListed, setListed] = useState(false);
  if (files.length + pullRequests.length === 0) return null;
  const merged = pullRequests.filter(({ state }) => state === "merged");
  return (
    <div className="made">
      {pullRequests
        .filter(({ state }) => state !== "merged")
        .map((each) => (
          <PullRequestLink key={each.url} pullRequest={each} />
        ))}
      {merged.length > 0 && (
        <button type="button" className="part" aria-expanded={isListed} onClick={() => setListed(!isListed)}>
          <BranchIcon merged />
          {texts.merged(merged.length)}
        </button>
      )}
      {files.map((file) => (
        <FileLink key={file.file} project={project!} file={file} />
      ))}
      {isListed && (
        <ul className="made-list">
          <PullRequestItems pullRequests={merged} />
        </ul>
      )}
    </div>
  );
}

type OpenerProps = { label: string; detail?: string; icon: ReactNode; children: ReactNode };

/** A button with a list that closes by itself when the user goes elsewhere */
function Opener({ label, detail, icon, children }: OpenerProps) {
  const id = useId();
  return (
    <>
      <button type="button" className="part" popoverTarget={id}>
        {icon}
        {label}
        {detail && <small>{detail}</small>}
      </button>
      <ul id={id} popover="auto" className="made-list" aria-label={label}>
        {children}
      </ul>
    </>
  );
}

function PullRequestItems({ pullRequests }: { pullRequests: PullRequest[] }) {
  return pullRequests
    .toSorted((a, b) => Number(b.state === "open") - Number(a.state === "open"))
    .map((each) => (
      <li key={each.url}>
        <PullRequestLink pullRequest={each} withTitle />
      </li>
    ));
}

type PullRequestLinkProps = { pullRequest: PullRequest; withTitle?: boolean };

function PullRequestLink({ pullRequest, withTitle = false }: PullRequestLinkProps) {
  const texts = useTexts();
  const { url, repository, number, title, state } = pullRequest;
  return (
    <a className="part" href={url} target="_blank" rel="noreferrer" title={title}>
      <BranchIcon merged={state === "merged"} />
      <b>{texts.review.name(repository, number)}</b>
      {withTitle && title && <span>{title}</span>}
      <small>{describeStanding(pullRequest, texts)}</small>
    </a>
  );
}

function FileLink({ project, file: { file, title } }: { project: string; file: ProjectFile }) {
  return (
    <a className="part" href={projectLink(project, "files", file)}>
      <FileIcon />
      <span>{title}</span>
    </a>
  );
}

function BranchIcon({ merged }: { merged: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="4.5" cy="3.5" r="1.8" />
      <circle cx="4.5" cy="12.5" r="1.8" />
      <circle cx="11.5" cy={merged ? 8.5 : 12.5} r="1.8" />
      <path d={merged ? "M4.5 5.3v5.4M4.5 5.3c0 2.5 2.5 3.2 5.2 3.2" : "M4.5 5.3v5.4M11.5 10.7V6a2.5 2.5 0 0 0-2.5-2.5H7.5"} />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3.5 1.8h5.5l3.5 3.5v8.9h-9zM9 1.8v3.5h3.5" />
    </svg>
  );
}
