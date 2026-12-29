import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Config } from "../shared/config.ts";
import { expandHome } from "./files.ts";
import { isInside } from "./permissions.ts";
import { without, withoutLinks, type Workspace } from "./sandbox.ts";

/** Where keys, sign-ins and private messages usually are in the home folder. Browsers keep sign-ins in their profiles. */
const PRIVATE = [
  ...".ssh .gnupg .aws .azure .kube .docker .okta .oci .password-store .claude .claude.json .copilot".split(" "),
  ...".netrc _netrc .npmrc .yarnrc .yarnrc.yml .pypirc .pgpass .git-credentials .vault-token .terraformrc".split(" "),
  ...".terraform.d .mozilla .thunderbird .m2/settings.xml .m2/settings-security.xml .nuget/NuGet".split(" "),
  ...".cargo/credentials .cargo/credentials.toml .gem/credentials .gradle/gradle.properties".split(" "),
  ...".config/gh .config/gcloud .config/git/credentials .config/NuGet .local/share/keyrings".split(" "),
  ...".config/google-chrome .config/chromium .config/microsoft-edge".split(" "),
  ...["Keychains", "Cookies", "Mail", "Messages", "Safari"].map((name) => `Library/${name}`),
  ...["Google/Chrome", "Microsoft Edge", "Firefox"].map((name) => `Library/Application Support/${name}`),
  ...["Local/Google/Chrome", "Local/Microsoft", "Roaming/Microsoft", "Roaming/Mozilla", "Roaming/NuGet"].map(
    (name) => `AppData/${name}`,
  ),
];

export const placesOfKeys = () => PRIVATE.map((name) => join(homedir(), name));

/** What the settings say about the folders of the user. See `Workspace` for the parts. */
export type HomeFolder = Pick<Workspace, "hidden" | "closed"> & {
  /** What is open although it is in a hidden folder */
  open: string[];
};

/** `app` is the folder of the app, which nothing here opens. */
export function homeFolder({ homeFolder, open, closed }: Config["sandbox"], app: string): HomeFolder {
  const home = homedir();
  const named = open.map(toPlace);
  const keys = placesOfKeys();
  // Whoever names a place of keys means it, but may not know of one that is inside of what they name.
  const others = (paths: string[]) => keys.filter((key) => !paths.some((path) => isInside(path, key)));
  return {
    hidden: homeFolder === "all" ? [app, ...others(named).filter((key) => existsSync(key))] : [home, app],
    open: named.flatMap((path) => without([...closed.map(toPlace), app, ...others([path])], path)),
    closed: closed.map(toPlace),
  };
}

const toPlace = (written: string) => withoutLinks(expandHome(written));
