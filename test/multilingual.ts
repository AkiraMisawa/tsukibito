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
