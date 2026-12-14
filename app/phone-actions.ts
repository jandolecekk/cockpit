"use server";

import { fromThisMac } from "@/lib/own-page";
import { reconcileGateway, gatewayStatus } from "@/lib/phone-gateway";
import { cancelPairCodes, createPairCode, revokeDevice } from "@/lib/phone";
import { pairingFor, phoneView, type PhonePairing, type PhoneView } from "@/lib/phone-view";
import { savePhoneEnabled, type SettingsSaveError } from "@/lib/settings";

// Settings → Phone (components/PhoneAccess.tsx). Every action is refused unless it comes from the
// app's own page on this Mac: a paired phone cannot turn access on or off, pair another device or
// unpair one (lib/own-page.ts).

export type PhoneResult = { ok: true; view: PhoneView } | { ok: false; error: "forbidden" | SettingsSaveError };
export type PairResult = { ok: true; pairing: PhonePairing; view: PhoneView } | { ok: false; error: "forbidden" | "off" | "notListening" };

/** Give a gateway that was just opened or closed a moment to say whether it listens. */
async function settle() {
  reconcileGateway();
  for (let i = 0; i < 10; i++) {
    const s = gatewayStatus();
    if (!s.enabled ? !s.listening.length : s.listening.length || s.problem) return;
    await new Promise((r) => setTimeout(r, 100));
  }
}

export async function phoneStatus(): Promise<PhoneResult> {
  if (!(await fromThisMac())) return { ok: false, error: "forbidden" };
  return { ok: true, view: phoneView() };
}

/** Turn phone access on or off. Off also ends a pairing in progress. */
export async function setPhoneAccess(on: boolean): Promise<PhoneResult> {
  if (!(await fromThisMac())) return { ok: false, error: "forbidden" };
  const saved = savePhoneEnabled(on === true);
  if (!saved.ok) return saved;
  if (!on) cancelPairCodes();
  await settle();
  return { ok: true, view: phoneView() };
}

/** A new pairing code, with the link and QR code for the phone. Only while the gateway listens. */
export async function startPhonePairing(): Promise<PairResult> {
  if (!(await fromThisMac())) return { ok: false, error: "forbidden" };
  const view = phoneView();
  if (!view.enabled) return { ok: false, error: "off" };
  if (!view.urls.length) return { ok: false, error: "notListening" };
  const { code, expiresAt } = createPairCode();
  return { ok: true, pairing: pairingFor(code, expiresAt, view.urls[0]), view: phoneView() };
}

/** Close the pairing screen: the code on it stops working. */
export async function stopPhonePairing(): Promise<PhoneResult> {
  if (!(await fromThisMac())) return { ok: false, error: "forbidden" };
  cancelPairCodes();
  return { ok: true, view: phoneView() };
}

export async function unpairPhone(id: number): Promise<PhoneResult> {
  if (!(await fromThisMac())) return { ok: false, error: "forbidden" };
  revokeDevice(Number(id));
  return { ok: true, view: phoneView() };
}
