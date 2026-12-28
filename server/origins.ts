import { readFile, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { setTimeout } from "node:timers/promises";
import { openCsvRecords, SnapshotError } from "@ex-grid/data";
import { nameOf, type Origin, type OriginState } from "../shared/projects.ts";
import { UserError } from "./errors.ts";
import { decodeText } from "./files.ts";
import type { Projects } from "./projects.ts";
import { isSecretFile } from "./secretText.ts";
import { refillSpreadsheet, type SourceTable } from "./spreadsheets.ts";

const MAX_BYTES = 30 * 1024 * 1024;
const MAX_CELLS = 300_000;
const PATIENCE_MS = 3000;

/** By path, because a network folder may never answer. Then nobody asks it again. */
const looking = new Map<string, Promise<string | null>>();

/** Finds out whether a file has changed since something was taken from it. */
export async function stateOf(origin: Origin): Promise<OriginState> {
  const { path } = origin;
  if (!looking.has(path)) {
    const time = look(path).then(
      ({ modifiedAt }) => modifiedAt,
      () => null,
    );
    looking.set(path, time.finally(() => looking.delete(path)));
  }
  const now = await Promise.race([looking.get(path)!, setTimeout(PATIENCE_MS, undefined, { ref: false })]);
  return { ...origin, now };
}

/** Where a copy of a file comes from, before it is read. What changes meanwhile counts as a later change. */
export async function originOf(path: string): Promise<Origin> {
  const { modifiedAt } = await look(path);
  return { path, modifiedAt };
}

/** Reads a table, such as a CSV, from a file. */
export async function readTable(path: string): Promise<SourceTable> {
  const { modifiedAt, size } = await look(path);
  if (size > MAX_BYTES) throw new UserError("origin-too-large", path, 413);
  return { path, modifiedAt, rows: await rowsOf(await readFile(path), path) };
}

/** The rows of a table in a file. `name` is what the user knows it by. */
export async function rowsOf(bytes: Buffer, name: string): Promise<string[][]> {
  const text = decodeText(bytes);
  if (text === null) throw new UserError("origin-no-table", name);
  const rows: string[][] = [];
  let cells = 0;
  try {
    const reader = await openCsvRecords(new Blob([text]));
    for (let batch = await reader.read(); batch; batch = await reader.read()) {
      for (const record of batch) {
        cells += record.length;
        if (cells > MAX_CELLS) throw new UserError("origin-too-large", name, 413);
        rows.push([...record]);
      }
    }
  } catch (error) {
    throw error instanceof SnapshotError ? new UserError("origin-no-table", name) : error;
  }
  return rows;
}

/**
 * Reads files again for the user, each for the sheet that was filled from it, or for a copy as a
 * whole. A sheet can also get another file than before. Returns whether anything is different now.
 */
export async function readAgain(
  projects: Projects,
  id: string,
  file: string,
  wanted: Pick<Origin, "sheet" | "path">[],
): Promise<boolean> {
  const { origins = [] } = projects.versions(id, file)[0]!;
  const { bytes: former, updatedAt } = projects.readBytes(id, file);
  for (const { sheet, path } of wanted) {
    const known = origins.find((origin) => origin.sheet === sheet);
    if (!known || (sheet === undefined && path !== known.path)) throw new UserError("bad-request");
    // Whoever works on the project can read what is kept in it.
    if (isSecretFile(path)) throw new UserError("origin-secret", path);
  }
  const { bytes, mayMiss, taken } = await take(former, wanted);
  const others = origins.filter(({ sheet }) => !taken.some((origin) => origin.sheet === sheet));
  const now = [...others, ...taken];
  if (!bytes || former.equals(bytes)) {
    projects.noteOrigins(id, file, now, updatedAt);
    return false;
  }
  const [kind, name] = [file.startsWith("memory/") ? "memory" : "files", nameOf(file)] as const;
  const about = { origins: now, readAgain: true as const, ...(mayMiss.length > 0 && { mayMiss }) };
  projects.keep(id, { kind, name, content: { bytes }, replace: true, updatedAt, ...about });
  return true;
}

type Taken = { bytes: Uint8Array | null; mayMiss: string[]; taken: Origin[] };

async function take(former: Buffer, wanted: Pick<Origin, "sheet" | "path">[]): Promise<Taken> {
  if (wanted[0]!.sheet === undefined) {
    const origin = await originOf(wanted[0]!.path);
    return { bytes: await readFile(origin.path), mayMiss: [], taken: [origin] };
  }
  const tables = await Promise.all(
    wanted.map(async ({ sheet, path }) => ({ sheet: sheet!, ...(await readTable(path)) })),
  );
  const taken = tables.map(({ rows: _, ...origin }) => origin);
  return { ...(await refillSpreadsheet(former, tables)), taken };
}

async function look(path: string): Promise<{ modifiedAt: string; size: number }> {
  const found = isAbsolute(path) ? await stat(path).catch(() => null) : null;
  if (!found?.isFile()) throw new UserError("origin-missing", path, 404);
  return { modifiedAt: found.mtime.toISOString(), size: found.size };
}
