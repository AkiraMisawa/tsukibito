// Lets folders in the process that looks at files be as silent as a network drive without a connection:
// those beside which there is a file with the same name and ".silent" at its end.
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";

const { access, stat } = fs;
const never = new Promise<never>(() => {});
const isSilent = (path: unknown) => existsSync(`${String(path)}.silent`);
fs.access = (path, mode) => (isSilent(path) ? never : access(path, mode));
fs.stat = ((path, options) => (isSilent(path) ? never : stat(path, options))) as typeof stat;
syncBuiltinESMExports();
