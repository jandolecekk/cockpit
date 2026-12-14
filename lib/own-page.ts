import { headers } from "next/headers";
import { getConfig } from "./config.ts";
import { checkRequest } from "./host-check.ts";
import { PHONE_HEADER } from "./phone.ts";

/**
 * For server actions that change the config or phone access: the request must be the app's own
 * page on this Mac posting to the app. That is the same check proxy.ts makes on every request
 * (lib/host-check.ts), made again here and stricter: a browser always sends Origin with a server
 * action, so one without it is refused. A request a paired phone made through the gateway
 * (lib/phone-gateway.ts) is refused too, whatever page it came from: Settings stays on the Mac.
 */
export async function fromThisMac(): Promise<boolean> {
  const h = await headers();
  if (h.has(PHONE_HEADER)) return false;
  const origin = h.get("origin");
  if (!origin) return false;
  return checkRequest({ host: h.get("host"), origin, method: "POST", port: process.env.PORT ?? null, allowedHosts: getConfig().allowedHosts }).ok;
}
