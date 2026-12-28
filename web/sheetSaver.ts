import { Culture, WorkbookDocument } from "@ex-grid/sheet-engine";
import { saveXlsxWorkbook } from "@ex-grid/sheet-xlsx";
import type { FileVersion } from "../shared/projects.ts";
import { openWorkbook } from "../shared/workbook.ts";

/** Sends a workbook that was made from what was saved at that time. */
type Send = (bytes: Blob, updatedAt: string) => Promise<FileVersion>;
type Listener = { onSaved: () => void; onError: (error: unknown) => void };

/** Saves what the user changes in a spreadsheet, one state after the other. */
export class SheetSaver {
  /** Set as long as somebody wants to know */
  listener!: Listener;
  /** When what the user changes was saved */
  updatedAt = "";
  readonly #send: Send;
  /** What the spreadsheet holds */
  #document!: WorkbookDocument;
  #unsaved: WorkbookDocument | null = null;
  #saving = false;
  #lastSaving: Promise<void> | undefined;

  constructor(send: Send) {
    this.#send = send;
  }

  get isBusy(): boolean {
    return this.#unsaved !== null;
  }

  /** Begins with what was saved at that time. */
  start(document: WorkbookDocument, updatedAt: string): void {
    this.#document = document;
    this.updatedAt = updatedAt;
  }

  change(document: WorkbookDocument): void {
    const before = this.#document;
    this.#document = document;
    if (isSame(before, document)) return;
    this.#unsaved = document;
    this.save();
  }

  /** Also tries again what could not be saved. */
  save(): void {
    if (!this.#saving) this.#lastSaving = this.#saveAll();
  }

  /** Waits for what is being saved. Returns whether everything is. */
  async settle(): Promise<boolean> {
    await this.#lastSaving;
    return !this.isBusy;
  }

  forget(): void {
    this.#unsaved = null;
  }

  async #saveAll(): Promise<void> {
    this.#saving = true;
    try {
      for (let document = this.#unsaved; document; document = this.#unsaved) {
        const bytes = await saveXlsxWorkbook(openWorkbook(document), { unreadFormulas: "values" });
        ({ updatedAt: this.updatedAt } = await this.#send(bytes, this.updatedAt));
        // The user may have changed more meanwhile.
        if (this.#unsaved === document) this.#unsaved = null;
        this.listener.onSaved();
      }
    } catch (error) {
      this.listener.onError(error);
    } finally {
      this.#saving = false;
    }
  }
}

/** Whether the user has only chosen another sheet. */
function isSame(before: WorkbookDocument, now: WorkbookDocument): boolean {
  const { shown } = before;
  if (now.shown === shown || !now.sheets.some(({ name }) => name === shown)) return false;
  const back = WorkbookDocument.of(Culture.of(now.culture), shown, now.sheets, now.names, now.normalFont);
  return back.toJson() === before.toJson();
}
