import { useState } from "react";
import { useTexts } from "./language.ts";

/** Asks the browser to allow notifications. Shows nothing if it does. */
export function AllowNotifications() {
  const texts = useTexts().notifications;
  const [permission, setPermission] = useState(() =>
    "Notification" in window ? Notification.permission : "granted",
  );
  if (permission === "granted") return null;
  if (permission === "denied") return <p className="small dim">{texts.denied}</p>;
  return (
    // Browsers show their question only after a click.
    <button type="button" onClick={() => void Notification.requestPermission().then(setPermission)}>
      {texts.allow}
    </button>
  );
}
