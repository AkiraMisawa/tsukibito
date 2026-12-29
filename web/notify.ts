export const canNotify = () => "Notification" in window && Notification.permission === "granted";

/** Tells the user something outside of the page. A click on it leads to the page. */
export function notify(title: string, options: NotificationOptions, link: string): void {
  if (!canNotify()) return;
  const notification = new Notification(title, options);
  notification.onclick = () => {
    window.focus();
    // The window of the desktop app may be hidden.
    window.desktop?.show();
    location.hash = link;
    notification.close();
  };
}
