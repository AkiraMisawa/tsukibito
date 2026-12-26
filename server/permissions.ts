import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { PermissionRequest } from "@github/copilot-sdk";
import type { Question } from "./chat.ts";

/** 専門家が使えるフォルダー */
export type Access = {
  /** 専門家のフォルダー。読めて、知識とスキルは許可を得て書ける */
  directory: string;
  /** ほかに読んでよいフォルダー */
  folders: string[];
};

type Judgement =
  | { kind: "allow" }
  | { kind: "deny"; reason: string }
  | { kind: "ask"; question: Question };

const WRITABLE = ["knowledge", "skills"];

/** エージェントがしようとしていることを、そのまま許すか、断るか、利用者に尋ねるかを決める。 */
export function judge(request: PermissionRequest, access: Access | null): Judgement {
  switch (request.kind) {
    case "url": {
      const site = URL.parse(request.url)?.hostname;
      if (!site) return { kind: "deny", reason: "URLの形が正しくありません" };
      return ask({
        text: "このページを開いてもいいですか?",
        content: request.url,
        scope: site,
      });
    }
    case "mcp": {
      const { serverName, toolName, args } = request;
      // toolNameは「サーバー名-ツール名」の形で届く。
      const prefix = `${serverName}-`;
      const tool = toolName.startsWith(prefix) ? toolName.slice(prefix.length) : toolName;
      return ask({
        text: `${serverName} の ${tool} を実行してもいいですか?`,
        content: JSON.stringify(args ?? {}, null, 2),
        scope: `${serverName} の ${tool}`,
      });
    }
    case "read": {
      if (!access) break;
      const path = resolve(access.directory, request.path);
      if ([access.directory, ...access.folders].some((folder) => isInside(path, folder))) {
        return { kind: "allow" };
      }
      return {
        kind: "deny",
        reason: `${path} は読めません。読めるのは専門家のフォルダーと、EXPERT.mdのfoldersに書かれたフォルダーだけです`,
      };
    }
    case "write": {
      if (!access) break;
      const { directory } = access;
      const edits = request.fileEdits ?? [];
      const edited = edits.flatMap(({ before, after }) => [before?.path ?? [], after?.path ?? []]);
      const paths = [request.fileName, ...edited.flat()].map((path) => resolve(directory, path));
      const writable = WRITABLE.map((name) => join(directory, name));
      if (!paths.every((path) => writable.some((folder) => isInside(path, folder)))) {
        return { kind: "deny", reason: `書けるのは ${writable.join(" と ")} の中だけです` };
      }
      const files = new Set(paths.map((path) => relative(directory, path)));
      const isNew = edits.length > 0 && edits.every(({ before }) => !before);
      return ask({
        text: `${[...files].join("、")} に書き込んでもいいですか?`,
        content: (isNew && request.newFileContents) || withoutHeader(request.diff),
        scope: "知識とスキルへの書き込み",
      });
    }
  }
  return { kind: "deny", reason: "この操作は使えません" };
}

function ask(question: Question): Judgement {
  return { kind: "ask", question };
}

/** 差分から、ファイル名などを書いた先頭の部分を除く。 */
function withoutHeader(diff: string): string {
  const start = diff.search(/^@@/m);
  return start === -1 ? diff : diff.slice(start);
}

/** シンボリックリンクをたどった先も含めて、folderの中にあるかどうか。 */
function isInside(path: string, folder: string): boolean {
  const target = realPath(path);
  const root = realPath(folder);
  if (target === null || root === null) return false;
  const route = relative(root, target);
  return route !== ".." && !route.startsWith(`..${sep}`) && !isAbsolute(route);
}

/** まだないファイルは、ある所までの親をたどって求める。行き先のないリンクはnullになる。 */
function realPath(path: string): string | null {
  try {
    return realpathSync.native(path);
  } catch {
    if (lstatSync(path, { throwIfNoEntry: false }) || dirname(path) === path) return null;
    const parent = realPath(dirname(path));
    return parent && join(parent, basename(path));
  }
}
