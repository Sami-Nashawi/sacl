"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { HeadingFilter, compassUnreliable, headingFromEvent, isStale } from "./compass-heading";

// "waiting": listening but no valid sample yet. "stale": samples stopped —
// heading is cleared rather than frozen. "on" only after a real sample.
export type CompassStatus = "off" | "needs-permission" | "waiting" | "on" | "stale" | "denied" | "unsupported";

// iOS Safari adds requestPermission() and webkitCompass* fields to these types.
type IOSOrientation = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<"granted" | "denied"> };
type OrientationEvt = DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };

const screenAngle = () =>
  (typeof screen !== "undefined" && screen.orientation?.angle) ||
  (typeof window !== "undefined" && typeof (window as { orientation?: number }).orientation === "number"
    ? (window as { orientation?: number }).orientation!
    : 0);

// Phone compass heading (degrees clockwise from north), tilt-compensated and
// time-smoothed (lib/compass-heading.ts). Only runs while enabled.
// On iPhone the user must tap a button once to allow motion access, so call request() from a click.
export function useCompass(enabled: boolean) {
  const [heading, setHeading] = useState<number | undefined>(undefined);
  const [status, setStatus] = useState<CompassStatus>("off");
  const [unreliable, setUnreliable] = useState(false);
  const [listening, setListening] = useState(false);
  const filter = useRef(new HeadingFilter());

  const request = useCallback(async () => {
    const api = DeviceOrientationEvent as IOSOrientation;
    if (typeof api.requestPermission === "function") {
      const answer = await api.requestPermission().catch(() => "denied");
      if (answer !== "granted") { setStatus("denied"); return; }
    }
    setListening(true);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setStatus("off"); setListening(false); setHeading(undefined); setUnreliable(false);
      filter.current.reset();
      return;
    }
    if (typeof DeviceOrientationEvent === "undefined") { setStatus("unsupported"); return; }
    const needsTap = typeof (DeviceOrientationEvent as IOSOrientation).requestPermission === "function";
    if (needsTap) setStatus("needs-permission"); else setListening(true);
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !listening) return;
    setStatus((s) => (s === "on" ? s : "waiting"));
    let lastSampleKey = "";
    const onOrient = (e: Event) => {
      const ev = e as OrientationEvt;
      const raw = headingFromEvent(
        { type: e.type, alpha: ev.alpha, beta: ev.beta, gamma: ev.gamma, absolute: ev.absolute,
          webkitCompassHeading: ev.webkitCompassHeading, webkitCompassAccuracy: ev.webkitCompassAccuracy },
        screenAngle(),
      );
      if (raw === null) return; // relative-only or invalid: not north, ignore
      // Both event types can fire for the same physical sample; dedupe.
      const key = `${Math.round(raw * 10)}:${Math.round(ev.timeStamp / 8)}`;
      if (key === lastSampleKey) return;
      lastSampleKey = key;
      setUnreliable(compassUnreliable(ev.webkitCompassAccuracy));
      setHeading(filter.current.push(raw, performance.now()));
      setStatus("on");
    };
    // Listen to BOTH: some Android browsers expose deviceorientationabsolute
    // but never fire it, while deviceorientation with absolute=true works
    // (and vice versa). headingFromEvent rejects non-absolute samples.
    window.addEventListener("deviceorientationabsolute", onOrient);
    window.addEventListener("deviceorientation", onOrient);
    // Stale watchdog: a frozen heading is worse than none.
    const watchdog = setInterval(() => {
      if (isStale(performance.now(), filter.current.lastValidMs)) {
        setHeading(undefined);
        setStatus((s) => (s === "on" ? "stale" : s));
      }
    }, 500);
    return () => {
      window.removeEventListener("deviceorientationabsolute", onOrient);
      window.removeEventListener("deviceorientation", onOrient);
      clearInterval(watchdog);
    };
  }, [enabled, listening]);

  return { heading, status, unreliable, request };
}
