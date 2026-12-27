/** Names a file or folder for people who look into it. A name can be in any script. */
export function idFrom(name: string, fallback: string, known: string[]): string {
  const words = name.normalize("NFKC").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const base = words.join("-").slice(0, 40).replace(/-$/, "") || fallback;
  const taken = new Set(known.map((id) => id.toLowerCase()));
  let id = base;
  for (let number = 2; taken.has(id); number++) id = `${base}-${number}`;
  return id;
}
