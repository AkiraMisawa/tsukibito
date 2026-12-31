import type { TemplateProgram } from "../shared/config.ts";
import { fetchTemplate, RequestError } from "./api.ts";

const NAMES: Record<TemplateProgram, string> = { powerpoint: "PowerPoint", word: "Word" };

/** Opens the template that the settings name. null if they name none. One that can't be used never becomes a plain file. */
export async function openTemplate<Frame>(program: TemplateProgram, read: (bytes: Uint8Array) => Frame): Promise<Frame | null> {
  const bytes = await fetchTemplate(program);
  if (!bytes) return null;
  try {
    return read(bytes);
  } catch (error) {
    console.error(error);
    throw new RequestError({ code: "template-invalid", detail: NAMES[program] });
  }
}
