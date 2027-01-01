"use client";
import Link from "next/link";
import { usePageTitle } from "@/lib/use-page-title";
import AppHeader from "@/components/AppHeader";
import { useEffect, useMemo, useRef, useState } from "react";
import { guide, nearestDistance, type Line, type Pt } from "@/lib/engine";
import { useGps } from "@/lib/gps";
import { useCompass } from "@/lib/compass";
import { useWakeLock } from "@/lib/wakelock";
import { FacingChooser, useBlendedFacing } from "@/lib/facing";
import { shortestDiff } from "@/lib/angle";
import Controls from "@/components/Controls";
import MapView from "@/components/MapView";
import LaneView from "@/components/LaneView";
import { LayerChips, NearbyLines } from "@/components/Layers";
import { Details, Headline } from "@/components/Readout";
import CompassArrow from "@/components/CompassArrow";
import { fmtCount, fmtDistance, fmtLength } from "@/lib/format";

// Follow mode starts closer than it ends, so the screen does not flip back and forth at the border.
const ENTER_FOLLOW_M = 10;
const LEAVE_FOLLOW_M = 15;
// Another line must be this much closer than the current one before the detected line changes.
const SWITCH_M = 3;
// Walking against the line must be seen this many GPS updates in a row before left/right flips, so GPS jitter cannot flip it.
const FLIP_VOTES = 5;
const keyOf = (l: Line) => l.id ?? l.name;

type Props = { title: string; lines: Line[]; zone: number; offline: boolean; testStart?: Pt };

// The locate screen for a whole layout: many separate lines, each in its own colour.
// It always guides you to the nearest visible line (or the one you lock), and says which line it is.
export default function Locate({ title, lines, zone, offline, testStart }: Props) {
  const [forward, setForward] = useState(true);
  const [live, setLive] = useState(true);
  const [nearCable, setNearCable] = useState(false);
  const [simPos, setSimPos] = useState<Pt>(testStart ?? lines[0].pts[0]);
  const [simAccuracy, setSimAccuracy] = useState(3);
  const [hidden, setHidden] = useState<string[]>([]);
  const [pinned, setPinned] = useState<string | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetToggle = useRef<HTMLButtonElement>(null);
  const sheetClose = useRef<HTMLButtonElement>(null);
  const closeSheet = () => { setSheetOpen(false); sheetToggle.current?.focus(); };
  useEffect(() => { if (sheetOpen) sheetClose.current?.focus(); }, [sheetOpen]);
  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeSheet(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheetOpen]);
  usePageTitle(title);

  // Where "you" are: the live GPS fix if we have one, otherwise the simulated dot.
  const gps = useGps(zone, live);
  const hasFix = live && gps.pos !== null;
  const position = hasFix ? gps.pos! : simPos;
  const accuracy = hasFix ? gps.accuracy : simAccuracy;
  useWakeLock(live);

  // The compass is only for Find mode. Follow mode never uses it.
  const compass = useCompass(live);
  // Hysteresis + blending: GPS "moving" flickers, and switching between
  // walking direction and compass must glide, not snap the arrow sideways.
  const chooser = useRef(new FacingChooser());
  const chosen = hasFix ? chooser.current.choose(gps, compass.heading, performance.now()) : { facing: undefined, source: "none" as const };
  const facing = useBlendedFacing(chosen.facing);
  const source = chosen.source;

  // Which line? The nearest visible one. It only changes when another line is clearly closer, or when you lock one.
  const visible = useMemo(() => lines.filter((l) => !hidden.includes(l.layer ?? "")), [lines, hidden]);
  const ranks = useMemo(() => visible.map((l) => ({ line: l, d: nearestDistance(l, position) })).sort((a, b) => a.d - b.d), [visible, position]);
  const best = ranks[0]?.line;
  const target = visible.find((l) => keyOf(l) === pinned) ?? visible.find((l) => keyOf(l) === targetId) ?? best;
  useEffect(() => {
    if (pinned || !best) return;
    const current = ranks.find((r) => keyOf(r.line) === targetId);
    if (!current || current.d - ranks[0].d > SWITCH_M) setTargetId(keyOf(best));
  }, [ranks, pinned, targetId, best]);

  const line = target ?? lines[0];
  const targetKey = keyOf(line);
  // A new line starts fresh: walking start to end, Find mode until you are close.
  useEffect(() => { setForward(true); setNearCable(false); }, [targetKey]);

  // Find or Follow: automatic by distance to the detected line, with a gap between the two thresholds.
  const distance = guide(line, position, { forward }).distance;
  useEffect(() => {
    if (!nearCable && distance < ENTER_FOLLOW_M) setNearCable(true);
    else if (nearCable && distance > LEAVE_FOLLOW_M) setNearCable(false);
  }, [distance, nearCable]);
  const follow = nearCable;

  // Follow: left/right comes from the line's own direction, so no facing is passed in. Find: use the way you face.
  const g = guide(line, position, { forward, accuracy, heading: follow ? undefined : facing });
  const waiting = live && !hasFix;

  // Walking the other way along the line? GPS movement tells us, and left/right flips by itself.
  // It only flips after FLIP_VOTES updates in a row agree, and the "Walking ..." note on screen shows the change.
  const flipVotes = useRef(0);
  useEffect(() => {
    if (!live || !follow || !gps.moving || gps.heading === undefined) { flipVotes.current = 0; return; }
    flipVotes.current = Math.abs(shortestDiff(gps.heading, g.lineBearing)) > 120 ? flipVotes.current + 1 : 0;
    if (flipVotes.current >= FLIP_VOTES) { flipVotes.current = 0; setForward((f) => !f); }
  }, [gps]); // eslint-disable-line react-hooks/exhaustive-deps

  // Colour by closeness in BOTH modes: blue far (>50 m), amber near, green only on the line.
  const state = waiting ? "wait" : g.side === "on" ? "on" : follow || g.distance <= 50 ? "near" : "far";
  const blocked = live && gps.blocked;
  const others = ranks.filter((r) => keyOf(r.line) !== targetKey).slice(0, 3)
    .map((r) => ({ id: keyOf(r.line), name: r.line.name, layer: r.line.layer ?? "", color: r.line.color ?? "#888", d: r.d }));
  // Several separate parts of one kind (for example 600 mm irrigation in different roads): focus on that kind, and when
  // this part ends, point to the next part of the same kind instead of letting a different utility take over.
  const allKinds = useMemo(() => [...new Set(lines.map((l) => l.layer ?? ""))], [lines]);
  const sameKindNext = ranks.find((r) => keyOf(r.line) !== targetKey && (r.line.layer ?? "") === (line.layer ?? ""));
  const endingSoon = g.beyond ? g.beyond === (forward ? "end" : "start") : g.remaining < 10;
  const next = target && sameKindNext && endingSoon ? { id: keyOf(sameKindNext.line), name: sameKindNext.line.name, g: guide(sameKindNext.line, position, { forward: true }) } : null;
  const toggleLayer = (layer: string) => setHidden((h) => (h.includes(layer) ? h.filter((x) => x !== layer) : [...h, layer]));
  // Locking pins that exact line (by id) and makes it the target in the same
  // step, so auto-retargeting can never swap it for a same-kind neighbour.
  const lock = (id: string) => { setPinned(id); setTargetId(id); };

  const utilitiesLabel = `Utilities · ${fmtCount(allKinds.length - hidden.length)} of ${fmtCount(allKinds.length)}`;
  return (
    <>
      <AppHeader title={title} back right={
        <span className={`pill ${live && (waiting || accuracy > 5) ? "warn" : ""}`}>
          {!live ? "Test mode" : blocked ? "Location blocked" : waiting ? "Waiting for GPS" : `GPS ±${accuracy.toFixed(0)} m`}
        </span>
      } />
      <main className="locate mapfirst">
        <div className="alerts">
          {live && gps.error && <p role="alert" className="alert">{gps.error}</p>}
          {offline && <p className="banner warn">Offline copy saved on this device.</p>}
        </div>

        {/* Map first: the map is the screen; guidance sits in a card over its
            bottom edge, utilities/settings live in a sheet opened on demand,
            so nothing pushes the distance or the map below the fold. */}
        <div className="locate-stage">
          <section className="card plan">
            <div className="planbar">
              <span className="eyebrow">Map</span>
              <span className="count">{fmtCount(visible.length)} {visible.length === 1 ? "line" : "lines"} shown</span>
            </div>
            <MapView lines={visible} targetId={waiting ? "" : targetKey} zone={zone} position={waiting ? null : position} nearest={g.nearest} accuracy={accuracy}
              interactive={!live} onPick={setSimPos} onSelect={lock} fitKey={title} />
            <p className="note mapnote">{"Tap a line on the map to lock onto it." + (live ? "" : " Test mode: tap empty map to move your position.")}</p>
          </section>

          {target ? (
            <section className={`card hero s-${state}`} aria-live="polite">
              {!waiting && <div className="targetrow">
                <span className="swatch" style={{ background: line.color }} />
                <b>{line.name}</b>
                {line.layer && line.layer !== line.name && <span className="rolechip">{line.layer}</span>}
                <span className="rolechip">{pinned ? "Locked" : "Auto"}</span>
              </div>}
              {waiting ? (
                <Headline g={g} waiting={waiting} accuracy={accuracy} follow={follow} blocked={blocked} />
              ) : (<>
                <p className="modetag">{follow ? "FOLLOW" : "FIND"}</p>
                <div className="guidance-main">
                  {follow
                    ? <LaneView side={g.side} distance={g.distance} accuracy={accuracy} color={line.color} />
                    : <CompassArrow bearing={g.bearing} facing={facing} source={source} status={compass.status} unreliable={compass.unreliable} onEnable={compass.request} />}
                  <div className="guidance-text">
                    <Headline g={g} waiting={waiting} accuracy={accuracy} follow={follow} />
                  </div>
                </div>
              </>)}
              {next && !waiting && (
                <div className="banner bend nextpart">
                  <span>{g.beyond ? "This part ends here." : `This part ends in ${fmtLength(g.remaining)}.`} Next: <b>{next.name}</b>, {fmtDistance(next.g.distance)} {next.g.cardinal}.</span>
                  <button className="btn" onClick={() => lock(next.id)}>Go to it</button>
                </div>
              )}
              {follow && !waiting && <p className="herofoot">Walking {forward ? "start to end" : "end to start"}. Flips by itself if you turn around.</p>}
              <div className="heroactions">
                <button ref={sheetToggle} className="btn utiltoggle" aria-haspopup="dialog" aria-expanded={sheetOpen} aria-controls="utilities-dialog" onClick={() => sheetOpen ? closeSheet() : setSheetOpen(true)}><span>{utilitiesLabel}</span><span aria-hidden="true">{sheetOpen ? "⌄" : "⌃"}</span></button>
                {pinned
                  ? <button className="btn" onClick={() => setPinned(null)}>Locked. Tap for auto</button>
                  : allKinds.length > 1 && (hidden.length === 0
                    ? <button className="btn primary" onClick={() => setHidden(allKinds.filter((k) => k !== (line.layer ?? "")))}>Only {(line.layer || "this kind").trim()}</button>
                    : <button className="btn primary" onClick={() => setHidden([])}>Show all kinds</button>)}
              </div>
            </section>
          ) : (
            <section className="card hero hero-empty s-wait">
              <p className="label">All kinds of lines are hidden</p>
              <p className="sub">Turn one back on to start guidance.</p>
              <div className="heroactions">
                <button ref={sheetToggle} className="btn primary utiltoggle" aria-haspopup="dialog" aria-expanded={sheetOpen} aria-controls="utilities-dialog" onClick={() => sheetOpen ? closeSheet() : setSheetOpen(true)}><span>{utilitiesLabel}</span><span aria-hidden="true">{sheetOpen ? "⌄" : "⌃"}</span></button>
                <button className="btn" onClick={() => setHidden([])}>Show all kinds</button>
              </div>
            </section>
          )}

          {/* Utilities dialog: bottom sheet on phone, overlay panel on
              desktop. Closed by default at both sizes; backdrop tap,
              Escape or Close dismiss it. Chips wrap, all visible. */}
          {sheetOpen && <>
            <button className="sheet-backdrop" aria-label="Close utilities" onClick={closeSheet} />
            <section id="utilities-dialog" className="sheet open" role="dialog" aria-modal="true" aria-label="Utilities and settings">
              <div className="sheet-head">
                <span className="eyebrow">Utilities</span>
                <span className="count">{fmtCount(allKinds.length - hidden.length)} of {fmtCount(allKinds.length)} shown</span>
                <button ref={sheetClose} className="btn sm sheet-close" onClick={closeSheet}>Close</button>
              </div>
              {allKinds.length > 0 && (
                <LayerChips lines={lines} hidden={hidden} onToggle={toggleLayer} onShowAll={() => setHidden([])} />
              )}
              <Controls forward={forward} onForward={setForward} live={live} onLive={setLive} simAccuracy={simAccuracy} onSimAccuracy={setSimAccuracy} />
            </section>
          </>}
        </div>

        {target && !waiting && <Details distance={g.distance} g={g} zone={zone} start={line.pts[0]} here={position} accuracy={accuracy} weakFix={hasFix && accuracy > 5} />}
        {!waiting && <NearbyLines others={others} onLock={lock} />}
      </main>
    </>
  );
}
