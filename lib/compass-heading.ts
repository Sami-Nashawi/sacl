import { shortestDiff, wrap360 } from "./angle";

// Pure compass-heading maths, kept separate from the hook so it can be tested
// with synthetic sensor streams (tests/compass-simulation.test.ts).
//
// Why the old compass jumped left/right and sometimes froze:
// - smoothing was 0.25 PER EVENT; at ~60 events/sec that passes magnetic
//   jitter almost straight to the arrow;
// - alpha alone is only the heading when the phone is flat;
// - only one event type was listened to, and "on" was set before any valid
//   sample arrived, so a silent stream froze the arrow forever.

const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * Tilt-compensated heading (degrees clockwise from north) from
 * DeviceOrientation alpha/beta/gamma, using the W3C worked-example rotation
 * components (heading of the axis pointing out of the back of the screen,
 * projected to horizontal — the direction the user faces holding the phone
 * tilted). Flat phone (beta = gamma = 0) degenerates to 360 - alpha.
 * screenAngle corrects for landscape etc. (screen.orientation.angle).
 */
export function tiltCompensatedHeading(
  alpha: number, beta: number, gamma: number, screenAngle = 0,
): number {
  void gamma; // roll around the top edge does not move the top edge
  const a = rad(alpha), b = rad(beta);
  // Horizontal projection of the phone's top edge (device y axis) from the
  // rotation matrix: east = -sin(alpha)cos(beta), north = cos(alpha)cos(beta).
  // This is the direction the user faces holding the phone flat, pitched or
  // rolled. (The commonly copied screen-normal formula errs by up to 90
  // degrees when the phone is flat but rolled, so it is not used here.)
  const fx = -Math.sin(a) * Math.cos(b);
  const fy = Math.cos(a) * Math.cos(b);
  const heading = Math.hypot(fx, fy) < 1e-9 ? wrap360(360 - alpha) : wrap360((Math.atan2(fx, fy) * 180) / Math.PI);
  return wrap360(heading + screenAngle);
}

export type OrientationSample = {
  type?: string; // "deviceorientation" | "deviceorientationabsolute"
  alpha?: number | null;
  beta?: number | null;
  gamma?: number | null;
  absolute?: boolean;
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
};

/**
 * Heading from one orientation event, or null when the event carries no
 * north reference. iOS webkitCompassHeading wins (already tilt-compensated);
 * otherwise only absolute samples count — a relative alpha is NOT north and
 * must never be shown as a compass heading. iOS accuracy < 0 means the
 * heading itself is invalid.
 */
export function headingFromEvent(ev: OrientationSample, screenAngle = 0): number | null {
  if (typeof ev.webkitCompassHeading === "number" && Number.isFinite(ev.webkitCompassHeading)) {
    if (typeof ev.webkitCompassAccuracy === "number" && ev.webkitCompassAccuracy < 0) return null;
    return wrap360(ev.webkitCompassHeading + screenAngle);
  }
  const isAbsolute = ev.absolute === true || ev.type === "deviceorientationabsolute";
  if (!isAbsolute || ev.alpha === null || ev.alpha === undefined || !Number.isFinite(ev.alpha)) return null;
  return tiltCompensatedHeading(ev.alpha, ev.beta ?? 0, ev.gamma ?? 0, screenAngle);
}

/** iOS reports accuracy in degrees; > 25 (or negative) means calibrate. */
export function compassUnreliable(accuracy?: number): boolean {
  return typeof accuracy === "number" && (accuracy < 0 || accuracy > 25);
}

export const STALE_MS = 3000;
export const isStale = (nowMs: number, lastValidMs: number | undefined, staleMs = STALE_MS) =>
  lastValidMs === undefined || nowMs - lastValidMs > staleMs;

/**
 * Time-based circular low-pass with spike rejection and a small deadband.
 * - tau: smoothing time constant; gain depends on elapsed time, not on how
 *   many events the browser fires, so 60 Hz jitter is averaged away.
 * - A single-sample jump over `spikeDeg` is held back; it is only accepted
 *   if following samples stay near it (a real turn), never for one spike.
 * - Output only moves in steps of at least `deadbandDeg`, so a still phone
 *   shows a still arrow.
 */
export class HeadingFilter {
  private value: number | undefined;
  private output: number | undefined;
  private lastMs: number | undefined;
  private pending: { heading: number; sinceMs: number; count: number } | undefined;
  lastValidMs: number | undefined;

  constructor(
    private tauMs = 220,
    private spikeDeg = 45,
    private deadbandDeg = 1.5,
  ) {}

  reset() {
    this.value = this.output = this.lastMs = this.lastValidMs = undefined;
    this.pending = undefined;
  }

  /** Feed one raw heading sample; returns the displayed heading (or undefined). */
  push(raw: number, nowMs: number): number | undefined {
    this.lastValidMs = nowMs;
    if (this.value === undefined || this.lastMs === undefined) {
      this.value = this.output = wrap360(raw);
      this.lastMs = nowMs;
      return this.output;
    }
    const jump = Math.abs(shortestDiff(raw, this.value));
    if (jump > this.spikeDeg) {
      // Possible spike (steel, vehicle, magnet in a case). Hold it unless
      // the stream stays there: 3 samples or 200 ms near the new heading.
      if (this.pending && Math.abs(shortestDiff(raw, this.pending.heading)) <= 20) {
        this.pending.count++;
        this.pending.heading = raw;
        if (this.pending.count >= 3 || nowMs - this.pending.sinceMs >= 200) {
          this.value = wrap360(raw);
          this.pending = undefined;
        } else {
          return this.output;
        }
      } else {
        this.pending = { heading: raw, sinceMs: nowMs, count: 1 };
        return this.output;
      }
    } else {
      this.pending = undefined;
    }
    const dt = Math.max(0, nowMs - this.lastMs);
    this.lastMs = nowMs;
    const k = 1 - Math.exp(-dt / this.tauMs);
    this.value = wrap360(this.value + k * shortestDiff(raw, this.value));
    if (this.output === undefined || Math.abs(shortestDiff(this.value, this.output)) >= this.deadbandDeg) {
      this.output = this.value;
    }
    return this.output;
  }

  /** Displayed heading, cleared once the stream has been silent too long. */
  valueAt(nowMs: number): number | undefined {
    return isStale(nowMs, this.lastValidMs) ? undefined : this.output;
  }
}

/** Shortest-path cumulative rotation for the arrow: 359 -> 1 turns +2, not -358. */
export function cumulativeRotation(previous: number, target: number): number {
  return previous + shortestDiff(target, wrap360(previous));
}
