import { exportResponse } from "@/lib/export";

export const dynamic = "force-dynamic";

/**
 * Export your data (lib/export.ts): GET /api/export?format=json|csv|md as a download, never cached.
 * proxy.ts runs before it like before every request, so only this app on this machine gets it.
 */
export function GET(request: Request) {
  return exportResponse(new URL(request.url));
}
