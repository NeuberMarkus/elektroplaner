import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LIB_ORIGINAL, STROKE, baseSymbol, fillOf, getLibOwn, getSymbol, originalPrims, type SymbolPrim } from '../symbols';
import { canFill, drawPrims } from '../symbolFill';
import ColorFields from './ColorFields';
import { circlePath, piecesToPrims, primsToPieces, rotatePrims, samePrims, translatePrim } from '../symbolEdit';
import { symbolBox } from '../editor/frames';
import { saveSymbolDrawing } from '../libraryApi';
import SymbolPreview from './SymbolPreview';

type Mode = 'select' | 'line' | 'circle' | 'text';
const VB_MIN = 24; // sichtbarer Bereich mindestens -24 … +24 Symboleinheiten, bei großen Symbolen mehr
const snap = (v: number) => Math.round(v * 2) / 2;

/**
 * Zeichnung eines Symbols bearbeiten: Striche antippen und entfernen, Linien/Kreise/Text hinzufügen.
 * Gilt überall, wo das Symbol verwendet wird (auch in bestehenden Plänen, PDF, Legende).
 */
export default function SymbolEditor({ symbolId, color: groupColor = '#1e63c8', fill: groupFill, onClose, onSaved }: {
  symbolId: string; /** Farben der Gruppe */ color?: string; fill?: string; onClose: () => void; onSaved?: () => void;
}) {
  const sym = getSymbol(symbolId);
  const orig = useMemo(() => originalPrims(symbolId), [symbolId]);
  // eigene Farben ('' = wie Gruppe) und was im Standard eingestellt ist
  const stdColors = useMemo(() => { const s = LIB_ORIGINAL.find((x) => x.id === symbolId); const b = s && baseSymbol(s); return { line: b?.line || '', fill: b?.fill || '' }; }, [symbolId]);
  const [line, setLine] = useState(sym.line || '');
  const [fill, setFill] = useState(sym.fill || '');
  const color = line || groupColor;
  const [pieces, setPieces] = useState<SymbolPrim[]>(() => primsToPieces(sym.prims));
  /** sichtbarer Bereich: so groß, dass die ganze Zeichnung mit etwas Rand hineinpasst (bleibt beim Bearbeiten gleich) */
  const VB = useMemo(() => {
    const m = [sym.prims, orig].map((prims) => { const b = symbolBox({ id: '', name: '', category: '', prims }); return Math.max(-b.x1, -b.y1, b.x2, b.y2); });
    return Math.max(VB_MIN, Math.ceil((Math.max(...m) + 4) / 2) * 2);
  }, [symbolId]);
  const personal = getLibOwn() !== null;
  const [hist, setHist] = useState<SymbolPrim[][]>([]);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [mode, setMode] = useState<Mode>('select');
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const svgRef = useRef<SVGSVGElement>(null);

  // Ziehen der Auswahl bzw. Auswahlrahmen
  const [drag, setDrag] = useState<{ sx: number; sy: number; base: SymbolPrim[]; ids: Set<number>; moved: boolean } | null>(null);
  const [band, setBand] = useState<{ x1: number; y1: number; x2: number; y2: number; add: boolean } | null>(null);

  const change = (next: SymbolPrim[]) => { setHist((h) => [...h.slice(-50), pieces]); setPieces(next); setSel(new Set()); };
  const undo = () => { if (!hist.length) return; setPieces(hist[hist.length - 1]); setHist(hist.slice(0, -1)); setSel(new Set()); };
  const removeSel = () => { if (sel.size) change(pieces.filter((_, i) => !sel.has(i))); };
  const setModeX = (m: Mode) => { setMode(m); setDraft(null); setSel(new Set()); };
  /** Auswahl verschieben (Auswahl bleibt erhalten) */
  const moveSel = (dx: number, dy: number, ids: Set<number> = sel) => {
    if (!ids.size || (!dx && !dy)) return;
    setHist((h) => [...h.slice(-50), pieces]);
    setPieces(pieces.map((p, i) => (ids.has(i) ? translatePrim(p, dx, dy) : p)));
  };
  const selectAll = () => { setModeX('select'); setSel(new Set(pieces.map((_, i) => i))); };
  /** ganze Zeichnung mittig auf den Einfügepunkt (0/0) setzen */
  const centerAll = () => {
    if (!pieces.length) return;
    const b = symbolBox({ id: '', name: '', category: '', prims: pieces });
    const dx = -snap((b.x1 + b.x2) / 2), dy = -snap((b.y1 + b.y2) / 2);
    if (!dx && !dy) return;
    setHist((h) => [...h.slice(-50), pieces]);
    setPieces(pieces.map((p) => translatePrim(p, dx, dy)));
  };

  /** um 90° drehen: Auswahl um ihre eigene Mitte, sonst die ganze Zeichnung um den Einfügepunkt */
  const rotate = (deg: 90 | -90) => {
    if (!pieces.length) return;
    setHist((h) => [...h.slice(-50), pieces]);
    if (sel.size) {
      const b = symbolBox({ id: '', name: '', category: '', prims: pieces.filter((_, i) => sel.has(i)) });
      const cx = snap((b.x1 + b.x2) / 2), cy = snap((b.y1 + b.y2) / 2);
      setPieces(pieces.map((p, i) => (sel.has(i) ? translatePrim(rotatePrims([translatePrim(p, -cx, -cy)], deg)[0], cx, cy) : p)));
    } else setPieces(rotatePrims(pieces, deg));
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const st = e.shiftKey ? 2.5 : 0.5;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSel(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAll(); }
      else if (e.key === 'ArrowLeft' && sel.size) { e.preventDefault(); moveSel(-st, 0); }
      else if (e.key === 'ArrowRight' && sel.size) { e.preventDefault(); moveSel(st, 0); }
      else if (e.key === 'ArrowUp' && sel.size) { e.preventDefault(); moveSel(0, -st); }
      else if (e.key === 'ArrowDown' && sel.size) { e.preventDefault(); moveSel(0, st); }
      else if (e.key === 'Escape') { if (draft) setDraft(null); else if (mode !== 'select') setModeX('select'); else setSel(new Set()); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const toSym = (e: React.PointerEvent | React.MouseEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: snap(p.x), y: snap(p.y) };
  };
  const onBgDown = (e: React.PointerEvent) => {
    const p = toSym(e);
    if (mode === 'select') {
      // Auswahlrahmen aufziehen (Umschalt = zur Auswahl hinzufügen)
      if (!e.shiftKey) setSel(new Set());
      setBand({ x1: p.x, y1: p.y, x2: p.x, y2: p.y, add: e.shiftKey });
      svgRef.current?.setPointerCapture?.(e.pointerId);
      return;
    }
    if (mode === 'text') {
      const t = prompt('Text (kurz, z. B. „IP44“ oder „D“):');
      if (t?.trim()) change([...pieces, { text: t.trim().slice(0, 20), x: p.x, y: p.y, size: 8 }]);
      return;
    }
    if (!draft) { setDraft(p); return; }
    if (mode === 'line') {
      if (p.x !== draft.x || p.y !== draft.y) change([...pieces, { d: `M ${draft.x} ${draft.y} L ${p.x} ${p.y}` }]);
      setDraft(p); // Linienzug geht weiter – Esc oder „Fertig“ beendet
    } else if (mode === 'circle') {
      const r = Math.hypot(p.x - draft.x, p.y - draft.y);
      if (r > 0.2) change([...pieces, { d: circlePath(draft.x, draft.y, Math.round(r * 2) / 2) }]);
      setDraft(null);
    }
  };
  const onPieceDown = (i: number, e: React.PointerEvent) => {
    if (mode !== 'select') return;
    e.stopPropagation();
    const multi = e.shiftKey || e.ctrlKey;
    let n: Set<number>;
    if (multi) { n = new Set(sel); if (n.has(i)) n.delete(i); else n.add(i); }
    else n = sel.has(i) ? new Set(sel) : new Set([i]); // angetippt in eine bestehende Auswahl → alle zusammen ziehen
    setSel(n);
    if (n.has(i)) {
      const p = toSym(e);
      setDrag({ sx: p.x, sy: p.y, base: pieces, ids: n, moved: false });
      svgRef.current?.setPointerCapture?.(e.pointerId);
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const p = toSym(e);
    setHover(p);
    if (drag) {
      const dx = p.x - drag.sx, dy = p.y - drag.sy;
      if (dx || dy || drag.moved) {
        setPieces(drag.base.map((q, i) => (drag.ids.has(i) ? translatePrim(q, dx, dy) : q)));
        if (!drag.moved && (dx || dy)) setDrag({ ...drag, moved: true });
      }
    } else if (band) setBand({ ...band, x2: p.x, y2: p.y });
  };
  const onUp = () => {
    if (drag) {
      if (drag.moved) setHist((h) => [...h.slice(-50), drag.base]);
      setDrag(null);
    }
    if (band) {
      const x1 = Math.min(band.x1, band.x2), x2 = Math.max(band.x1, band.x2), y1 = Math.min(band.y1, band.y2), y2 = Math.max(band.y1, band.y2);
      if (x2 - x1 > 0.4 || y2 - y1 > 0.4) {
        const n = new Set(band.add ? sel : []);
        pieces.forEach((p, i) => {
          const b = symbolBox({ id: '', name: '', category: '', prims: [p] });
          if (b.x1 <= x2 && b.x2 >= x1 && b.y1 <= y2 && b.y2 >= y1) n.add(i);
        });
        setSel(n);
      }
      setBand(null);
    }
  };

  const result = piecesToPrims(pieces);
  const isOrig = samePrims(result, orig);
  const stdLook = isOrig && line === stdColors.line && fill === stdColors.fill;
  const save = async () => {
    setBusy(true); setErr('');
    try { await saveSymbolDrawing(symbolId, isOrig ? null : result, { line: line === stdColors.line ? null : line, fill: fill === stdColors.fill ? null : fill }); onSaved?.(); onClose(); }
    catch (e: any) { setErr(e.message); setBusy(false); }
  };

  const grid: React.ReactNode[] = [];
  for (let v = -VB; v <= VB; v += 2) {
    const strong = v === 0, mid = v % 10 === 0;
    const c = strong ? '#b9c3d0' : mid ? '#dbe1e8' : '#eef1f5';
    grid.push(<line key={'gx' + v} x1={v} y1={-VB} x2={v} y2={VB} stroke={c} strokeWidth={0.12} />, <line key={'gy' + v} x1={-VB} y1={v} x2={VB} y2={v} stroke={c} strokeWidth={0.12} />);
  }
  const preview = { ...sym, prims: result, line: line || undefined, fill: fill || undefined };
  // Innenfläche beim Ziehen nicht ständig neu berechnen
  const steady = drag ? drag.base : pieces;
  const { area, noFill, solid } = useMemo(() => {
    const dp = drawPrims({ id: '', name: '', category: '', prims: steady, fill: '#ffffff' });
    return { area: dp.find((p) => 'd' in p && p.area) as { d: string } | undefined, noFill: !canFill(steady), solid: !dp.some((p) => 'd' in p && p.fill === 'line') };
  }, [steady]);
  /** Farbe einer gefüllten Form in der Zeichenfläche */
  const fillShown = (f?: string) => (fill && f ? (f === 'color' && !solid ? color : fill) : fillOf(f, groupFill || color));

  return (
    // kein Schließen durch Klick daneben – beim Ziehen könnte man sonst versehentlich alles verlieren
    <div className="modal-back">
      <div className="modal wide sym-editor">
        <h3>Zeichnung und Farben: {sym.name}</h3>
        <div className="sym-editor-body">
          <div>
            <div className="btn-row">
              <button className={`small ${mode === 'select' ? 'on' : ''}`} onClick={() => setModeX('select')} title="Strich antippen = auswählen (Umschalt = mehrere)">↖ Auswählen</button>
              <button className={`small ${mode === 'line' ? 'on' : ''}`} onClick={() => setModeX('line')}>╱ Linie</button>
              <button className={`small ${mode === 'circle' ? 'on' : ''}`} onClick={() => setModeX('circle')}>◯ Kreis</button>
              <button className={`small ${mode === 'text' ? 'on' : ''}`} onClick={() => setModeX('text')}>T Text</button>
            </div>
            <svg ref={svgRef} className="sym-editor-canvas" viewBox={`${-VB} ${-VB} ${2 * VB} ${2 * VB}`}
              onPointerDown={onBgDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => { if (!drag && !band) setHover(null); }}>
              <rect x={-VB} y={-VB} width={2 * VB} height={2 * VB} fill="#fff" />
              {grid}
              {fill && area && !drag?.moved && <path d={area.d} fill={fill} pointerEvents="none" />}
              {pieces.map((p, i) => {
                const on = sel.has(i);
                const stroke = on ? '#e53935' : color;
                if ('d' in p) {
                  return (
                    <g key={i} onPointerDown={(e) => onPieceDown(i, e)} className={mode === 'select' ? 'piece' : ''}>
                      <path d={p.d} stroke={stroke} strokeWidth={on ? STROKE * 1.6 : STROKE} strokeLinecap="round" strokeLinejoin="round" fill={(on && p.fill === 'color' ? '#e53935' : fillShown(p.fill)) || 'none'} />
                      {/* breite unsichtbare Trefferfläche, gut mit dem Finger/Stift */}
                      <path d={p.d} stroke="transparent" strokeWidth={4} fill={p.fill ? 'transparent' : 'none'} pointerEvents={mode === 'select' ? (p.fill ? 'all' : 'stroke') : 'none'} />
                    </g>
                  );
                }
                if ('text' in p) {
                  return (
                    <text key={i} x={p.x} y={p.y} fontSize={p.size} fill={stroke} textAnchor="middle" dominantBaseline="central" fontWeight="bold"
                      fontFamily="Arial, Helvetica, sans-serif" onPointerDown={(e) => onPieceDown(i, e)} className={mode === 'select' ? 'piece' : ''}
                      style={on ? { textDecoration: 'underline' } : undefined}>{p.text}</text>
                  );
                }
                return <image key={i} href={p.img} x={p.x} y={p.y} width={p.w} height={p.h} onPointerDown={(e) => onPieceDown(i, e)} opacity={on ? 0.5 : 1} />;
              })}
              {/* Vorschau beim Zeichnen */}
              {draft && hover && mode === 'line' && <line x1={draft.x} y1={draft.y} x2={hover.x} y2={hover.y} stroke={color} strokeWidth={STROKE} strokeDasharray="1.5 1" pointerEvents="none" />}
              {draft && hover && mode === 'circle' && <circle cx={draft.x} cy={draft.y} r={Math.hypot(hover.x - draft.x, hover.y - draft.y)} stroke={color} strokeWidth={STROKE} strokeDasharray="1.5 1" fill="none" pointerEvents="none" />}
              {draft && <circle cx={draft.x} cy={draft.y} r={0.8} fill="#e07b10" pointerEvents="none" />}
              {hover && mode !== 'select' && <circle cx={hover.x} cy={hover.y} r={0.5} fill="#e07b10" pointerEvents="none" />}
              {/* Auswahlrahmen */}
              {band && <rect x={Math.min(band.x1, band.x2)} y={Math.min(band.y1, band.y2)} width={Math.abs(band.x2 - band.x1)} height={Math.abs(band.y2 - band.y1)}
                fill="rgba(26,115,232,0.08)" stroke="#1a73e8" strokeWidth={0.2} strokeDasharray="0.8 0.5" pointerEvents="none" />}
              {/* Einfügepunkt (Mitte): hier sitzt das Symbol im Plan, danach richten sich Einrasten und Rahmen */}
              <g pointerEvents="none" stroke="#e07b10" strokeWidth={0.35}>
                <line x1={-2.5} y1={0} x2={2.5} y2={0} /><line x1={0} y1={-2.5} x2={0} y2={2.5} />
                <circle cx={0} cy={0} r={1.2} fill="none" />
              </g>
            </svg>
            <p className="hint tiny">
              {mode === 'select' ? 'Antippen = auswählen (Umschalt = mehrere, oder Rahmen aufziehen). Ausgewähltes ziehen oder mit den Pfeiltasten schieben. Entf = entfernen. Oranges Kreuz = Mitte/Einfügepunkt.'
                : mode === 'line' ? 'Anfang antippen, dann Punkt für Punkt – Esc oder „Fertig“ beendet den Linienzug.'
                : mode === 'circle' ? 'Mittelpunkt antippen, dann einen Punkt auf dem Kreis.'
                : 'Stelle antippen und Text eingeben.'}
              {' '}Rastet auf ½ Einheit ein.
            </p>
          </div>
          <div className="sym-editor-side">
            <h4>Farben</h4>
            <ColorFields line={line} fill={fill} setLine={setLine} setFill={setFill} groupLine={groupColor} groupFill={groupFill} noFill={noFill} />
            <h4>Zeichnung</h4>
            <div className="btn-row">
              <button className="danger" disabled={!sel.size} onClick={removeSel}>Entfernen{sel.size > 1 ? ` (${sel.size})` : ''}</button>
              <button disabled={!hist.length} onClick={undo} title="Strg+Z">↶ Rückgängig</button>
              {draft && <button className="small" onClick={() => setDraft(null)}>Fertig</button>}
            </div>
            <div className="btn-row">
              <button className="small" onClick={selectAll} title="Strg+A – dann ziehen oder Pfeiltasten">Alles auswählen</button>
              <button className="small" onClick={centerAll} title="Die ganze Zeichnung so verschieben, dass sie mittig auf dem Einfügepunkt (oranges Kreuz) sitzt">⊕ Mittig setzen</button>
            </div>
            <div className="btn-row">
              <span className="muted">{sel.size ? 'Auswahl drehen:' : 'Ganzes Symbol drehen:'}</span>
              <button className="small" onClick={() => rotate(-90)} title="90° gegen den Uhrzeigersinn">⟲ 90°</button>
              <button className="small" onClick={() => rotate(90)} title="90° im Uhrzeigersinn">⟳ 90°</button>
            </div>
            {sel.size > 0 && (
              <div className="btn-row nudge">
                <span className="muted">Schieben:</span>
                <button className="small" onClick={() => moveSel(-0.5, 0)} title="nach links (Pfeiltaste)">←</button>
                <button className="small" onClick={() => moveSel(0, -0.5)} title="nach oben">↑</button>
                <button className="small" onClick={() => moveSel(0, 0.5)} title="nach unten">↓</button>
                <button className="small" onClick={() => moveSel(0.5, 0)} title="nach rechts">→</button>
              </div>
            )}
            <button disabled={stdLook} onClick={() => { if (!isOrig) change(primsToPieces(orig)); setLine(stdColors.line); setFill(stdColors.fill); }} title={personal ? 'Zeichnung und Farben wieder wie vom Administrator eingestellt' : 'Zeichnung und Farben wie ursprünglich geliefert'}>{personal ? '↺ Standard' : '↺ Wie geliefert'}</button>
            <h4>Vorschau</h4>
            <div className="sym-editor-prev">
              {[64, 34, 22].map((s) => <SymbolPreview key={s} sym={preview} color={groupColor} fill={groupFill} size={s} />)}
            </div>
            <p className="hint tiny">{personal ? 'Die Änderung gilt nur für dich, aber überall, wo das Symbol verwendet wird – auch in bestehenden Plänen und im PDF. „↺ Standard“ holt Zeichnung und Farben des Administrators zurück.' : 'Die Änderung gilt für alle Benutzer und überall, wo das Symbol verwendet wird – auch in bestehenden Plänen, im PDF und in der Legende. „↺ Wie geliefert“ holt das Original jederzeit zurück.'}</p>
            {err && <div className="error">{err}</div>}
          </div>
        </div>
        <div className="modal-buttons">
          <button onClick={onClose} disabled={busy}>Abbrechen</button>
          <button className="primary" disabled={busy} onClick={save}>{busy ? 'Speichert …' : 'Speichern'}</button>
        </div>
      </div>
    </div>
  );
}
