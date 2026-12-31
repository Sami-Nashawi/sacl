import { describe, expect, it } from "vitest";
import { decideTap, metresPerPixel, nearestLinesToPoint } from "@/lib/map-select";
import type { Line } from "@/lib/engine";

const line = (id: string, n: number, layer = id): Line => ({
  id, name: id, layer, color: "#123456",
  pts: [{ e: 0, n }, { e: 100, n }],
});

describe("map line selection", () => {
  it("nearest line wins, not draw order (dense parallel lines)", () => {
    // Drawn last = Gas at n=8; tap at n=1 is nearest Etisalat at n=0.
    const lines = [line("Etisalat", 0), line("Water", 6), line("Gas", 12)];
    const d = decideTap(lines, { e: 50, n: 1 }, 10, false);
    expect(d.kind).toBe("select");
    if (d.kind === "select") expect(d.candidate.id).toBe("Etisalat");
    // Reversed draw order, same tap: same answer.
    const d2 = decideTap([...lines].reverse(), { e: 50, n: 1 }, 10, false);
    if (d2.kind === "select") expect(d2.candidate.id).toBe("Etisalat");
  });

  it("ambiguous tap gives a chooser list, nearest first", () => {
    const lines = [line("Gas", 8), line("Etisalat", 0), line("Water", 4)];
    const d = decideTap(lines, { e: 50, n: 3 }, 10, false); // Water 1m, Etisalat 3m, Gas 5m
    expect(d.kind).toBe("choose");
    if (d.kind === "choose") {
      expect(d.candidates.map((c) => c.id)).toEqual(["Water", "Etisalat"]);
      expect(d.candidates[0].d).toBeCloseTo(1);
    }
  });

  it("outside tolerance: nothing live, move-the-dot in test mode", () => {
    const lines = [line("Etisalat", 0)];
    expect(decideTap(lines, { e: 50, n: 80 }, 10, false).kind).toBe("none");
    expect(decideTap(lines, { e: 50, n: 80 }, 10, true).kind).toBe("move");
  });

  it("test mode tap near a line selects instead of moving", () => {
    const d = decideTap([line("Etisalat", 0)], { e: 50, n: 2 }, 10, true);
    expect(d.kind).toBe("select");
  });

  it("bounds prefilter: far lines excluded, candidates sorted by distance", () => {
    const lines = [line("Far", 5000), line("B", 6), line("A", 2)];
    const near = nearestLinesToPoint(lines, { e: 50, n: 0 }, 10);
    expect(near.map((c) => c.id)).toEqual(["A", "B"]);
  });

  it("tolerance scale: 24px is metres at site zooms, shrinks when zoomed in", () => {
    const z17 = 24 * metresPerPixel(25.3, 17);
    const z19 = 24 * metresPerPixel(25.3, 19);
    expect(z17).toBeGreaterThan(15); expect(z17).toBeLessThan(35);
    expect(z19).toBeCloseTo(z17 / 4, 5);
  });
});
