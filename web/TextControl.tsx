import { useEffect, useState } from "react";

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
  /** Hears every keystroke, for a form that keeps what is typed before it is saved */
  onType?: (text: string) => void;
  onChange: (value: unknown) => Promise<void>;
};

/** Saves when the user leaves the field, or with Enter if it has one line. */
export function TextControl(props: TextProps) {
  const { label, value, format, multiline, type = "text", required, placeholder, list, onType, onChange } = props;
  const written = format.write(value);
  const [text, setText] = useState(written);

  // It can change elsewhere, for example in the file.
  useEffect(() => setText(written), [written]);

  function save() {
    if (text.trim() !== written) void onChange(text.trim() ? format.read(text) : undefined);
  }

  const edit = (text: string) => {
    setText(text);
    onType?.(text);
  };

  const field = {
    "aria-label": label,
    value: text,
    required,
    placeholder,
    onBlur: save,
  };
  if (multiline) {
    return <textarea rows={2} {...field} onChange={(event) => edit(event.target.value)} />;
  }
  return (
    <input
      type={type}
      list={list}
      {...field}
      onChange={(event) => edit(event.target.value)}
      onKeyDown={({ key, nativeEvent }) => key === "Enter" && !nativeEvent.isComposing && save()}
    />
  );
}
