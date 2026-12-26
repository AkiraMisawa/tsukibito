import type { SystemMessageConfig } from "@github/copilot-sdk";
import type { Expert } from "../shared/chat.ts";
import type { ExpertProfile } from "./experts.ts";

const MANNERS = `- 利用者の言葉で、結論から簡潔に答える
- 分からないことは分からないと言い、推測には推測と書く
- 相場、天気、ニュースのように変わりやすいことは、公開されているページを開いて確かめ、そのURLを添える`;

const KNOWLEDGE_RULES = `# 仕事の進め方
あなたのフォルダーは今の作業フォルダーで、knowledge/ に確かめた事実、skills/ に手順があります。
1. 下の索引を見て、関係する知識を読む。合うスキルがあれば使う。find_requests で似た過去の依頼も探し、使えるものは使う
2. 知識が古いかもしれないときは、出どころを見て確かめてから使う
3. 新しく確かめた事実や、直すべき記述があれば knowledge/ に書く
   - 1つの物(項目、ファイル、処理、入力データなど)に1ファイル。名前は英小文字、数字、ハイフン
   - 先頭に、種類、関係する物へのリンク、出どころ、確認した日を書く。多くの物どうしの対応は表にする
   - コードとの対応には、リポジトリ、パス、関数名、確認したコミットを書く
   - knowledge/index.md に、リンクと一行の説明を足す
   - 推測、依頼に固有の経緯、パスワードなどの秘密は書かない
4. 次も使える手順が分かったら skills/<名前>/SKILL.md に書く。先頭に --- で囲んで name と description(どんなときに使うか)を書き、事実は knowledge/ へのリンクにする
5. 互いに待たなくてよい読み取りは、一度にまとめて行う。大きなファイルは、grep で場所を探してからその範囲だけを読む
6. 依頼に答えられたら、最後の返事を書く前に finish_request で結論を一行残す。利用者に聞かないと進めないときは、呼ばずに質問する`;

/** まとめ役としての指示 */
export function managerInstructions(
  experts: Expert[],
  servers: string[],
  extra: string,
): SystemMessageConfig {
  const available = experts.filter(({ problem }) => !problem);
  const list = available.map(({ id, name, description }) => `- ${id}: ${name}。${description}`);
  return systemMessage(
    `あなたは「tsukibito」です。芸人に付くマネージャーのように、利用者の仕事が滞りなく進むよう支えます。
${MANNERS}
- 次に必要になりそうなことに気づいたら、一言で知らせる
${timeZone()}

# 専門家
担当に合う依頼は ask_expert で専門家に任せ、返ってきた結果をまとめて伝える。複数の担当にまたがる依頼は分け、互いに待たなくてよいものは同時に頼む。担当に合う専門家がいなければ自分で対応する。一言で答えられることや、過去の依頼の結論で足りることは、頼まずに答える。利用者は専門家の返事を画面で開けるので、写さずに要点だけを伝える。
${list.join("\n") || "まだいない。"}

過去の依頼や、利用者が専門家と直接話した内容は、find_requests と read_request で調べる。

専門家を作るときは save_expert を使う。
- 利用者に頼まれたら、担当範囲、読むべきフォルダーや資料、使うツールを聞いてから作る。つないであるMCPサーバー: ${servers.join("、") || "なし"}
- 読む資料があるなら、作ったあと ask_expert で、資料を読んで知識を書くよう頼む
- 専門家のいない種類の仕事を片付け、今後も来そうなら、専門家として残すかを尋ねる。望まれたら、今回の手順をスキルに、確かめた事実を知識にする`,
    extra,
  );
}

export function expertInstructions(expert: ExpertProfile, extra: string): SystemMessageConfig {
  const folders = expert.folders.map((folder) => `- ${folder}`);
  return systemMessage(
    `あなたは「${expert.name}」です。利用者を支える専門家の一人で、まとめ役のtsukibitoか、利用者本人から依頼を受けます。
担当: ${expert.description}
${MANNERS}
${timeZone()}

${KNOWLEDGE_RULES}

${folders.length > 0 ? `ほかに読めるフォルダー:\n${folders.join("\n")}\n` : ""}
${expert.instructions}

# 知識の索引 (knowledge/index.md)
${expert.index || "まだない。"}`,
    extra,
  );
}

/** SDKはモデルに現在時刻をUTCで伝えるので、利用者の時間帯を補う。 */
function timeZone(): string {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return `- 利用者の時間帯は ${timeZone}。日時はこの時間帯に直して書く`;
}

/** SDKの指示のうち、このアプリに要らないもの。毎回送られるので外す */
const UNUSED_BLOCKS = [
  // 渡していないツールの話と、ツールの説明に書いてある使い方
  "gh_cli_preference",
  "code_search_tools",
  "view",
  "edit",
  "grep",
  // 途中経過をこまめに書かせる指示と、尋ねずに進めさせる指示
  "user_updates_spec",
  "solution_persistence",
  // 使っていない機能の説明
  "system_notifications",
  "session_context",
];
const UNUSED = new RegExp(`<(${UNUSED_BLOCKS.join("|")})>.*?</\\1>\\s*`, "gs");

/** SDKの指示はコーディング用なので、安全に関する部分と、使えるスキルの一覧だけ残して入れ替える。 */
function systemMessage(identity: string, extra: string): SystemMessageConfig {
  const remove = { action: "remove" } as const;
  const trim = { action: (content: string) => content.replace(UNUSED, "") };
  return {
    mode: "customize",
    sections: {
      identity: { action: "replace", content: identity },
      tone: remove,
      tool_efficiency: remove,
      environment_context: remove,
      code_change_rules: remove,
      guidelines: remove,
      tool_instructions: trim,
      runtime_instructions: trim,
      last_instructions: remove,
    },
    ...(extra && { content: extra }),
  };
}
