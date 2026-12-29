import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { droppedOn, knowsPaths, toChosen, type Chosen } from "./chosen.ts";
import { useTexts } from "./language.ts";

type AddingProps = {
  /** The name of what the user has dropped and the browser doesn't tell the path of */
  unknown: string | null;
  /** Uses what is at a path. Returns whether that worked. If not, the path stays in its field. */
  onUse: (path: string) => Promise<boolean>;
  onCopy: (chosen: Chosen[]) => void;
};

/** Adds files and folders to a project without dragging them */
export function AddingArea({ unknown, onUse, onCopy }: AddingProps) {
  const { adding: texts, givenPlaceholder } = useTexts().project;
  const [path, setPath] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  async function use(event: SubmitEvent) {
    event.preventDefault();
    const wanted = path.trim();
    if (!wanted) return;
    // The user can go on with the next one meanwhile.
    setPath("");
    if (!(await onUse(wanted))) setPath((now) => now || path);
  }

  return (
    <div className="adding">
      {unknown !== null && <p className="notice">{texts.askPath(unknown)}</p>}
      <p>
        <b>{texts.place}</b>
        <small>{texts.placeHint}</small>
      </p>
      <form className="add-given" onSubmit={(event) => void use(event)}>
        <input
          value={path}
          placeholder={givenPlaceholder}
          aria-label={givenPlaceholder}
          // The user has asked for this field.
          autoFocus
          onChange={({ target }) => setPath(target.value)}
        />
        <button type="submit">{texts.use}</button>
      </form>
      <p>
        <b>{texts.copy}</b>
        <small>{texts.copyHint}</small>
      </p>
      <button type="button" onClick={() => picker.current!.click()}>
        {texts.choose}
      </button>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        aria-label={texts.choose}
        onChange={({ target }) => {
          const chosen = [...target.files!].map((file) => toChosen(file));
          // Otherwise the same file can't be chosen again.
          target.value = "";
          if (chosen.length > 0) onCopy(chosen);
        }}
      />
      <p className="dim small">{texts.dropHint}</p>
    </div>
  );
}

type Zone = "place" | "copy";

/** Covers the pane while the user drags files from outside over it, with a place to drop them for each way to add them */
export function DropArea({ onDrop }: { onDrop: (chosen: Chosen[], inPlace: boolean) => void }) {
  const texts = useTexts().project.adding;
  const area = useRef<HTMLDivElement>(null);
  /** What the files are over. null while nobody drags any here */
  const [aimed, setAimed] = useState<Zone | "beside" | null>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;

  useEffect(() => {
    const pane = area.current!.closest(".pane")!;

    function zoneOf({ target, dataTransfer }: DragEvent): Zone | "beside" | null {
      if (!dataTransfer?.types.includes("Files") || !pane.contains(target as Node)) return null;
      const zone = (target as Element).closest?.<HTMLElement>("[data-zone]")?.dataset.zone;
      return (zone as Zone | undefined) ?? "beside";
    }

    function onDragOver(event: DragEvent) {
      const zone = zoneOf(event);
      setAimed(zone);
      if (zone === "beside") event.dataTransfer!.dropEffect = "none";
    }

    function onDragLeave({ relatedTarget }: DragEvent) {
      // Elsewhere, another element of the page gets the next event.
      if (!relatedTarget) setAimed(null);
    }

    // While something is dragged, the pointer doesn't move for the page.
    const onMove = () => setAimed(null);

    function onDropped(event: DragEvent) {
      setAimed(null);
      const zone = zoneOf(event);
      if (zone === null) return;
      // Otherwise the message field would attach it, and without that the browser would open it.
      event.stopPropagation();
      event.preventDefault();
      if (zone === "beside") return;
      const chosen = droppedOn(event.dataTransfer!);
      if (chosen.length > 0) drop.current(chosen, zone === "place");
    }

    addEventListener("dragover", onDragOver);
    addEventListener("dragleave", onDragLeave);
    addEventListener("pointermove", onMove);
    addEventListener("drop", onDropped, true);
    return () => {
      removeEventListener("dragover", onDragOver);
      removeEventListener("dragleave", onDragLeave);
      removeEventListener("pointermove", onMove);
      removeEventListener("drop", onDropped, true);
    };
  }, []);

  const canPlace = knowsPaths();
  const lookOf = (zone: Zone) => (aimed === zone ? "aimed" : undefined);
  return (
    <div ref={area} className="drop-area" hidden={aimed === null}>
      <div data-zone={canPlace ? "place" : undefined} className={canPlace ? lookOf("place") : "closed"}>
        <b>{texts.place}</b>
        <small>{canPlace ? texts.placeHint : texts.placeUnknown}</small>
      </div>
      <div data-zone="copy" className={lookOf("copy")}>
        <b>{texts.copy}</b>
        <small>{texts.copyHint}</small>
        <small>{texts.onlyInPlace}</small>
      </div>
    </div>
  );
}
