import { homedir } from "node:os";
import { join } from "node:path";
import { homeDirectory } from "../server/config.ts";
import { launch } from "../test/electron.ts";
const program = join(homedir(), ".local/share/tsukibito/tsukibito");
const electron = await launch(homeDirectory(), { program });
const answers = await electron.evaluate(() => {
  const { spawnSync } = process.getBuiltinModule("node:child_process");
  const run = (...command: string[]) => {
    const { status, stdout, stderr } = spawnSync(command[0]!, command.slice(1), { encoding: "utf8" });
    return `${command.join(" ").slice(0, 160)} => ${status} ${stdout} ${stderr}`;
  };
  const bwrap = ["bwrap", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--unshare-net"];
  return [
    run("cat", "/proc/self/attr/current"),
    run(...bwrap, "cat", "/proc/self/attr/current"),
    run(...bwrap, "unshare", "--map-root-user", "echo", "one in another works"),
    process.argv.join(" "),
  ];
});
console.log(answers.join("\n"));
await electron.close();
process.exit();
