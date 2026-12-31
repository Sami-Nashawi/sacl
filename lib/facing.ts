import { useEffect, useRef, useState } from "react";
import { shortestDiff, wrap360 } from "./angle";

export type FacingSource = "walking" | "compass" | "none";

// Which way are you facing? Walking direction while moving (more reliable than a compass near steel),
// the compass when standing still, and the last known walking direction as a fallback.
export function chooseFacing(
  gps: { moving: boolean; heading?: number },
  compassHeading?: number,
): { facing?: number; source: FacingSource } {
  if (gps.moving && gps.heading !== undefined) return { facing: gps.heading, source: "walking" };
  if (compassHeading !== undefined) return { facing: compassHeading, source: "compass" };
  if (gps.heading !== undefined) return { facing: gps.heading, source: "walking" };
  return { source: "none" };
}

/**
 * Hysteresis on the walking/compass switch: GPS "moving" flickers at walking
 * speed, and switching source instantly snapped the arrow between two
 * different headings. The moving state must now be stable for `stableMs`
 * before the source changes.
 */
export class FacingChooser {
  private source: FacingSource = "none";
  private candidateSince: number | undefined;

  constructor(private stableMs = 800) {}

  choose(
    gps: { moving: boolean; heading?: number },
    compassHeading: number | undefined,
    nowMs: number,
  ): { facing?: number; source: FacingSource } {
    const wanted = chooseFacing(gps, compassHeading);
    if (this.source === "none" || wanted.source === "none" || wanted.source === this.source) {
      this.source = wanted.source;
      this.candidateSince = undefined;
      return wanted;
    }
    if (this.candidateSince === undefined) this.candidateSince = nowMs;
    if (nowMs - this.candidateSince >= this.stableMs) {
      this.source = wanted.source;
      this.candidateSince = undefined;
      return wanted;
    }
    // Not stable yet: keep the current source's heading if we still have it.
    const held = this.source === "walking"
      ? (gps.heading !== undefined ? { facing: gps.heading, source: "walking" as const } : undefined)
      : (compassHeading !== undefined ? { facing: compassHeading, source: "compass" as const } : undefined);
    return held ?? wanted;
  }
}

/** One blend step toward a target facing angle (circular, time-based). */
export function blendFacing(current: number, target: number, dtMs: number, tauMs = 250): number {
  const k = 1 - Math.exp(-Math.max(0, dtMs) / tauMs);
  return wrap360(current + k * shortestDiff(target, current));
}

/**
 * Smooths the displayed facing angle across source switches and sensor
 * updates so the arrow glides instead of snapping. Undefined target (no
 * facing known) clears immediately — never show a stale direction.
 */
export function useBlendedFacing(target: number | undefined): number | undefined {
  const [shown, setShown] = useState<number | undefined>(target);
  const shownRef = useRef<number | undefined>(target);
  const targetRef = useRef<number | undefined>(target);
  targetRef.current = target;

  useEffect(() => {
    if (target === undefined) {
      shownRef.current = undefined;
      setShown(undefined);
      return;
    }
    if (shownRef.current === undefined) {
      shownRef.current = target;
      setShown(target);
      return;
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const t = targetRef.current;
      if (t === undefined || shownRef.current === undefined) return;
      const next = blendFacing(shownRef.current, t, now - last);
      last = now;
      shownRef.current = next;
      setShown(next);
      if (Math.abs(shortestDiff(t, next)) > 0.5) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);

  return target === undefined ? undefined : shown;
}
