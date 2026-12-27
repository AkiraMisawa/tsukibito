import { webPlace } from "./repositoryAddress.ts";

const TIMEOUT_MS = 10_000;

/** Whether everybody can read a repository, as far as that can be found out */
export async function isPublic(address: string, signal?: AbortSignal): Promise<boolean> {
  const place = webPlace(address);
  if (!place) return false;
  // What Git asks first. Without a sign-in, a server only answers it for a public repository.
  const url = `${place.origin}/${place.path}.git/info/refs?service=git-upload-pack`;
  try {
    return (await fetch(url, { method: "GET", signal: within(TIMEOUT_MS, signal) })).ok;
  } catch {
    // Git may still reach the server in another way, or it says what is wrong.
    return false;
  }
}

/** The page of GitHub that shows what a branch has more than another, and can make a pull request of it */
export function comparePage(address: string, from: string, to: string): string | null {
  const place = webPlace(address);
  return place && `${place.origin}/${place.path}/compare/${encodeURI(from)}...${to}?expand=1`;
}

/** Ends a request after a time, or together with `signal`. */
export function within(milliseconds: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(milliseconds);
  return signal ? AbortSignal.any([timeout, signal]) : timeout;
}
