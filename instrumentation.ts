// Runs once when the Next.js server starts (node_modules/next/dist/docs, "instrumentation.js").
// Starts the phone-access watcher (lib/phone-gateway.ts). It does nothing while phone access is
// off in Settings, which is the default.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // `next build` loads this file too: no gateway while building.
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startPhoneGateway } = await import("./lib/phone-gateway");
  startPhoneGateway(Number(process.env.PORT) || 3333);
}
