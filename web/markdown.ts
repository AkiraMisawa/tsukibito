import remarkCjkFriendly from "remark-cjk-friendly";
import remarkGfm from "remark-gfm";

/** Without the second one, bold text next to Japanese punctuation shows its asterisks. */
export const markdownPlugins = [remarkGfm, remarkCjkFriendly];
