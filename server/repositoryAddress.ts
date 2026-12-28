import { z } from "zod";
import { resolvePath } from "./files.ts";

/** A Git repository that an expert may change */
export type Repository = {
  /** The last part of the address. Names the folder of a copy */
  name: string;
  /** Whatever Git can clone */
  address: string;
};

/** Where to find a repository on the web */
type WebPlace = { origin: string; path: string };

export const addressSchema = z
  .string()
  .min(1)
  // EXPERT.md is meant to be shared.
  .refine((text) => !/^https?:\/\/[^/]*@/i.test(text), "Leave out the user name and the password")
  .refine((text) => /^\w[\w.-]*$/.test(nameOf(text)), "This is not the address of a Git repository");

export const addressesSchema = z.array(addressSchema).refine((addresses) => {
  const names = addresses.map((text) => nameOf(text).toLowerCase());
  return new Set(names).size === names.length;
}, "Two repositories have the same name");

/** A path may start with ~ or be relative to `base`. */
export function toRepository(address: string, base: string): Repository {
  const isPath = !address.includes("://") && !isShort(address);
  return { name: nameOf(address), address: isPath ? resolvePath(address, base) : address };
}

/** null for a repository that is not on a server */
export function webPlace(address: string): WebPlace | null {
  const url = isShort(address) ? `ssh://${address.replace(":", "/")}` : address;
  const { protocol, host, hostname, pathname } = URL.parse(url) ?? {};
  if (!hostname) return null;
  const path = pathname!.replace(/^\/+|\/+$|(\.git)?\/*$/g, "");
  // The port of SSH is not the one of the web pages.
  return protocol === "http:" || protocol === "https:"
    ? { origin: `${protocol}//${host}`, path }
    : { origin: `https://${hostname}`, path };
}

/** Such as github.com/acme/pricer, for HTTPS as well as for SSH. Without a server, the address itself */
export function placeOf(address: string): string {
  const { origin, path } = webPlace(address) ?? {};
  return origin ? `${new URL(origin).host}/${path}`.toLowerCase() : address;
}

/** Whether two addresses, such as for HTTPS and for SSH, lead to the same repository on a server */
export function isSameOnWeb(one: string, other: string): boolean {
  const [place, otherPlace] = [one, other].map((address) => {
    const { origin, path } = webPlace(address) ?? {};
    return origin && `${origin}/${path}`.toLowerCase();
  });
  return place !== undefined && place === otherPlace;
}

/** Such as git@github.com:owner/name.git, but not C:\name */
function isShort(address: string): boolean {
  return /^[^/\\:]{2,}:(?!\/\/)/.test(address);
}

function nameOf(address: string): string {
  return address.replace(/[/\\]+$/, "").split(/[/\\:]/).at(-1)!.replace(/\.git$/i, "");
}
