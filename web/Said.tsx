import { useTexts } from "./language.ts";

/** What an expert says about its question, marked as its words so that nobody takes them for the app's */
export function Said({ text }: { text?: string }) {
  const texts = useTexts().approval;
  if (!text) return null;
  return (
    <p className="said">
      <span className="small dim">{texts.said}</span>
      {text}
    </p>
  );
}
