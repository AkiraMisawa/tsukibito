import { useEffect, useEffectEvent, type RefObject } from "react";

type Listener = (target: EventTarget | null) => void;

/** Everything that the key could close. What has opened last comes last, and is the only one that hears of a press */
const listeners: Listener[] = [];

function onKeyDown(event: KeyboardEvent): void {
  // With an IME, the key takes back what it offers.
  if (event.key === "Escape" && !event.isComposing && !event.defaultPrevented) pressEscape(event.target);
}

/** For a press that doesn't get out of `target` by itself, such as one that a grid has no use for */
export function pressEscape(target: EventTarget | null): void {
  // What opens over the page takes the key.
  if (!document.querySelector(":popover-open")) listeners.at(-1)?.(target);
}

/** Does something when Escape is pressed, unless something else has opened since. null leaves the key to others. */
export function useEscape(onPress: Listener | null): void {
  const onEscape = useEffectEvent((target: EventTarget | null) => onPress?.(target));
  const isWaiting = onPress !== null;

  useEffect(() => {
    if (!isWaiting) return;
    const listener: Listener = (target) => onEscape(target);
    // One for all of them. Adding it again changes nothing.
    addEventListener("keydown", onKeyDown);
    listeners.push(listener);
    return () => void listeners.splice(listeners.indexOf(listener), 1);
  }, [isWaiting]);
}

/** Goes to `link` with Escape while a pane is open. A field in the pane keeps the key for itself. */
export function useEscapeFrom(pane: RefObject<HTMLElement | null>, link: string | null): void {
  useEscape(link === null ? null : (target) => {
    const isInside = target instanceof Node && pane.current?.contains(target);
    if (!isInside || !isWriting(target)) location.assign(link);
  });
}

/** Whether the key belongs to a field, where what the user has typed isn't saved yet */
export function isWriting(target: EventTarget | null): boolean {
  const field = 'input:not([type="checkbox"], [type="radio"]), textarea, select, [contenteditable]';
  return target instanceof Element && !!target.closest(field);
}
