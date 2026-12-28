import type { KeyboardEvent } from "react";

/** Whether Enter ends the input. The one that confirms what an IME offers doesn't. */
export function isEnter(event: KeyboardEvent): boolean {
  // In Safari isComposing is false at that moment.
  const composing = event.nativeEvent.isComposing || event.keyCode === 229;
  return event.key === "Enter" && !event.shiftKey && !composing;
}
