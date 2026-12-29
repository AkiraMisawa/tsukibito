import { isLocal } from "./permissions.ts";

/** Whether an address leads to the app itself, by any name of this computer. `own` is the usual one */
export function isOwn(url: URL, own: string): boolean {
  return isLocal(url.hostname) && portOf(url) === portOf(new URL(own));
}

const portOf = ({ port, protocol }: URL) => port || (protocol === "https:" ? "443" : "80");
