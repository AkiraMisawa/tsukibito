// A file of Word or Excel is a zip of parts in XML. Each part has a type, and relations to other parts.
import { strToU8, zipSync } from "fflate";

const RELATION = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const RELATIONS_TYPE = "application/vnd.openxmlformats-package.relationships+xml";
const HEAD = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;
/** The same moment in every file, so that the same content makes the same file */
const WRITTEN = new Date(2000, 0, 1);

/** What a part refers to: another part, or an address on the web */
type Relation = { id: string; kind: string; target: string; isOutside: boolean };

export class OfficeFile {
  readonly #parts = new Map<string, Uint8Array>();
  readonly #types = new Map<string, string>();
  /** The types of pictures and embedded files, by the ending of their names */
  readonly #endings = new Map([["rels", RELATIONS_TYPE]]);
  /** By the path of the part. An empty one stands for the file itself */
  readonly #relations = new Map<string, Relation[]>();

  /** Adds a part in XML. */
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
    const id = `rId${all.length + 1}`;
    this.#relations.set(from, [...all, { id, kind, target, isOutside }]);
    return id;
  }

  save(): Uint8Array<ArrayBuffer> {
    const types = [
      ...[...this.#endings].map(([ending, type]) => `<Default Extension="${ending}" ContentType="${type}"/>`),
      ...[...this.#types].map(([path, type]) => `<Override PartName="/${path}" ContentType="${type}"/>`),
    ];
    const relations = [...this.#relations].map(([from, all]): [string, Uint8Array] => {
      const written = all.map(({ id, kind, target, isOutside }) => {
        const mode = isOutside ? ' TargetMode="External"' : "";
        return `<Relationship Id="${id}" Type="${RELATION}/${kind}" Target="${escape(target)}"${mode}/>`;
      });
      const [, folder = "", name = ""] = /^(.*\/)?([^/]*)$/.exec(from)!;
      return [`${folder}_rels/${name}.rels`, wrap("Relationships", "relationships", written)];
    });
    return zipSync(
      // Some readers want the types first.
      Object.fromEntries([["[Content_Types].xml", wrap("Types", "content-types", types)], ...relations, ...this.#parts]),
      { mtime: WRITTEN },
    );
  }
}

const wrap = (name: string, space: string, content: string[]) =>
  strToU8(`${HEAD}<${name} xmlns="${PACKAGE}/${space}">${content.join("")}</${name}>`);

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

/** Text for XML. What no XML may hold is left out. */
export const escape = (text: string) =>
  text.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "").replace(/[&<>"]/g, (character) => ESCAPES[character]!);
