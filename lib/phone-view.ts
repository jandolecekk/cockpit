// What Settings → Phone shows, and the pairing code's QR picture. Server only (database, network).
import qrcode from "qrcode-generator";
import { gatewayStatus, type GatewayStatus } from "./phone-gateway.ts";
import { formatCode, listDevices, pairCodeOpen, type PhoneDevice } from "./phone.ts";

export type PhoneView = {
  enabled: boolean;
  port: number;
  /** Where a phone opens the cockpit now ("http://192.168.1.20:3336"); empty while off or not listening. */
  urls: string[];
  problem: GatewayStatus["problem"];
  devices: PhoneDevice[];
  /** A pairing code is waiting to be used. */
  pairing: boolean;
};

export function phoneView(): PhoneView {
  const s = gatewayStatus();
  return {
    enabled: s.enabled,
    port: s.port,
    urls: s.listening.map((a) => `http://${a}:${s.port}`),
    problem: s.problem,
    devices: listDevices(),
    pairing: pairCodeOpen(),
  };
}

/** A QR code as one SVG path on a grid of `size` × `size` modules (no quiet zone: the page adds it). */
export function qrPath(text: string): { size: number; path: string } {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let path = "";
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (qr.isDark(r, c)) path += `M${c} ${r}h1v1h-1z`;
  return { size, path };
}

export type PhonePairing = { code: string; url: string; pairUrl: string; expiresAt: string; qr: { size: number; path: string } };

/** The pairing screen for a new code: the link in the QR code carries the code; the address alone is for typing it. */
export function pairingFor(code: string, expiresAt: string, base: string): PhonePairing {
  const pairUrl = `${base}/pair?code=${code}`;
  return { code: formatCode(code), url: base, pairUrl, expiresAt, qr: qrPath(pairUrl) };
}

