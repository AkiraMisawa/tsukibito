import { useId, useState, type ReactNode } from "react";
import type { Texts } from "../shared/locales/index.ts";
import type { ProjectFile } from "../shared/projects.ts";
import type { PullRequest } from "../shared/pullRequests.ts";
import { useTexts } from "./language.ts";
import { projectLink } from "./place.ts";
import { PullRequestIcon } from "./PullRequestIcon.tsx";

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
            <PullRequestIcon state={stateOfAll(pullRequests)} />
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

/** They count as merged once none is open, unless all were closed. */
function stateOfAll(pullRequests: PullRequest[]): PullRequest["state"] {
  const has = (wanted: PullRequest["state"]) => pullRequests.some(({ state }) => state === wanted);
  return has("open") ? "open" : has("merged") ? "merged" : "closed";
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
          <PullRequestIcon state="merged" />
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
      <PullRequestIcon state={state} />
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

function FileIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3.5 1.8h5.5l3.5 3.5v8.9h-9zM9 1.8v3.5h3.5" />
    </svg>
  );
}
