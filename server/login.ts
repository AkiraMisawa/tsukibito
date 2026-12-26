// Runs the sign-in of the Copilot CLI against the folder that tsukibito uses.
import { spawn } from "node:child_process";
import { copilotEnv, homeDirectory, loadConfig } from "./config.ts";

const home = homeDirectory();
const env = copilotEnv(loadConfig(home), home);

// npx is a .cmd file on Windows, which only starts through a shell.
const child = spawn("npx --yes @github/copilot login", { env, stdio: "inherit", shell: true });
child.on("exit", (code) => process.exit(code ?? 1));
