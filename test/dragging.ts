import type { Locator, Page } from "playwright-core";

/** Drags files and folders of the computer over a page, as from a window of another program. */
export async function dragFiles(page: Page, files: string[]) {
  const protocol = await page.context().newCDPSession(page);

  async function dispatch(type: "dragEnter" | "dragOver" | "drop", at: Locator): Promise<void> {
    await at.waitFor();
    const { x, y, width, height } = (await at.boundingBox())!;
    // Copying is what programs offer.
    const data = { items: [], files, dragOperationsMask: 1 };
    await protocol.send("Input.dispatchDragEvent", { type, x: x + width / 2, y: y + height / 2, data });
  }

  return {
    async over(at: Locator) {
      await dispatch("dragEnter", at);
      await dispatch("dragOver", at);
    },
    async drop(at: Locator) {
      await dispatch("dragOver", at);
      await dispatch("drop", at);
    },
  };
}
