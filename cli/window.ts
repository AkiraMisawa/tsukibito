import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

type Command = [program: string, ...args: string[]];

/** What the choice of a program depends on */
type Computer = {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  exists: (path: string) => boolean;
};

const thisComputer: Computer = { platform: process.platform, env: process.env, exists: existsSync };

/** Shows an address in a window without tabs, or in the usual browser if there is no Edge or Chrome. */
export function windowCommand(url: string, browser?: string, computer = thisComputer): Command {
  const program = browser ?? browsers(computer).find(computer.exists);
  if (!program) return usualProgram(url, computer);
  const asApp = `--app=${url}`;
  return program.endsWith(".app") ? ["open", "-na", program, "--args", asApp] : [program, asApp];
}

/** Where Edge and Chrome can be, starting with the one that most people have */
function browsers({ platform, env }: Computer): string[] {
  if (platform === "win32") {
    const folders = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA];
    return ["Microsoft\\Edge\\Application\\msedge.exe", "Google\\Chrome\\Application\\chrome.exe"].flatMap(
      (program) => folders.flatMap((folder) => (folder ? `${folder}\\${program}` : [])),
    );
  }
  if (platform === "darwin") {
    return ["Google Chrome.app", "Microsoft Edge.app"].flatMap((name) => [
      `/Applications/${name}`,
      join(homedir(), "Applications", name),
    ]);
  }
  return ["/usr/bin/google-chrome", "/usr/bin/microsoft-edge"];
}

/** Opens a file or an address with the program that the user has chosen for it. */
function usualProgram(target: string, { platform } = thisComputer): Command {
  if (platform === "win32") return ["explorer.exe", target];
  return [platform === "darwin" ? "open" : "xdg-open", target];
}

export function openWindow(url: string, browser?: string): Promise<void> {
  return run(windowCommand(url, browser));
}

export function openFile(path: string): Promise<void> {
  return run(usualProgram(path));
}

/** Starts a program that goes on after this one has ended. */
function run([program, ...args]: Command): Promise<void> {
  const child = spawn(program, args, { detached: true, stdio: "ignore" });
  child.unref();
  return new Promise((resolve, reject) => child.once("spawn", resolve).once("error", reject));
}
