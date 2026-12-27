import { useId, useMemo } from "react";
import { fontSizes, readFonts } from "../shared/appearance.ts";
import { hasFont } from "./appearance.ts";
import { useTexts } from "./language.ts";
import { asText, TextControl } from "./TextControl.tsx";

export const FONT_SIZES = Array.from({ length: fontSizes.most - fontSizes.least + 1 }, (_, index) =>
  String(fontSizes.least + index),
);

/** Fonts of Windows, macOS and Linux, and some that are often installed. Those that are there are suggested. */
const FONTS = [
  ...["Yu Gothic UI", "Meiryo", "BIZ UDPGothic", "Segoe UI", "Aptos"],
  ...["Hiragino Sans", "Helvetica Neue", "Noto Sans JP", "Noto Sans CJK JP", "Inter", "Arial"],
];
const CODE_FONTS = [
  ...["Cascadia Code", "Consolas", "BIZ UDGothic", "MS Gothic", "SF Mono", "Menlo"],
  ...["JetBrains Mono", "HackGen", "UDEV Gothic", "Noto Sans Mono CJK JP", "DejaVu Sans Mono"],
];

type FontProps = {
  label: string;
  value: string | undefined;
  isForCode: boolean;
  onChange: (value: unknown) => Promise<void>;
};

/** Takes the name of any font, and says if it isn't there */
export function FontControl({ label, value, isForCode, onChange }: FontProps) {
  const texts = useTexts().settings;
  const id = useId();
  const suggestions = useMemo(() => (isForCode ? CODE_FONTS : FONTS).filter(hasFont), [isForCode]);
  const missing = readFonts(value ?? "").filter((name) => !hasFont(name));
  return (
    <>
      <TextControl
        label={label}
        value={value}
        format={asText}
        placeholder={isForCode ? "IBM Plex Mono" : "IBM Plex Sans JP"}
        list={id}
        onChange={onChange}
      />
      <datalist id={id}>
        {suggestions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {missing.length > 0 && <p className="notice">{texts.missingFonts(missing.join(", "))}</p>}
    </>
  );
}
