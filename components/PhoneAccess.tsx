"use client";

import { useEffect, useState, useTransition } from "react";
import clsx from "clsx";
import { phoneStatus, setPhoneAccess, startPhonePairing, stopPhonePairing, unpairPhone } from "@/app/phone-actions";
import type { PhonePairing, PhoneView } from "@/lib/phone-view";
import { useI18n } from "./I18n";
import { quietButton } from "./styles";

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
    <div className="flex flex-col gap-4">
      <label htmlFor="set-phone-enabled" className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[14px] leading-5 text-ink pointer-coarse:min-h-10">
        <input
          id="set-phone-enabled"
          type="checkbox"
          checked={view.enabled}
          disabled={pending}
          onChange={(e) => toggle(e.target.checked)}
          className="size-4 shrink-0 accent-accent-fill"
        />
        <span>{t("setPhoneEnable")}</span>
      </label>

      {view.enabled && (
        <div className="flex flex-col gap-3">
          <p className={hintText}>{t("setPhoneWarn")}</p>
          {view.urls.length > 0 ? (
            <div className="text-[13px] leading-5 text-ink-2">
              {t("setPhoneOpen")}{" "}
              {view.urls.map((url, i) => (
                <span key={url}>
                  {i > 0 && ", "}
                  <span className="font-mono text-ink select-all">{url}</span>
                </span>
              ))}
            </div>
          ) : (
            <p role="status" className={clsx("text-[13px] leading-5", view.problem ? "text-danger" : "text-ink-3")}>
              {view.problem ? problemText : t("setPhoneStarting")}
            </p>
          )}

          {pairing ? (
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
          ) : (
            view.urls.length > 0 && (
              <div>
                <button type="button" disabled={pending} onClick={pair} className={quietButton}>
                  {t("setPhonePair")}
                </button>
              </div>
            )
          )}
          {paired && (
            <p role="status" className="text-[13px] leading-5 text-ink">
              {t("setPhonePaired").replace("{name}", paired)}
            </p>
          )}
        </div>
      )}

      {(view.enabled || view.devices.length > 0) && (
        <div>
          <h3 className="mb-1.5 text-[13px] font-medium text-ink-2">{t("setPhoneDevices")}</h3>
          {view.devices.length ? (
            <ul className="flex flex-col gap-1.5">
              {view.devices.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] leading-5">
                  <span className="min-w-0">
                    <span className="text-ink">{d.name}</span>
                    <span className="text-ink-3">
                      {" · "}
                      {t("setPhoneSince").replace("{date}", when(d.created_at))}
                      {d.last_seen_at && ` · ${t("setPhoneSeen").replace("{date}", when(d.last_seen_at))}`}
                    </span>
                  </span>
                  <button type="button" disabled={pending} onClick={() => run(() => unpairPhone(d.id))} className={quietButton}>
                    {t("setPhoneUnpair")}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] leading-5 text-ink-3">{t("setPhoneNoDevices")}</p>
          )}
          {view.devices.length > 0 && <p className={clsx(hintText, "mt-1.5")}>{t("setPhoneUnpairHint")}</p>}
        </div>
      )}

      {error && (
        <p role="alert" className="text-[13px] leading-5 text-danger">
          {t("setPhoneErr")}
        </p>
      )}
    </div>
  );
}
