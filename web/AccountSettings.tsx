import { useEffect, useState } from "react";
import { explain } from "../shared/problems.ts";
import type { Accounts } from "../shared/settings.ts";
import { activateAccount, fetchAccounts, signOut, startSignIn } from "./api.ts";
import { useTexts } from "./language.ts";

const CHECK_INTERVAL_MS = 2000;

type Props = { onChange: () => void; onError: (error: unknown) => void };

export function AccountSettings({ onChange, onError }: Props) {
  const texts = useTexts();
  const [view, setView] = useState<Accounts | null>(null);
  const [changing, setChanging] = useState(false);
  const signingIn = Boolean(view?.signInUrl);

  useEffect(() => {
    fetchAccounts().then(setView, onError);
  }, []);

  // The sign-in happens on another page, so check until it is over.
  useEffect(() => {
    if (!signingIn) return;
    const timer = setInterval(() => fetchAccounts().then(setView, onError), CHECK_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      onChange();
    };
  }, [signingIn]);

  async function change(action: () => Promise<unknown>) {
    setChanging(true);
    try {
      await action();
      setView(await fetchAccounts());
      onChange();
    } catch (error) {
      onError(error);
    } finally {
      setChanging(false);
    }
  }

  if (!view) return null;
  const { accounts, signInUrl, problem } = view;
  return (
    <section className="accounts">
      <h3>{texts.settings.accounts}</h3>
      {accounts.length === 0 && <p className="none">{texts.settings.noAccount}</p>}
      <ul>
        {accounts.map(({ id, login, host, active, canUse, problem }) => (
          <li key={id ?? login}>
            <span>
              {login} <small>{host}</small>
            </span>
            {active && <span className="state">{texts.settings.active}</span>}
            {problem && <small>{texts.settings.accountProblem(problem)}</small>}
            {id && !active && canUse && (
              <button
                type="button"
                className="quiet"
                disabled={changing}
                onClick={() => void change(() => activateAccount(id))}
              >
                {texts.settings.use}
              </button>
            )}
            {id && (
              <button
                type="button"
                className="quiet"
                disabled={changing}
                onClick={() => void change(() => signOut(id))}
              >
                {texts.settings.signOut}
              </button>
            )}
          </li>
        ))}
      </ul>
      {problem && <p className="notice">{explain(texts, problem)}</p>}
      {signInUrl ? (
        <p>
          <a href={signInUrl} target="_blank" rel="noreferrer">
            {texts.settings.continueSignIn}
          </a>{" "}
          <small>{texts.settings.signInWaiting}</small>
        </p>
      ) : (
        <button
          type="button"
          className={accounts.length > 0 ? "quiet" : undefined}
          disabled={changing}
          onClick={() => void startSignIn().then(setView, onError)}
        >
          {accounts.length > 0 ? texts.settings.addAccount : texts.settings.signIn}
        </button>
      )}
    </section>
  );
}
