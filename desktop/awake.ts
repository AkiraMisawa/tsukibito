import { powerSaveBlocker } from "electron";

const CHECK_MS = 1000;
/** When one reply ends and the next begins, nobody is at work for a moment, and the computer could fall asleep in it. */
const REST_MS = 5000;

/** Keeps the computer from going to sleep for lack of use during work. The screen may turn off. */
export function stayAwakeDuring(isAtWork: () => Promise<boolean>, isWanted: () => boolean): void {
  let blocker: number | undefined;
  let workedAt = -Infinity;
  setInterval(async () => {
    if (await isAtWork()) workedAt = Date.now();
    if (isWanted() && Date.now() - workedAt < REST_MS) {
      blocker ??= powerSaveBlocker.start("prevent-app-suspension");
    } else if (blocker !== undefined) {
      powerSaveBlocker.stop(blocker);
      blocker = undefined;
    }
  }, CHECK_MS);
}
