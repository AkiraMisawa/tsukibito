import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { PdfAnswer, PdfOrder } from "./pdfProcess.ts";

const PROGRAM = fileURLToPath(new URL("pdfProcess.ts", import.meta.url));
const TIMEOUT_MS = 60_000;

type Read = Exclude<PdfAnswer, { problem: string }>;

/** Reads some pages of a PDF, or draws one. Throws the reason if that isn't possible. */
export function readPdf(path: string, order: PdfOrder, signal?: AbortSignal): Promise<Read> {
  const { promise, resolve, reject } = Promise.withResolvers<Read>();
  const limit = AbortSignal.timeout(TIMEOUT_MS);
  const reader = fork(PROGRAM, [path], {
    serialization: "advanced",
    stdio: ["ignore", "ignore", "inherit", "ipc"],
    signal: signal ? AbortSignal.any([signal, limit]) : limit,
    killSignal: "SIGKILL",
  });
  reader.on("message", (answer: PdfAnswer) => {
    if ("problem" in answer) reject(new Error(answer.problem));
    else resolve(answer);
  });
  reader.on("error", () => reject(new Error(limit.aborted ? "It takes too long to read this PDF" : "Reading the PDF was stopped")));
  reader.on("exit", () => reject(new Error("This PDF can't be read")));
  reader.send(order);
  return promise;
}
