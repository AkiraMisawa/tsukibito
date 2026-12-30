/** A file or a folder that the user has dropped or chosen. `path` is null if the app doesn't get to know it */
export type Chosen = { file: File; path: string | null; isFolder: boolean };

/** A browser keeps the path to itself. The desktop app tells it. */
export const knowsPaths = (): boolean => window.desktop !== undefined;

export function toChosen(file: File, isFolder = false): Chosen {
  // What comes from another program, such as a picture from a page, has no path at all.
  return { file, isFolder, path: window.desktop?.pathOf(file) || null };
}

/** Has to be called while the event is handled. The browser forgets it afterwards. */
export function droppedOn({ items }: DataTransfer): Chosen[] {
  return [...items].flatMap((item) => {
    const file = item.getAsFile();
    return file ? toChosen(file, item.webkitGetAsEntry()?.isDirectory) : [];
  });
}
