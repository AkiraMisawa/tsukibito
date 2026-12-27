// Input in other languages for the tests that need it.

/** "GBP rate" with full-width letters */
export const FULL_WIDTH_TEXT = "ＧＢＰの相場";
/** The same words as a user would type them in a search */
export const HALF_WIDTH_QUERY = "gbp 相場";

/** "Item name", and the same in Shift_JIS as in a CSV file written by Excel in Japanese */
export const JAPANESE_TEXT = "品名";
export const JAPANESE_TEXT_IN_SHIFT_JIS = Buffer.from([0x95, 0x69, 0x96, 0xbc]);

/** "**Up (yen weaker)** it is.": Markdown in which punctuation comes right before the closing mark */
export const JAPANESE_BOLD = "**上昇（円安）**です。";

/** What an IME shows while the user types, and what the user confirms */
export const JAPANESE_TYPED = "にほん";
export const JAPANESE_CONFIRMED = "日本";

/** What a user might write to a real model. The facts have to survive in a request to an expert. */
export const JAPANESE_MESSAGES = {
  topic: "これから話すのは西倉庫の11月の棚卸しのこと。まだ何もしなくていいよ。",
  difference: "梨が帳簿だと120箱、棚には96箱しかない。原因を調べてもらって。",
  differenceFacts: [/120/, /96/, /西|West/i, /11月|Nov/i],
  automatic: "在庫担当に、平日の毎朝8時に西倉庫の箱数を数えてもらうようにして。",
  known: "りんごはどっちの倉庫に置いてある?",
  knownAnswer: /東|East/i,
  phrase: "「お世話になっております」を英語のメールで書くなら、どんな一文がいい?",
  twoExperts: "西倉庫に今何箱あるかと、未払いの請求書が何件あるかを教えて。",
  combine: "西倉庫の箱数は、未払いの請求書1件あたり何箱になる? 計算して教えて。",
  lookUp:
    "夜間バッチが出す在庫の差は、どの結果ファイルのどの列に入る? 計算の元になる入力ファイルも教えて。",
  mismatch: "昨日の夜、りんごが棚に50箱、帳簿では53箱だった。なぜ合わないのか考えて。",
  vague: "例の数字、この前話したとおりに直しておいて。",
};
