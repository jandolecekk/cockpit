import { NextResponse, type NextRequest } from "next/server";
import { getConfig } from "@/lib/config";
import { checkRequest } from "@/lib/host-check";

/**
 * Refuses requests that are not for this app on this machine: DNS rebinding and cross-site
 * changes (lib/host-check.ts). Runs on every request, static files included.
 */
export function proxy(request: NextRequest) {
  const verdict = checkRequest({
    host: request.headers.get("host"),
    origin: request.headers.get("origin"),
    method: request.method,
    port: process.env.PORT ?? null,
    allowedHosts: getConfig().allowedHosts,
  });
  if (verdict.ok) return NextResponse.next();
  return new NextResponse(`Forbidden: ${verdict.reason}. Open the cockpit at http://localhost or http://127.0.0.1.\n`, {
    status: 403,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
