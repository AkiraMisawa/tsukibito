import { useId, useState, type ReactNode } from "react";
import type { Texts } from "../shared/locales/index.ts";
import type { ProjectFile } from "../shared/projects.ts";
import type { PullRequest } from "../shared/pullRequests.ts";
import { useTexts } from "./language.ts";
import { projectLink } from "./place.ts";

/**
 * What a request has made so far, above its input: what stands in `children`, and its pull requests.
 * One is a link, several are a list to open.
 */
export function Made({ pullRequests, children }: { pullRequests: PullRequest[]; children?: ReactNode }) {
  const id = useId();
  const texts = useTexts().project.made;
  const [first, ...others] = pullRequests;
  if (!first) return children && <div className="made">{children}</div>;
  const open = pullRequests.filter(({ state }) => state === "open").length;
  const label = texts.pullRequests(pullRequests.length);
  return (
    <div className="made">
      {children}
      {others.length === 0 ? (
        <PullRequestLink pullRequest={first} />
      ) : (
        <>
          <button type="button" className="made-item" popoverTarget={id}>
            <BranchIcon merged={open === 0} />
            {label}
            <small>{texts.open(open)}</small>
          </button>
          <ul id={id} popover="auto" className="made-list" aria-label={label}>
            <PullRequestItems pullRequests={pullRequests} />
          </ul>
        </>
      )}
    </div>
  );
}

type PartsProps = {
  /** The id of the project that the files are in */
  project: string;
  files: ProjectFile[];
  pullRequests: PullRequest[];
};

/**
 * What a request has made, below it in a list. Merged pull requests are only counted until the
 * user asks for them.
 */
export function MadeParts({ project, files, pullRequests }: PartsProps) {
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
        <button type="button" className="made-item" aria-expanded={isListed} onClick={() => setListed(!isListed)}>
          <BranchIcon merged />
          {texts.merged(merged.length)}
        </button>
      )}
      {files.map((file) => (
        <FileLink key={file.file} project={project} file={file} />
      ))}
      {isListed && (
        <ul className="made-list">
          <PullRequestItems pullRequests={merged} />
        </ul>
      )}
    </div>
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

export function PullRequestLink({ pullRequest, withTitle = false }: PullRequestLinkProps) {
  const texts = useTexts();
  const { url, repository, number, title, state, checks, conflicts, needsWork } = pullRequest;
  const isBlocked = state === "open" && (checks === "failed" || conflicts);
  const look = isBlocked ? "alert" : needsWork ? "needy" : undefined;
  return (
    <a className="made-item" href={url} target="_blank" rel="noreferrer" title={title}>
      <BranchIcon merged={state === "merged"} />
      <b>{texts.review.name(repository, number)}</b>
      {withTitle && title && <span>{title}</span>}
      <small className={look}>{describeStanding(pullRequest, texts)}</small>
    </a>
  );
}

/** What the user has to know about a pull request, in a few words */
export function describeStanding(pullRequest: PullRequest, { pullRequest: texts, merge: { planned } }: Texts): string {
  const { state, checks, failed, comments, approved, conflicts, merge } = pullRequest;
  if (state !== "open") return texts[state];
  return [
    checks === "failed" ? texts.failed(failed) : checks && !(checks === "passed" && conflicts) && texts[checks],
    conflicts && texts.conflicts,
    comments > 0 && texts.comments(comments),
    approved && texts.approved,
    merge.waitsFor && planned,
  ]
    .filter(Boolean)
    .join(" · ") || texts.open;
}

function FileLink({ project, file: { file, title } }: { project: string; file: ProjectFile }) {
  return (
    <a className="made-item" href={projectLink(project, "files", file)}>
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
