import { useState } from "react";
import { useTexts } from "./language.ts";

/** Deletes something only after the user has confirmed it */
export function DeleteButton({ onDelete }: { onDelete: () => Promise<void> }) {
  const { chats: texts, project } = useTexts();
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <button type="button" className="plain" onClick={() => setAsking(true)}>
        {project.delete}
      </button>
    );
  }
  return (
    <>
      <span className="small dim">{texts.deleteWarning}</span>
      <button type="button" className="plain alert" onClick={() => void onDelete()}>
        {texts.confirmDelete}
      </button>
      <button type="button" className="plain" onClick={() => setAsking(false)}>
        {texts.cancel}
      </button>
    </>
  );
}
