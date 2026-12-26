// Copilot CLIのログイン画面を、tsukibito専用の保存先で開く。
import { spawn } from "node:child_process";
import { copilotEnv, homeDirectory, loadConfig } from "./config.ts";

const home = homeDirectory();
const env = copilotEnv(loadConfig(home), home);

// Windowsのnpxは.cmdなので、シェル経由でないと起動できない。
const child = spawn("npx --yes @github/copilot login", { env, stdio: "inherit", shell: true });
child.on("exit", (code) => process.exit(code ?? 1));
