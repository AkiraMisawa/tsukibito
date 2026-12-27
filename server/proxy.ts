import { EnvHttpProxyAgent, setGlobalDispatcher } from "undici";

/** A model can think for long before it says anything. The usual limit is 5 minutes. */
const LONGEST_SILENCE_MS = 15 * 60_000;
const THIS_COMPUTER = ["localhost", "127.0.0.1", "[::1]"];

/**
 * Node.js takes no notice of HTTPS_PROXY by itself, and requests to models go through the app. The
 * programs of the SDKs, which would send them otherwise, do.
 */
export function useProxyOfEnvironment({ NO_PROXY, no_proxy = NO_PROXY }: NodeJS.ProcessEnv = process.env): void {
  const noProxy = [no_proxy, ...THIS_COMPUTER].filter(Boolean).join(",");
  const timeouts = { headersTimeout: LONGEST_SILENCE_MS, bodyTimeout: LONGEST_SILENCE_MS };
  setGlobalDispatcher(new EnvHttpProxyAgent({ noProxy, ...timeouts }));
}
