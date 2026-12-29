import type { KeyboardEvent } from "react";

/** Whether the key is for the IME, such as Enter to confirm what it offers */
export const isComposing = ({ nativeEvent, keyCode }: KeyboardEvent): boolean =>
  // In Safari isComposing is false when Enter ends it.
  nativeEvent.isComposing || keyCode === 229;

/** Whether Enter ends the input */
export const isEnter = (event: KeyboardEvent): boolean =>
  event.key === "Enter" && !event.shiftKey && !isComposing(event);
