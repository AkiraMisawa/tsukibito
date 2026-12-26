// Runs the sign-in of Claude Code against the folder that tsukibito uses.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { claudeEnv, homeDirectory, loadConfig } from "../config.ts";

const home = homeDirectory();
const env = claudeEnv(loadConfig(home), home);

// The SDK brings Claude Code along, in a package for each system.
const file = process.platform === "win32" ? "claude.exe" : "claude";
const program = import.meta.resolve(
  `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/${file}`,
);

const child = spawn(fileURLToPath(program), ["auth", "login"], { env, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
