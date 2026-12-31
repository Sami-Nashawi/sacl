"use client";
import { useEffect, useRef, useState } from "react";
import type { Map as LMap, LayerGroup } from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Line, Pt } from "@/lib/engine";
import { fromLatLon, toLatLon } from "@/lib/geo";
import { MAP_LAYERS, minZoomForExtent } from "@/lib/map";
import { isProposedKind } from "@/lib/utility";
import { decideTap, metresPerPixel, TAP_TOLERANCE_PX, type TapCandidate } from "@/lib/map-select";
import { fmtDistance } from "@/lib/format";

type Props = {
  lines: Line[]; targetId: string; zone: number; position: Pt | null; nearest: Pt; accuracy: number; // position null = no GPS fix yet: draw no "you" dot
  interactive: boolean; // test mode: tapping the map moves your dot
  onPick: (p: Pt) => void;
  onSelect: (id: string) => void; // tapping a line locks onto it
  fitKey: string; // zoom to the whole layout only when this changes
};
type Leaf = typeof import("leaflet");
const keyOf = (l: Line) => l.id ?? l.name;

// The point halfway along a line, where its name label sits.
function midPoint(pts: Pt[]): Pt {
  let half = 0;
  for (let i = 1; i < pts.length; i++) half += Math.hypot(pts[i].e - pts[i - 1].e, pts[i].n - pts[i - 1].n);
  half /= 2;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].e - pts[i - 1].e, pts[i].n - pts[i - 1].n);
    if (half <= seg) { const t = seg ? half / seg : 0; return { e: pts[i - 1].e + t * (pts[i].e - pts[i - 1].e), n: pts[i - 1].n + t * (pts[i].n - pts[i - 1].n) }; }
    half -= seg;
  }
  return pts[0];
}

// Every line of the layout on a real map, each in its own colour with its name. Leaflet needs the browser, so it loads inside an effect.
export default function MapView({ lines, targetId, zone, position, nearest, accuracy, interactive, onPick, onSelect, fitKey }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const st = useRef<{ L: Leaf; map: LMap; layer: LayerGroup; overlay: LayerGroup } | null>(null);
  const latest = useRef({ zone, interactive, onPick, onSelect, lines });
  latest.current = { zone, interactive, onPick, onSelect, lines };
  const [choices, setChoices] = useState<TapCandidate[] | null>(null); // several lines near the tap: user picks
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lockOn = (c: TapCandidate) => {
    setChoices(null);
    latest.current.onSelect(c.id);
    setToast(`Locked onto ${c.name}`);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2600);
  };
  const lockRef = useRef(lockOn); lockRef.current = lockOn;
  const [ready, setReady] = useState(false);
  const [tilesLoading, setTilesLoading] = useState(true);
  const fitted = useRef("");

  useEffect(() => {
    let dead = false;
    let ro: ResizeObserver | null = null;
    (async () => {
      const mod = await import("leaflet");
      const L = ((mod as unknown as { default?: Leaf }).default ?? mod) as Leaf;
      if (dead || !el.current) return;
      // Zoom +/- buttons on, and a floor on zooming out: nobody should end up
      // stranded over a blank Gulf with the layout invisible.
      // doubleClickZoom is off: we handle double-tap ourselves below, because
      // Leaflet's own handler races the test-mode tap timer (first double-click
      // moved the dot instead of zooming). The zoom floor starts at 11 and is
      // tightened per layout in fit() so nobody strands over a whole city.
      const map = L.map(el.current, { zoomControl: true, minZoom: 11, maxZoom: 21, doubleClickZoom: false, fadeAnimation: false });
      const bases = MAP_LAYERS.map((b) => ({ name: b.name, layer: L.tileLayer(b.url, { attribution: b.attribution, maxNativeZoom: b.maxNativeZoom, minZoom: 11, maxZoom: 21, keepBuffer: 8, updateWhenIdle: false, updateWhenZooming: false }) }));
      for (const b of bases) {
        b.layer.on("loading", () => setTilesLoading(true));
        b.layer.on("load", () => setTilesLoading(false));
      }
      bases[0].layer.addTo(map);
      L.control.layers(Object.fromEntries(bases.map((b) => [b.name, b.layer])), undefined, { position: "topright" }).addTo(map);
      const layer = L.layerGroup().addTo(map);
      const overlay = L.layerGroup().addTo(map); // target/position only: locking redraws this, never all lines
      // One tap handler for everything. A second tap within 500 ms near the
      // first is a double-tap and zooms instead — reliably, including the
      // very first one. A single tap waits a beat, then: nearest line within
      // thumb tolerance locks (chooser if several are almost equally near);
      // in test mode an empty tap moves your dot. Selection works live and
      // in test mode. (The old invisible 26 px hit-lines let draw order,
      // not distance to the thumb, decide in dense areas.)
      let tapTimer: ReturnType<typeof setTimeout> | null = null;
      let lastTap: { t: number; x: number; y: number } | null = null;
      map.on("click", (e) => {
        const c = latest.current;
        const now = Date.now();
        if (lastTap && now - lastTap.t < 500 && Math.hypot(e.containerPoint.x - lastTap.x, e.containerPoint.y - lastTap.y) < 48) {
          if (tapTimer) { clearTimeout(tapTimer); tapTimer = null; }
          lastTap = null;
          map.setZoomAround(e.latlng, Math.min(map.getZoom() + 1, 21));
          return;
        }
        lastTap = { t: now, x: e.containerPoint.x, y: e.containerPoint.y };
        if (tapTimer) clearTimeout(tapTimer);
        const at = fromLatLon(c.zone, e.latlng.lat, e.latlng.lng);
        const toleranceM = TAP_TOLERANCE_PX * metresPerPixel(e.latlng.lat, map.getZoom());
        tapTimer = setTimeout(() => {
          tapTimer = null; lastTap = null;
          const cur = latest.current;
          const decision = decideTap(cur.lines, at, toleranceM, cur.interactive);
          if (decision.kind === "select") lockRef.current(decision.candidate);
          else if (decision.kind === "choose") setChoices(decision.candidates);
          else if (decision.kind === "move") cur.onPick(at);
        }, 350);
      });
      map.on("dblclick", () => { if (tapTimer) { clearTimeout(tapTimer); tapTimer = null; } });
      // Container resizes (Settings opening/closing, rotation) must not move
      // the view: tell Leaflet the new size, keeping centre and zoom.
      ro = typeof ResizeObserver !== "undefined" && el.current
        ? new ResizeObserver(() => map.invalidateSize({ pan: false })) : null;
      if (ro && el.current) ro.observe(el.current);
      // Names are hidden when zoomed far out, so a big layout does not turn into a wall of labels.
      map.on("zoomend", () => el.current?.classList.toggle("labels-off", map.getZoom() < 17));
      st.current = { L, map, layer, overlay };
      setReady(true);
    })();
    return () => { dead = true; ro?.disconnect(); st.current?.map.remove(); st.current = null; setReady(false); fitted.current = ""; };
  }, []);

  const ll = (p: Pt) => { const c = toLatLon(zone, p.e, p.n); return [c.lat, c.lon] as [number, number]; };
  const fit = () => {
    const s = st.current; if (!s) return;
    // Frame the LINES. Include your position only when it is near them (within the line
    // bounds grown by 20% / at least 200 m): a far-away dot must not blow the view out
    // to a continent with the layout as an invisible speck.
    const linePts = lines.flatMap((l) => l.pts);
    if (!linePts.length) return;
    const es = linePts.map((p) => p.e), ns = linePts.map((p) => p.n);
    const minE = Math.min(...es), maxE = Math.max(...es), minN = Math.min(...ns), maxN = Math.max(...ns);
    const growE = Math.max((maxE - minE) * 0.2, 200), growN = Math.max((maxN - minN) * 0.2, 200);
    const near = position && position.e >= minE - growE && position.e <= maxE + growE
      && position.n >= minN - growN && position.n <= maxN + growN;
    const pts = [...linePts, ...(near && position ? [position] : [])].map(ll);
    const size = s.map.getSize();
    s.map.setMinZoom(minZoomForExtent(maxE - minE, maxN - minN, size.x, size.y));
    s.map.fitBounds(pts, { padding: [30, 30], maxZoom: 19 });
  };

  // Base lines: redrawn only when the visible lines or mode change. Locking
  // a line or moving your dot must never redraw thousands of lines or move
  // the view — that is the overlay effect below.
  useEffect(() => {
    const s = st.current; if (!ready || !s) return;
    const { L, layer, map } = s;
    layer.clearLayers();
    lines.forEach((ln, lineIndex) => {
      const color = ln.color ?? "#ff6a1f";
      // Proposed work is dashed, so it never reads as a line already in the ground.
      const dashArray = isProposedKind(ln.layer ?? "") ? "8 7" : undefined;
      L.polyline(ln.pts.map(ll), { color, weight: 4, opacity: 0.85, dashArray, interactive: false }).addTo(layer);
      if (lines.length > 4) return; // many lines: labels would overlap into a wall; target label is in the overlay
      const tag = document.createElement("span");
      tag.textContent = ln.name; tag.style.background = color; // textContent, so a name can never inject HTML
      // Few lines (the Demo): labels alternate above/below their line instead of
      // all sitting on the midpoint, where close lines' labels overlap.
      const above = lineIndex % 2 === 0;
      L.circleMarker(ll(midPoint(ln.pts)), { radius: 1, opacity: 0, fillOpacity: 0, interactive: false })
        .bindTooltip(tag, { permanent: true, direction: above ? "top" : "bottom", offset: [0, above ? -8 : 8], className: "linelabel", interactive: false }).addTo(layer);
    });
    const key = `${fitKey}|${zone}`;
    if (fitted.current !== key && lines.length) { fitted.current = key; fit(); } // only re-frame for a new layout, so panning is not undone
    el.current?.classList.toggle("labels-off", map.getZoom() < 17);
  }, [ready, lines, zone, interactive]); // eslint-disable-line react-hooks/exhaustive-deps

  // Overlay: the locked/nearest line, its start, the dashed guide to it and
  // your dot. Redrawing this is cheap and never touches the map view.
  useEffect(() => {
    const s = st.current; if (!ready || !s) return;
    const { L, overlay } = s;
    overlay.clearLayers();
    const target = lines.find((l) => keyOf(l) === targetId);
    if (target) {
      const color = target.color ?? "#ff6a1f";
      const dashArray = isProposedKind(target.layer ?? "") ? "8 7" : undefined;
      L.polyline(target.pts.map(ll), { color, weight: 7, opacity: 1, dashArray, interactive: false }).addTo(overlay);
      if (lines.length > 4) {
        const tag = document.createElement("span");
        tag.textContent = target.name; tag.style.background = color;
        L.circleMarker(ll(midPoint(target.pts)), { radius: 1, opacity: 0, fillOpacity: 0, interactive: false })
          .bindTooltip(tag, { permanent: true, direction: "top", offset: [0, -8], className: "linelabel target", interactive: false }).addTo(overlay);
      }
      L.circleMarker(ll(target.pts[0]), { radius: 6, color: "#fff", weight: 2, fillColor: "#14211f", fillOpacity: 1, interactive: false }).addTo(overlay);
      if (position) L.polyline([ll(position), ll(nearest)], { color: "#5aa9ff", weight: 2, dashArray: "6 5", interactive: false }).addTo(overlay);
    }
    if (position) {
      L.circle(ll(position), { radius: Math.max(accuracy, 0.5), color: "#5aa9ff", weight: 1, fillOpacity: 0.15, interactive: false }).addTo(overlay);
      L.circleMarker(ll(position), { radius: 8, color: "#fff", weight: 3, fillColor: "#0b63c5", fillOpacity: 1, interactive: false }).addTo(overlay);
    }
  }, [ready, lines, targetId, zone, position, nearest, accuracy]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="mapwrap">
      <div ref={el} className="map" />
      {tilesLoading && <span className="maploading" role="status">Loading map…</span>}
      <button className="btn recenter" onClick={fit} aria-label="Show the whole layout">Fit</button>
      {toast && <span className="maptoast" role="status" aria-live="polite">{toast}</span>}
      {choices && (
        <div className="linechooser" role="dialog" aria-label="Choose a line">
          <div className="linechooser-head">
            <b>Which line?</b>
            <span className="count">{choices.length} lines near your tap</span>
            <button className="btn sm" onClick={() => setChoices(null)}>Cancel</button>
          </div>
          {choices.map((c) => (
            <button key={c.id} className="linechoice" onClick={() => lockOn(c)}>
              <span className="swatch" style={{ background: c.color }} />
              <span className="linechoice-name">{c.name}{c.layer && c.layer !== c.name ? <small>{c.layer}</small> : null}</span>
              <span className="count">{fmtDistance(c.d)} from tap</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
