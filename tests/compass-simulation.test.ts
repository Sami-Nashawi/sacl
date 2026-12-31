// Compass simulation: OLD algorithm vs NEW filter on synthetic 60 Hz sensor
// streams, reproducing Sami's report ("goes right for 1 sec and left without
// any move from my side, and sometimes not working at all").
// Numbers are logged so they can be shown to Sami.
import { describe, expect, it } from "vitest";
import { shortestDiff, wrap360 } from "@/lib/angle";
import {
  HeadingFilter, cumulativeRotation, headingFromEvent, isStale, tiltCompensatedHeading,
} from "@/lib/compass-heading";
import { FacingChooser, blendFacing } from "@/lib/facing";

// Deterministic RNG so the simulation is stable.
const rng = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

// The old algorithm: 0.25 smoothing per event, alpha-only, 1-degree deadband.
class OldCompass {
  private last: number | undefined;
  push(raw: number): number | undefined {
    const prev = this.last;
    const next = prev === undefined ? raw : wrap360(prev + 0.25 * shortestDiff(raw, prev));
    if (prev !== undefined && Math.abs(shortestDiff(next, prev)) < 1) return prev;
    this.last = next;
    return next;
  }
}

const stats = (values: number[], truth: number) => {
  const errs = values.map((v) => shortestDiff(v, truth));
  const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
  const std = Math.sqrt(errs.reduce((a, e) => a + (e - mean) ** 2, 0) / errs.length);
  return { swing: Math.max(...errs) - Math.min(...errs), std, maxErr: Math.max(...errs.map(Math.abs)) };
};

describe("compass simulation (old vs new)", () => {
  it("1. standing still, ±15° jitter + 60° spikes, 10 s at 60 Hz: new arrow barely moves", () => {
    const rand = rng(42);
    const truth = 90; // facing east, not moving
    const oldC = new OldCompass();
    const newC = new HeadingFilter();
    const oldOut: number[] = [], newOut: number[] = [];
    for (let i = 0; i < 600; i++) {
      const t = i * (1000 / 60);
      let raw = truth + (rand() * 2 - 1) * 15;
      if (i % 120 === 60) raw = truth + 60; // magnetic spike for one sample
      const o = oldC.push(wrap360(raw)); if (o !== undefined) oldOut.push(o);
      const n = newC.push(wrap360(raw), t); if (n !== undefined) newOut.push(n);
    }
    const o = stats(oldOut.slice(60), truth), n = stats(newOut.slice(60), truth);
    console.log(`[sim] still+jitter  OLD swing=${o.swing.toFixed(1)}° std=${o.std.toFixed(1)}° maxErr=${o.maxErr.toFixed(1)}° | NEW swing=${n.swing.toFixed(1)}° std=${n.std.toFixed(1)}° maxErr=${n.maxErr.toFixed(1)}°`);
    expect(n.swing).toBeLessThan(o.swing / 2);
    expect(n.maxErr).toBeLessThan(10); // spikes never reach the arrow
    expect(o.maxErr).toBeGreaterThan(15); // old arrow visibly jumped
  });

  it("2. slow 90° turn over 2 s: new filter follows with small lag", () => {
    const oldC = new OldCompass();
    const newC = new HeadingFilter();
    let oldErr = 0, newErr = 0, samples = 0;
    for (let i = 0; i <= 180; i++) {
      const t = i * (1000 / 60);
      const truth = i < 30 ? 0 : i > 150 ? 90 : ((i - 30) / 120) * 90; // turn 0.5s..2.5s
      const o = oldC.push(truth), n = newC.push(truth, t);
      if (i >= 30 && i <= 150 && o !== undefined && n !== undefined) {
        oldErr += Math.abs(shortestDiff(o, truth));
        newErr += Math.abs(shortestDiff(n, truth));
        samples++;
      }
    }
    console.log(`[sim] 90° turn      OLD meanErr=${(oldErr / samples).toFixed(1)}° | NEW meanErr=${(newErr / samples).toFixed(1)}° (lag, settles at 90°)`);
    expect(newErr / samples).toBeLessThan(20); // ~tau * turn rate, no sticking
    expect(Math.abs(shortestDiff(newC.valueAt(180 * (1000 / 60))!, 90))).toBeLessThan(3);
  });

  it("3. tilting the phone while facing fixed: tilt compensation removes the error", () => {
    // Facing 45° (NE), phone pitched/rolled increasingly. Euler angles are
    // extracted from the true rotation, as the browser would report them.
    const H = 45;
    const errors: { beta: number; old: number; neu: number }[] = [];
    for (const beta of [0, 10, 20, 30, 40]) {
      // Rotation: yaw to heading, then pitch beta around device x, roll 15°.
      const a = ((360 - H) * Math.PI) / 180, b = (beta * Math.PI) / 180, g = (15 * Math.PI) / 180;
      // R = Rz(a) Rx(b) Ry(g); extract ZXY Euler angles back out.
      const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
      const R = [
        [ca * cg - sa * sb * sg, -sa * cb, ca * sg + sa * sb * cg],
        [sa * cg + ca * sb * sg, ca * cb, sa * sg - ca * sb * cg],
        [-cb * sg, sb, cb * cg],
      ];
      const alpha = wrap360((Math.atan2(-R[0][1], R[1][1]) * 180) / Math.PI);
      const betaOut = (Math.asin(R[2][1]) * 180) / Math.PI;
      const gammaOut = (Math.atan2(-R[2][0], R[2][2]) * 180) / Math.PI;
      const oldHeading = wrap360(360 - alpha);
      const newHeading = tiltCompensatedHeading(alpha, betaOut, gammaOut);
      errors.push({ beta, old: Math.abs(shortestDiff(oldHeading, H)), neu: Math.abs(shortestDiff(newHeading, H)) });
    }
    console.log(`[sim] tilt          ${errors.map((e) => `beta=${e.beta}° oldErr=${e.old.toFixed(1)}° newErr=${e.neu.toFixed(1)}°`).join(" | ")}`);
    // Alpha alone is exact only if it is a true Euler yaw; the tilt formula
    // must stay exact under pitch AND roll (the screen-normal formula
    // commonly copied for this errs up to 90° when flat-but-rolled).
    for (const e of errors) expect(e.neu).toBeLessThan(1);
  });

  it("3b. tilt compensation known cases", () => {
    expect(tiltCompensatedHeading(270, 0, 0)).toBeCloseTo(90); // flat, facing east
    expect(tiltCompensatedHeading(0, 0, 0)).toBeCloseTo(0); // flat, facing north
    expect(tiltCompensatedHeading(315, 40, 0)).toBeCloseTo(45); // pitched, still NE
    expect(tiltCompensatedHeading(270, 0, 0, 90)).toBeCloseTo(180); // landscape screen
  });

  it("4. event stream stops: heading clears instead of freezing", () => {
    const f = new HeadingFilter();
    f.push(90, 0); f.push(91, 100);
    expect(f.valueAt(1000)).toBeDefined();
    expect(isStale(100 + 3001, f.lastValidMs)).toBe(true);
    expect(f.valueAt(100 + 3001)).toBeUndefined();
    console.log("[sim] stream stops  OLD heading frozen forever | NEW cleared after 3 s (stale)");
  });

  it("5. absolute event never fires; deviceorientation absolute=true still gives heading", () => {
    const h = headingFromEvent({ type: "deviceorientation", alpha: 270, beta: 0, gamma: 0, absolute: true });
    expect(h).toBeCloseTo(90);
    // Relative-only alpha is not north: rejected, never shown as compass.
    expect(headingFromEvent({ type: "deviceorientation", alpha: 270, beta: 0, gamma: 0, absolute: false })).toBeNull();
    expect(headingFromEvent({ type: "deviceorientationabsolute", alpha: null, beta: 0, gamma: 0 })).toBeNull();
    // iOS: webkit heading wins; negative accuracy = invalid sample.
    expect(headingFromEvent({ webkitCompassHeading: 123, webkitCompassAccuracy: 10 })).toBe(123);
    expect(headingFromEvent({ webkitCompassHeading: 123, webkitCompassAccuracy: -1 })).toBeNull();
    console.log("[sim] absolute-only OLD listened to one type, could wait forever | NEW both types, absolute samples accepted");
  });

  it("spike held, sustained turn accepted; facing blend + hysteresis; rotation wrap", () => {
    const f = new HeadingFilter();
    for (let i = 0; i < 30; i++) f.push(90, i * 16);
    expect(Math.abs(shortestDiff(f.push(170, 500)!, 90))).toBeLessThan(5); // one spike
    f.push(90, 516);
    let v: number | undefined;
    for (let i = 0; i < 60; i++) v = f.push(170, 600 + i * 16); // sustained
    expect(Math.abs(shortestDiff(v!, 170))).toBeLessThan(5);

    const chooser = new FacingChooser(800);
    expect(chooser.choose({ moving: false, heading: 10 }, 80, 0).source).toBe("compass");
    expect(chooser.choose({ moving: true, heading: 10 }, 80, 100).source).toBe("compass"); // flicker held
    expect(chooser.choose({ moving: true, heading: 10 }, 80, 1000).source).toBe("walking"); // stable
    expect(Math.abs(shortestDiff(blendFacing(350, 10, 250), 350))).toBeGreaterThan(5); // glides across 0
    expect(cumulativeRotation(359, 1)).toBe(361);
    expect(cumulativeRotation(361, 359)).toBe(359);
  });
});
