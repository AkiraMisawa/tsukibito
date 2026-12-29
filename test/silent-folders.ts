// Lets folders in the process that lists files be as silent as a network drive without a connection:
// those beside which there is a file with the same name and ".silent" at its end.
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";

const { access } = fs;
const never = new Promise<never>(() => {});
fs.access = (path, mode) => (existsSync(`${String(path)}.silent`) ? never : access(path, mode));
syncBuiltinESMExports();
