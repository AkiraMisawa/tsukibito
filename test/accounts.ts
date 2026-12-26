import { write } from "./folders.ts";

/** Settings with an address of GitHub that doesn't exist, so that made-up accounts stay on this computer */
export const NOWHERE = { copilot: { host: "https://a.invalid" } };

/** Leaves what a sign-in with these accounts leaves. The app reads it at the next start. */
export function signInAs(...logins: string[]): void {
  const { host } = NOWHERE.copilot;
  const users = logins.map((login) => ({ host, login }));
  const tokens = logins.map((login) => [`${host}:${login}`, `token of ${login}`]);
  const content = {
    loggedInUsers: users,
    lastLoggedInUser: users[0],
    storeTokenPlaintext: true,
    copilotTokens: Object.fromEntries(tokens),
  };
  write("copilot/config.json", JSON.stringify(content));
}
