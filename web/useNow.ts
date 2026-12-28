import { useEffect, useState } from "react";

const INTERVAL_MS = 30_000;

/** The current time in ms, for texts that say how long ago something was */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}
