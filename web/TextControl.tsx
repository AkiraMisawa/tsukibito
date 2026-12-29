import { useEffect, useRef, useState } from "react";
import { useSaveOnLeave } from "./useSaveOnLeave.ts";

/** How a value is written in a text field. An empty field stands for the default. */
export type Format = { write: (value: unknown) => string; read: (text: string) => unknown };

export const asText: Format = { write: (value) => String(value ?? ""), read: (text) => text.trim() };

export type TextProps = {
  label: string;
  value: unknown;
  format: Format;
  multiline?: boolean;
  type?: "text" | "number" | "time";
  /** Whether a form refuses to go on without it */
  required?: boolean;
  placeholder?: string;
  /** The id of a list with suggestions */
  list?: string;
  /** Gets the text as it is while the user types, for a form that keeps what isn't saved yet. */
  onType?: (text: string) => void;
  onChange: (value: unknown) => Promise<void>;
};

/** Saves when the user leaves the field, or with Enter if it has one line. */
export function TextControl(props: TextProps) {
  const { label, value, format, multiline, type = "text", required, placeholder, list, onType, onChange } = props;
  const written = format.write(value);
  const [text, setText] = useState(written);

  /** Whether the user has typed something that isn't saved yet */
  const typing = useRef(false);

  // It can change elsewhere, for example in the file. What the user is typing stays.
  useEffect(() => {
    if (!typing.current) setText(written);
  }, [written]);

  function change(text: string) {
    typing.current = true;
    setText(text);
    onType?.(text);
  }

  function save() {
    typing.current = false;
    if (text.trim() !== written) void onChange(text.trim() ? format.read(text) : undefined);
  }

  const field = {
    "aria-label": label,
    value: text,
    required,
    placeholder,
    ...useSaveOnLeave(save),
  };
  if (multiline) {
    return <textarea rows={2} {...field} onChange={(event) => change(event.target.value)} />;
  }
  return (
    <input
      type={type}
      list={list}
      {...field}
      onChange={(event) => change(event.target.value)}
      onKeyDown={({ key, nativeEvent }) => key === "Enter" && !nativeEvent.isComposing && save()}
    />
  );
}
