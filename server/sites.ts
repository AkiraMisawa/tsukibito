import { getDomain } from "tldts";

/** Services where each customer has a site. The public list of such places doesn't have these. */
const SHARED = new Set([
  "atlassian.net",
  "force.com",
  "notion.site",
  "salesforce.com",
  "service-now.com",
  "sharepoint.com",
  "slack.com",
  "zendesk.com",
]);

/**
 * How a site can be allowed together with others of the same owner, those with the fewest others
 * first: "*.b.example.com" and "*.example.com" for a.b.example.com, but not "*.co.jp" for example.co.jp.
 */
export function placesAbove(site: string): string[] {
  const owner = getDomain(site, { allowPrivateDomains: true });
  if (!owner || SHARED.has(owner)) return [];
  const names = site.split(".");
  const more = names.length - owner.split(".").length;
  return names.slice(0, more).map((_, index) => `*.${names.slice(index + 1).join(".")}`);
}
