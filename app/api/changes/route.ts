import { changeStamp } from "@/lib/db";

export const dynamic = "force-dynamic";

/** The change stamp the open app polls (components/LiveRefresh.tsx). Local only, nothing is sent anywhere. */
export function GET() {
  return Response.json({ stamp: changeStamp() }, { headers: { "Cache-Control": "no-store" } });
}
