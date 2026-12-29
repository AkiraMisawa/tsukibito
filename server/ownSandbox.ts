import { existsSync, statSync } from "node:fs";

/** What a program in the sandbox can see: everything but the hidden folders, except for the open ones */
export type View = { hidden: string[]; open: string[] };

export type Limits = View & {
  /** The only folders that it can write to. It sees them, too */
  writable: string[];
  /**
   * For a server, whose code can come from a model: the only ports of this computer that it can connect
   * to. It then also gets no other program of this computer to do something for it.
   */
  ports?: number[];
};

/**
 * What programs on a Mac ask the system for. Anything else could start a program outside of the
 * sandbox, as `open` does.
 */
const MAC_SERVICES = [
  "com.apple.bsd.dirhelper",
  "com.apple.cfprefsd.agent",
  "com.apple.cfprefsd.daemon",
  "com.apple.FSEvents",
  "com.apple.logd",
  "com.apple.SecurityServer",
  "com.apple.system.logger",
  "com.apple.system.notification_center",
  "com.apple.system.opendirectoryd.libinfo",
  "com.apple.system.opendirectoryd.membership",
  "com.apple.trustd",
  "com.apple.trustd.agent",
];

/**
 * How to start a command in a sandbox of the app. Those of the SDKs are there for a model only, and let
 * nobody reach a server in them. Returns null where this computer has none.
 */
export function enclose(command: string[], limits: Limits): string[] | null {
  if (process.platform === "linux") return inBubblewrap(command, limits);
  return process.platform === "darwin" ? inSeatbelt(command, limits) : null;
}

/** A server gets a network of its own on Linux, so nobody outside reaches it either. */
function inBubblewrap(command: string[], { hidden, open, writable, ports }: Limits): string[] {
  const start = ["bwrap", "--die-with-parent", "--unshare-net", "--ro-bind", "/", "/", "--dev", "/dev"];
  // Other programs listen on files in these folders, such as Docker and the desktop.
  const apart = ["--unshare-pid", "--unshare-ipc", "--new-session", "--tmpfs", "/tmp", "--tmpfs", "/run"];
  return [
    ...start,
    ...(ports ? apart : []),
    ...["--proc", "/proc"],
    ...hidden.filter((path) => existsSync(path)).flatMap((path) => {
      return statSync(path).isDirectory() ? ["--tmpfs", path] : ["--ro-bind", "/dev/null", path];
    }),
    ...open.filter((path) => existsSync(path)).flatMap((path) => ["--ro-bind", path, path]),
    ...writable.flatMap((path) => ["--bind", path, path]),
    "--",
    ...command,
  ];
}

/** The last rule that fits counts. */
function inSeatbelt(command: string[], { hidden, open, writable, ports }: Limits): string[] {
  const paths = [...new Set([...hidden, ...open, ...writable])];
  const place = (path: string) => `(subpath (param "P${paths.indexOf(path)}"))`;
  const alone = [
    ...["(deny mach-lookup)", "(deny lsopen)", "(deny appleevent-send)", "(deny job-creation)"],
    `(allow mach-lookup ${MAC_SERVICES.map((name) => `(global-name "${name}")`).join(" ")})`,
    ...["(deny signal)", "(allow signal (target same-sandbox))"],
  ];
  const rules = [
    ...["(version 1)", "(allow default)", "(deny network*)", "(deny file-write*)"],
    ...(ports ? alone : []),
    ...hidden.map((path) => `(deny file-read* ${place(path)})`),
    // Programs look at every folder on the way to their own.
    "(allow file-read-metadata (vnode-type DIRECTORY))",
    ...open.map((path) => `(allow file-read* ${place(path)})`),
    `(allow file-read* file-write* ${writable.map(place).join(" ")} (subpath "/dev"))`,
    ...(ports ? ['(allow network-bind network-inbound (local ip "localhost:*"))'] : []),
    ...(ports ?? []).flatMap((port) => [
      `(allow network-bind (local ip "*:${port}"))`,
      `(allow network-outbound (remote ip "localhost:${port}"))`,
    ]),
  ];
  const values = paths.flatMap((path, index) => ["-D", `P${index}=${path}`]);
  return ["sandbox-exec", ...values, "-p", rules.join(""), ...command];
}
