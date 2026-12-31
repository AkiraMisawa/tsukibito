import { useEffect, useState } from "react";
import { readPlace, type Place } from "../shared/places.ts";

export * from "../shared/places.ts";

/**
 * What is on the screen, and its address. `location` can be ahead of it: the browser changes that when
 * a link is pressed, and tells the page only a moment later, in which it can be drawn once more.
 */
export function usePlace(): { place: Place; address: string } {
  const read = () => ({ place: readPlace(location.hash), address: location.hash });
  const [shown, setShown] = useState(read);
  useEffect(() => {
    const onHashChange = () => {
      const now = read();
      setShown((shown) => (shown.address === now.address ? shown : now));
    };
    addEventListener("hashchange", onHashChange);
    // The address can have changed after the first drawing, when nobody listened yet.
    onHashChange();
    return () => removeEventListener("hashchange", onHashChange);
  }, []);
  return shown;
}
