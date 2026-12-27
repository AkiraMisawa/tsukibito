import { useEffect, useState } from "react";
import type { Unshared } from "../shared/sharing.ts";
import { fetchUnshared, proposeFiles } from "./api.ts";
import { ChangedFile, FEW_FILES } from "./ChangeView.tsx";
import { useTexts } from "./language.ts";
import { secretsLink } from "./place.ts";

type Props = {
  id: string;
  /** Whether it is the shared one, and not an own one with the same name */
  shared: boolean;
  /** null when the user tries again */
  onError: (error: unknown) => void;
};

/** What the others don't have of an expert yet, and a way to propose it to them */
export function ShareExpert({ id, shared, onError }: Props) {
  const texts = useTexts().sharing;
  const [state, setState] = useState<Unshared | null>(null);
  /** The paths that the user wants to share. null while the files are not shown */
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchUnshared(id).then(setState, onError);
  }, [id]);

  // There is no shared repository, or an own expert has nothing that could be shared.
  if (!state || (!state.isKnown && state.files.length === 0)) return null;
  const { version, isKnown, files, proposal } = state;
  const open = files.filter(({ isProposed }) => !isProposed);
  // A branch without a pull request may be gone, and the app can't know.
  const canPropose = open.length > 0 || (files.length > 0 && !proposal?.opened);

  /** Reads the files again first, because the expert may have noted something since. */
  async function look() {
    onError(null);
    const now = await fetchUnshared(id);
    setState(now);
    const free = now?.files.filter(({ isProposed, hasSecret }) => !isProposed && !hasSecret);
    setChosen(free?.map(({ path }) => path) ?? null);
  }

  async function propose() {
    onError(null);
    setState(await proposeFiles(id, { version, paths: chosen! }));
    setChosen(null);
  }

  function attempt(work: () => Promise<void>) {
    setBusy(true);
    void work()
      .catch((error) => {
        setChosen(null);
        onError(error);
      })
      .finally(() => setBusy(false));
  }

  function say(): string {
    if (files.length === 0) return texts.same;
    if (open.length === 0) return texts.allProposed;
    return isKnown ? texts.some(open.length) : texts.onlyYou;
  }

  return (
    <section aria-label={texts.title}>
      <h2>{texts.title}</h2>
      <p>
        {say()} {isKnown && !shared && texts.ownCounts}
      </p>
      {proposal && (
        <p className="proposal">
          {proposal.url && (
            <a className="button" href={proposal.url} target="_blank" rel="noreferrer">
              {proposal.opened ? texts.see : texts.open}
            </a>
          )}
          {!proposal.opened && <span>{texts.onlyBranch(proposal.branch, proposal.reason!)}</span>}
        </p>
      )}
      {!chosen && canPropose && (
        <p>
          <button type="button" disabled={busy} onClick={() => attempt(look)}>
            {texts.look}
          </button>
        </p>
      )}
      {chosen && (
        <>
          <p>{texts.hint}</p>
          <div className="changed-files">
            {files.map((file) => (
              <div key={file.path} className="chosen-file">
                <input
                  type="checkbox"
                  aria-label={file.path}
                  checked={chosen.includes(file.path)}
                  disabled={file.isNeeded || file.hasSecret}
                  onChange={({ target }) =>
                    setChosen(
                      target.checked
                        ? [...chosen, file.path]
                        : chosen.filter((path) => path !== file.path),
                    )
                  }
                />
                <div>
                  <ChangedFile file={file} open={files.length <= FEW_FILES} />
                  {file.isNeeded && <small>{texts.needed}</small>}
                  {file.isProposed && <small>{texts.isProposed}</small>}
                  {file.personal.length > 0 && (
                    <p className="alert">{texts.personal(file.personal.join(", "))}</p>
                  )}
                  {file.hasSecret && (
                    <p className="alert">
                      {texts.hasSecret} <a href={secretsLink}>{texts.showSecrets}</a>
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="choices">
            <button
              type="button"
              className="main"
              disabled={busy || chosen.length === 0 || files.some((file) => file.isNeeded && file.hasSecret)}
              onClick={() => attempt(propose)}
            >
              {proposal?.opened ? texts.add(chosen.length) : texts.propose(chosen.length)}
            </button>
            <button type="button" disabled={busy} onClick={() => setChosen(null)}>
              {texts.cancel}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
