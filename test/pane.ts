import { page } from "./browser.ts";

/** What takes the place of a page while something else is above it */
export const PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";

type Place = { id: string; x: number; y: number; width: number; height: number };
type Watched = { placed: Place | null };

/** Has the screen believe that it is in the desktop app, which draws a page above its place. Here only the place is noted. */
export async function pretendDesktop(): Promise<void> {
  await page.addInitScript((picture: string) => {
    const place = (id: string, bounds: Omit<Place, "id"> | null) => {
      Object.assign(window, { placed: bounds && { id, ...bounds } });
    };
    Object.assign(window, { placed: null, desktop: { show: () => {}, focus: () => {}, place, still: async () => picture } });
  }, PIXEL);
}

export const pane = () => page.getByRole("complementary", { name: "Browser" });
/** A button of the pane */
export const button = (name: string) => pane().getByRole("button", { name, exact: true });
export const address = () => pane().getByRole("textbox", { name: "Address" });
/** The page that the user sees, and where. null if there is none */
export const placed = () => page.evaluate(() => (window as unknown as Watched).placed);

/** Whether a page stands where the pane has its place for it */
export async function isInPlace(): Promise<boolean> {
  const [place, box] = [await placed(), await pane().locator(".place").boundingBox()];
  return !!place && !!box && (["x", "y", "width", "height"] as const).every((key) => Math.abs(place[key] - box[key]) < 1);
}
