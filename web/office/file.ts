// A file of Word, PowerPoint or Excel is a zip of parts in XML. Each part has a type, and relations to other parts.
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const RELATION = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const RELATIONS_TYPE = "application/vnd.openxmlformats-package.relationships+xml";
const TYPES = "[Content_Types].xml";
const HEAD = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;
/** The same moment in every file, so that the same content makes the same file */
const WRITTEN = new Date(2000, 0, 1);

/** What a part refers to: another part, or an address on the web. `type` is an address, too */
type Relation = { id: string; type: string; target: string; isOutside: boolean };
/** Another part to which one refers. `kind` is the end of the type */
export type Related = { id: string; kind: string; path: string };

export class OfficeFile {
  readonly #parts = new Map<string, Uint8Array>();
  readonly #types = new Map<string, string>();
  /** The types of pictures and embedded files, by the ending of their names */
  readonly #endings = new Map([["rels", RELATIONS_TYPE]]);
  /** By the path of the part. An empty one stands for the file itself */
  readonly #relations = new Map<string, Relation[]>();

  /** Reads a file that Office has written, in the browser. Throws if it isn't one */
  static open(bytes: Uint8Array): OfficeFile {
    const file = new OfficeFile();
    // Word refuses files with entries for folders, which other programs write.
    const parts = Object.entries(unzipSync(bytes, { filter: ({ name }) => !name.endsWith("/") }));
    for (const [path, content] of parts) {
      const [, folder = "", name] = /^(.*\/)?_rels\/([^/]*)\.rels$/.exec(path) ?? [];
      if (path === TYPES) file.#readTypes(parse(strFromU8(content)));
      else if (name !== undefined) file.#relations.set(folder + name, readRelations(parse(strFromU8(content))));
      else file.#parts.set(path, content);
    }
    return file;
  }

  #readTypes(types: Document): void {
    for (const element of types.documentElement.children) {
      const type = element.getAttribute("ContentType")!;
      const ending = element.getAttribute("Extension")?.toLowerCase();
      if (ending) this.#endings.set(ending, type);
      else this.#types.set(element.getAttribute("PartName")!.slice(1), type);
    }
  }

  has = (path: string): boolean => this.#parts.has(path);

  read = (path: string): Document => parse(strFromU8(this.#parts.get(path)!));

  /** A path for a new part. "#" stands for its number */
  free(pattern: string): string {
    for (let number = 1; ; number++) {
      const path = pattern.replace("#", String(number));
      if (!this.has(path)) return path;
    }
  }

  /** Adds a part in XML, or replaces it. */
  add(path: string, type: string, xml: string): void {
    this.#parts.set(path, strToU8(HEAD + xml));
    this.#types.set(path, type);
  }

  addMedia(path: string, type: string, bytes: Uint8Array): void {
    this.#parts.set(path, bytes);
    this.#endings.set(path.split(".").at(-1)!, type);
  }

  /** The id under which a part can name another one */
  relate(from: string, kind: string, path: string): string {
    return this.#relate(from, kind, `/${path}`, false);
  }

  /** The id under which a part can name an address on the web */
  link(from: string, address: string): string {
    return this.#relate(from, "hyperlink", address, true);
  }

  #relate(from: string, kind: string, target: string, isOutside: boolean): string {
    const all = this.#relations.get(from) ?? [];
    const used = new Set(all.map(({ id }) => id));
    let number = all.length + 1;
    while (used.has(`rId${number}`)) number++;
    const id = `rId${number}`;
    this.#relations.set(from, [...all, { id, type: `${RELATION}/${kind}`, target, isOutside }]);
    return id;
  }

  /** The other parts that a part refers to */
  related(from: string): Related[] {
    return (this.#relations.get(from) ?? [])
      .filter(({ isOutside }) => !isOutside)
      .map(({ id, type, target }) => ({ id, kind: kindOf(type), path: new URL(target, `file:///${from}`).pathname.slice(1) }));
  }

  /** Drops what a part refers to, on the web too. */
  unrelate(from: string, isGone: (relation: { id: string; kind: string }) => boolean): void {
    const all = this.#relations.get(from) ?? [];
    this.#relations.set(from, all.filter(({ id, type }) => !isGone({ id, kind: kindOf(type) })));
  }

  /** Drops the parts to which nothing leads any more. */
  sweep(): void {
    const reached = new Set([""]);
    for (const path of reached) for (const { path: next } of this.related(path)) reached.add(next);
    for (const path of this.#parts.keys()) {
      if (reached.has(path)) continue;
      this.#parts.delete(path);
      this.#types.delete(path);
    }
    for (const path of this.#relations.keys()) if (!reached.has(path)) this.#relations.delete(path);
  }

  save(): Uint8Array<ArrayBuffer> {
    const types = [
      ...[...this.#endings].map(([ending, type]) => `<Default Extension="${ending}" ContentType="${type}"/>`),
      ...[...this.#types].map(([path, type]) => `<Override PartName="/${path}" ContentType="${type}"/>`),
    ];
    const relations = [...this.#relations].map(([from, all]): [string, Uint8Array] => {
      const written = all.map(({ id, type, target, isOutside }) => {
        const mode = isOutside ? ' TargetMode="External"' : "";
        return `<Relationship Id="${id}" Type="${type}" Target="${escape(target)}"${mode}/>`;
      });
      const [, folder = "", name = ""] = /^(.*\/)?([^/]*)$/.exec(from)!;
      return [`${folder}_rels/${name}.rels`, wrap("Relationships", "relationships", written)];
    });
    return zipSync(
      // Some readers want the types first.
      Object.fromEntries([[TYPES, wrap("Types", "content-types", types)], ...relations, ...this.#parts]),
      { mtime: WRITTEN },
    );
  }
}

const kindOf = (type: string) => type.split("/").at(-1)!;

const readRelations = (relations: Document) =>
  [...relations.documentElement.children].map((element): Relation => {
    const [id, type, target, mode] = ["Id", "Type", "Target", "TargetMode"].map((name) => element.getAttribute(name));
    return { id: id!, type: type!, target: target!, isOutside: mode === "External" };
  });

export function parse(text: string): Document {
  const document = new DOMParser().parseFromString(text, "application/xml");
  if (document.querySelector("parsererror")) throw new Error("A part of the file is no valid XML");
  return document;
}

const wrap = (name: string, space: string, content: string[]) =>
  strToU8(`${HEAD}<${name} xmlns="${PACKAGE}/${space}">${content.join("")}</${name}>`);

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

/** Text for XML. What no XML may hold is left out. */
export const escape = (text: string) =>
  text.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "").replace(/[&<>"]/g, (character) => ESCAPES[character]!);
