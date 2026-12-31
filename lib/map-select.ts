import { nearestDistance, type Line, type Pt } from "./engine";

// Picking a line by tapping the map. The old way drew an invisible 26 px
// polyline over every line; where they overlapped, whichever was drawn last
// won the tap — not the line nearest the thumb. Now one tap handler measures
// the real distance from the tap to every visible line and the nearest wins.
// When several lines are almost equally near, the user chooses from a list;
// nothing is forced.

export type TapCandidate = { id: string; name: string; layer: string; color: string; d: number };
export type TapDecision =
  | { kind: "select"; candidate: TapCandidate }
  | { kind: "choose"; candidates: TapCandidate[] }
  | { kind: "move" } // test mode, tapped empty map: move the dot
  | { kind: "none" };

export const TAP_TOLERANCE_PX = 24; // thumb-sized: a tap this close (screen px) counts as on the line

// Metres per screen pixel for web-mercator tiles at a latitude/zoom.
export function metresPerPixel(lat: number, zoom: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
}

// Lines within tolerance of the tap, nearest first. Bounds prefilter keeps
// this fast on a 5,474-line layout: most lines are rejected by their
// bounding box without measuring every segment.
export function nearestLinesToPoint(lines: Line[], tap: Pt, toleranceM: number): TapCandidate[] {
  const out: TapCandidate[] = [];
  for (const ln of lines) {
    let minE = Infinity, maxE = -Infinity, minN = Infinity, maxN = -Infinity;
    for (const p of ln.pts) {
      if (p.e < minE) minE = p.e; if (p.e > maxE) maxE = p.e;
      if (p.n < minN) minN = p.n; if (p.n > maxN) maxN = p.n;
    }
    if (tap.e < minE - toleranceM || tap.e > maxE + toleranceM
      || tap.n < minN - toleranceM || tap.n > maxN + toleranceM) continue;
    const d = nearestDistance(ln, tap);
    if (d <= toleranceM) {
      out.push({ id: ln.id ?? ln.name, name: ln.name, layer: ln.layer ?? "", color: ln.color ?? "#ff6a1f", d });
    }
  }
  return out.sort((a, b) => a.d - b.d);
}

// What a tap means. Ambiguous = another line is within tolerance and almost
// as near as the nearest (within 1.5x its distance, or within 2 m of it):
// then the user picks. In test mode an empty tap moves the dot, as before.
export function decideTap(lines: Line[], tap: Pt, toleranceM: number, testMode: boolean): TapDecision {
  const near = nearestLinesToPoint(lines, tap, toleranceM);
  if (!near.length) return testMode ? { kind: "move" } : { kind: "none" };
  const best = near[0];
  const rivals = near.filter((c) => c.d <= Math.max(best.d * 1.5, best.d + 2));
  if (rivals.length > 1) return { kind: "choose", candidates: rivals.slice(0, 8) };
  return { kind: "select", candidate: best };
}
