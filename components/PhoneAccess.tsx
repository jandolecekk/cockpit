"use client";

import { useEffect, useState, useTransition } from "react";
import { phoneStatus, setPhoneAccess, startPhonePairing, stopPhonePairing, unpairPhone } from "@/app/phone-actions";
import type { PhonePairing, PhoneView } from "@/lib/phone-view";
import { useI18n } from "./I18n";
import { quietButton } from "./styles";
import { Group, Row, Switch } from "./settings/parts";

const hintText = "text-[12px] leading-[18px] text-ink-3";

/**
 * Settings → Phone: phone access on or off, pairing a phone with a QR code, and the paired devices.
 * Each change takes effect at once (app/phone-actions.ts), apart from the Save button of the form
 * around it: every button here is type="button".
 */
export function PhoneAccess({ initial }: { initial: PhoneView }) {
  const { t, locale, timezone } = useI18n();
  const [view, setView] = useState(initial);
  // The code on screen, and the devices that were paired before it: a new one means the code was used.
  const [pairing, setPairing] = useState<{ data: PhonePairing; known: number[] } | null>(null);
  const [paired, setPaired] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();

  const run = (action: () => Promise<{ ok: true; view: PhoneView } | { ok: false }>, after?: () => void) =>
    start(async () => {
      setError(false);
      const r = await action().catch(() => null);
      if (r?.ok) {
        setView(r.view);
        after?.();
      } else setError(true);
    });

  // While a code is on screen: every 2 s, see whether a phone used it; close it once one did or it ran out.
  useEffect(() => {
    if (!pairing) return;
    const timer = setInterval(async () => {
      const r = await phoneStatus().catch(() => null);
      if (!r?.ok) return;
      setView(r.view);
      const fresh = r.view.devices.find((d) => !pairing.known.includes(d.id));
      if (fresh) {
        setPairing(null);
        setPaired(fresh.name);
      } else if (!r.view.pairing || Date.parse(pairing.data.expiresAt) <= Date.now()) setPairing(null);
    }, 2000);
    return () => clearInterval(timer);
  }, [pairing]);

  // Just turned on and still starting: look again shortly.
  const starting = view.enabled && !view.urls.length && !view.problem;
  useEffect(() => {
    if (!starting) return;
    const timer = setTimeout(async () => {
      const r = await phoneStatus().catch(() => null);
      if (r?.ok) setView(r.view);
    }, 1500);
    return () => clearTimeout(timer);
  }, [starting, view]);

  const when = (iso: string) =>
    new Intl.DateTimeFormat(locale, { timeZone: timezone, day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

  const toggle = (on: boolean) => {
    setPaired(null);
    if (!on) setPairing(null);
    run(() => setPhoneAccess(on));
  };

  const pair = () =>
    start(async () => {
      setError(false);
      setPaired(null);
      const r = await startPhonePairing().catch(() => null);
      if (!r?.ok) return setError(true);
      setView(r.view);
      setPairing({ data: r.pairing, known: r.view.devices.map((d) => d.id) });
    });

  const problemText =
    view.problem === "portBusy" ? t("setPhoneBusy").replace("{port}", String(view.port)) : view.problem === "noNetwork" ? t("setPhoneNoNetwork") : t("setPhoneFailed");
  const n = pairing?.data.qr.size ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <Group footer={view.enabled ? t("setPhoneWarn") : t("setPhoneNote")}>
        <Row label={t("setPhoneEnable")} htmlFor="set-phone-enabled">
          <Switch id="set-phone-enabled" checked={view.enabled} disabled={pending} onChange={toggle} />
        </Row>
        {view.enabled && (
          <Row
            label={view.urls.length ? t("setPhoneOpen") : view.problem ? <span className="text-danger">{problemText}</span> : <span className="text-ink-3">{t("setPhoneStarting")}</span>}
            below={
              pairing ? (
                <div className="flex flex-col gap-4 rounded-lg bg-ink/[0.04] p-4 sm:flex-row sm:items-start">
                  {/* Black on white in either theme: a camera reads a QR code best that way. */}
                  <svg viewBox={`-3 -3 ${n + 6} ${n + 6}`} className="size-44 shrink-0 rounded-md" role="img" aria-label={t("setPhonePairScan")}>
                    <rect x={-3} y={-3} width={n + 6} height={n + 6} fill="#fff" />
                    <path d={pairing.data.qr.path} fill="#000" shapeRendering="crispEdges" />
                  </svg>
                  <div className="flex min-w-0 flex-col gap-2 text-[13px] leading-5 text-ink-2">
                    <p className="text-ink">{t("setPhonePairScan")}</p>
                    <p>{t("setPhonePairType").replace("{url}", pairing.data.url)}</p>
                    <p className="font-mono text-[22px] leading-7 tracking-[0.12em] text-ink select-all">{pairing.data.code}</p>
                    <p className={hintText}>{t("setPhonePairValid")}</p>
                    <div>
                      <button type="button" onClick={() => run(stopPhonePairing, () => setPairing(null))} className={quietButton}>
                        {t("setPhonePairClose")}
                      </button>
                    </div>
                  </div>
                </div>
              ) : paired ? (
                <p role="status" className="text-[13px] leading-5 text-ink">
                  {t("setPhonePaired").replace("{name}", paired)}
                </p>
              ) : null
            }
          >
            {view.urls.length > 0 ? (
              <>
                <span className="font-mono text-[12px] text-ink select-all">{view.urls.join(", ")}</span>
                {!pairing && (
                  <button type="button" disabled={pending} onClick={pair} className={quietButton}>
                    {t("setPhonePair")}
                  </button>
                )}
              </>
            ) : null}
          </Row>
        )}
      </Group>

      {(view.enabled || view.devices.length > 0) && (
        <Group title={t("setPhoneDevices")} footer={view.devices.length > 0 ? t("setPhoneUnpairHint") : undefined}>
          {view.devices.length ? (
            view.devices.map((d) => (
              <Row
                key={d.id}
                label={d.name}
                hint={`${t("setPhoneSince").replace("{date}", when(d.created_at))}${d.last_seen_at ? ` · ${t("setPhoneSeen").replace("{date}", when(d.last_seen_at))}` : ""}`}
              >
                <button type="button" disabled={pending} onClick={() => run(() => unpairPhone(d.id))} className={quietButton}>
                  {t("setPhoneUnpair")}
                </button>
              </Row>
            ))
          ) : (
            <Row label={<span className="text-ink-3">{t("setPhoneNoDevices")}</span>} />
          )}
        </Group>
      )}

      {error && (
        <p role="alert" className="px-3 text-[12px] leading-[17px] text-danger">
          {t("setPhoneErr")}
        </p>
      )}
    </div>
  );
}
