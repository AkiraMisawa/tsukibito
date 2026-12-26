import type { ConfigFile } from "../shared/config.ts";

/** Names of settings that hold something secret, such as API_KEY or Authorization */
const SECRET_NAME = /key|token|secret|passw|auth|credential/i;
/** The same inside of a text: --token=abc or --token abc */
const SECRET_TEXT = /(key|token|secret|password)[=:]\s*[^\s$]|-(key|token|secret|password) [^\s$-]/i;
/** Such as https://me:abc@example.com */
const SECRET_ADDRESS = /:\/\/[^/@\s]*:[^/@\s$]+@/;
/** Such as the value of MAX_TOKENS */
const HARMLESS = /^(\d{0,7}|true|false)$/i;

/**
 * Finds a password or key in the settings of the MCP servers and returns its place. One that only
 * names an environment variable, as in ${env:NAME}, is fine.
 */
export function findSecret({ mcpServers = {} }: ConfigFile): string | null {
  for (const [name, server] of Object.entries(mcpServers)) {
    const place = `mcpServers.${name}`;
    const [kind, values = {}, text] =
      "command" in server
        ? (["env", server.env, (server.args ?? []).join(" ")] as const)
        : (["headers", server.headers, server.url] as const);
    for (const [key, value] of Object.entries(values)) {
      const isNamed = SECRET_NAME.test(key) && !HARMLESS.test(value) && !value.includes("${env:");
      if (isNamed || hasSecret(value)) return `${place}.${kind}.${key}`;
    }
    if (hasSecret(text)) return place;
  }
  return null;
}

function hasSecret(text: string): boolean {
  return SECRET_TEXT.test(text) || SECRET_ADDRESS.test(text);
}
