/** What a page may do: run what stands in it, and nothing else */
const LIMITS = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src data: blob:",
  "font-src data:",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

/** Go along with a page that is shown in the app */
export const PAGE_HEADERS = {
  "content-security-policy": `${LIMITS}; sandbox allow-scripts allow-forms; frame-ancestors 'self'`,
  // The policy above doesn't cover WebRTC, the lookup of names and links to other pages.
  "connection-allowlist": "()",
};

/** Tells the app what `PageNews` describes. On one line, so that the lines of the page keep their numbers */
const FIRST_SCRIPT = `
const tell = (kind, text) => parent.postMessage({ kind, text: String(text) }, "*");
addEventListener("error", ({ message }) => tell("error", message));
addEventListener("unhandledrejection", ({ reason }) => tell("error", reason));
addEventListener("securitypolicyviolation", ({ blockedURI }) => tell("blocked", blockedURI));
document.addEventListener("selectionchange", () => tell("marked", getSelection()));
const stay = (event, address) => {
if (event.defaultPrevented || !/^(https?|mailto|file):/.test(address)) return;
event.preventDefault();
tell("blocked", address);
};
addEventListener("click", (event) => stay(event, event.target.closest('a[href]:not([href^="#"])')?.href));
addEventListener("submit", (event) => stay(event, event.target.action));
`.replaceAll("\n", " ");

export const isPage = (file: string) => /\.html?$/i.test(file);

/** A page as it runs in the app */
export const toPage = (text: string) => `<!doctype html><script>{${FIRST_SCRIPT}}</script>${text}`;

/** A page to open elsewhere. It can't load anything there either, but its links work. */
export const toCopy = (text: string) =>
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${LIMITS}">${text}`;

export function titleOfPage(_file: string, text: string): string | undefined {
  const [, title = ""] = /<title[^>]*>([^<]*)/i.exec(text) ?? [];
  return title.replace(/&(amp|lt|gt|quot);/g, (_, name: string) => CHARACTERS[name]!).trim() || undefined;
}

const CHARACTERS: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"' };

const LOADED = [
  /<(?:script|link|img|iframe|source|video|audio|embed|object)\b[^>]*?\s(?:src|href|data)\s*=\s*["']?([^"'\s>]+)/gi,
  /\b(?:from|import)\s*\(?\s*["'](https?:[^"']+)/g,
  /\burl\(\s*["']?(https?:[^"')]+)/gi,
  /\bfetch\(\s*["'`]([^"'`]+)/g,
];
const STORED = /\b(?:localStorage|sessionStorage|indexedDB)\b/;
const MAX_NAMED = 5;

/** Tells a model what doesn't work in the page that it has written. */
export function limitsOf(text: string): string[] {
  const loaded = LOADED.flatMap((pattern) => [...text.matchAll(pattern)].map(([, address]) => address!));
  const outside = [...new Set(loaded)].filter((address) => !/^(?:data:|blob:|#)/i.test(address));
  return [
    ...(outside.length > 0
      ? [`A page can't load anything. Write into it what it needs instead of ${outside.slice(0, MAX_NAMED).join(", ")}`]
      : []),
    ...(STORED.test(text) ? ["A page can't store anything in the browser, so it stops where it tries to"] : []),
  ];
}
