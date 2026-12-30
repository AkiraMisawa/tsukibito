// Packs the app with Electron, so that it runs without anything else: npm run pack -- <platform> <arch>
// Fills out/ with everything that the scripts for installing it need.
import { execFileSync } from "node:child_process";
import { cpSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { packager, type OfficialArch, type OfficialPlatform } from "@electron/packager";
import { icns, ico, picture } from "./picture.ts";

const [platform = process.platform, arch = process.arch] = process.argv.slice(2);
/**
 * `BUILDS_URL` is where users get the builds. Without it, the app doesn't look for newer ones.
 * `EXPERTS_URL` is the repository with the experts that users have from the start. `MODELS_URL` is the
 * mirror of Hugging Face that has the model for voice input.
 */
const { VERSION, BUILDS_URL, EXPERTS_URL, MODELS_URL } = process.env;

const out = "out";
const work = join(out, "work");
const source = join(work, "source");
rmSync(out, { recursive: true, force: true });
mkdirSync(source, { recursive: true });

for (const name of ["desktop", "dist", "server", "shared", "package.json", "package-lock.json"]) {
  cpSync(name, join(source, name), { recursive: true });
}
const install = ["npm", "ci", "--omit=dev", "--ignore-scripts", `--os=${platform}`, `--cpu=${arch}`];
run(process.platform === "win32" ? ["cmd.exe", "/c", ...install] : install, source);
// The terms of Claude Code don't say that others may hand it out.
rmSync(join(source, "node_modules", "@anthropic-ai"), { recursive: true });
// npm also installs programs for a Linux without glibc, where Electron doesn't run.
for (const path of globSync("node_modules/@*/*musl*", { cwd: source })) rmSync(join(source, path), { recursive: true });
const about = JSON.parse(readFileSync("package.json", "utf8"));
const version = VERSION?.replace(/^v/, "") ?? about.version;
const build = { ...about, version, builds: BUILDS_URL, experts: EXPERTS_URL, models: MODELS_URL };
writeFileSync(join(source, "package.json"), JSON.stringify(build));

const icon = join(work, "icon");
writeFileSync(`${icon}.ico`, ico());
writeFileSync(`${icon}.icns`, icns());
const [folder] = await packager({
  dir: source,
  out: work,
  platform: platform as OfficialPlatform,
  arch: arch as OfficialArch,
  icon,
  name: "tsukibito",
  appBundleId: "tsukibito",
  // macOS shows this when it asks whether the app may use the microphone.
  extendInfo: { NSMicrophoneUsageDescription: "tsukibito turns what you say into text for your message." },
  // The programs inside of the packages can't start from an archive.
  asar: false,
  prune: false,
  // Macs with Apple chips start nothing without a signature. This one names nobody, so with the hardened
  // runtime no program in the app could load its own libraries, not even Electron.
  osxSign: {
    identity: "-",
    identityValidation: false,
    optionsForFile: () => ({ hardenedRuntime: false }),
    // The keychain gives Copilot's sign-in only to programs with the signature of GitHub.
    ignore: "/node_modules/@microsoft/",
  },
});

const target = join(process.cwd(), out, basename(folder!));
const tar = process.platform === "win32" ? join(process.env.SystemRoot!, "System32", "tar.exe") : "tar";
if (platform === "linux") {
  writeFileSync(join(folder!, "tsukibito.png"), picture(256));
  // Unlike unzip, every Linux has tar.
  run([tar, "-czf", `${target}.tar.gz`, basename(folder!)], work);
} else {
  const zip = platform === "darwin" ? ["tsukibito.app"] : ["."];
  // Windows and macOS have the same tar, which writes zip files too.
  const pack = process.platform === "linux" ? ["zip", "-qry"] : [tar, "-a", "-cf"];
  run([...pack, `${target}.zip`, ...zip], folder!);
}
for (const name of ["install.ps1", "install.sh"]) cpSync(join("desktop", name), join(out, name));
writeFileSync(join(out, "latest.json"), JSON.stringify({ version }));
rmSync(work, { recursive: true });

function run([program, ...args]: string[], cwd: string): void {
  execFileSync(program!, args, { cwd, stdio: "inherit" });
}
