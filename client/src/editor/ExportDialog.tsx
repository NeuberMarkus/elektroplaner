import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { PlanData, Project, Settings, TradeGroup } from '../types';
import { downloadBlob, safeFileName } from '../util';
import { CORNER_LABELS, exportPlanPdf, type Corner, type ExportOptions, type OverlayLayout, type Rect } from './exportPdf';
import { loadPdf, renderSmall } from './pdf';

type Pos = Corner | 'auto';
type At = { x: number; y: number };
type LegendMode = 'plan' | 'page' | 'none';
interface Src { pdfBytes: ArrayBuffer; settings: Settings; logo: { bytes: ArrayBuffer; type: string } | null }
/** Bild der Planseite ohne Plankopf/Legende – zum Prüfen, was darunter liegt */
interface Base { data: Uint8ClampedArray; w: number; h: number; scale: number }

/** Anteil „bedruckter“ Pixel (Plan, Betriebsmittel …) in einem Bereich der Seite (0…1) */
function inkIn(b: Base, r: Rect): number {
  const x1 = Math.max(0, Math.floor(r.x * b.scale)), y1 = Math.max(0, Math.floor(r.y * b.scale));
  const x2 = Math.min(b.w, Math.ceil((r.x + r.w) * b.scale)), y2 = Math.min(b.h, Math.ceil((r.y + r.h) * b.scale));
  let n = 0, ink = 0;
  for (let y = y1; y < y2; y += 2) {
    for (let x = x1; x < x2; x += 2) {
      const i = (y * b.w + x) * 4;
      n++;
      if (Math.min(b.data[i], b.data[i + 1], b.data[i + 2]) < 200) ink++;
    }
  }
  return n ? ink / n : 0;
}
/** ab hier gilt ein Kasten als „deckt etwas ab“ */
const COVER_LIMIT = 0.003;

const toBuf = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

export default function ExportDialog(props: {
  onClose: () => void; planId: number; pageIndex: number; planName: string; project: Project;
  data: PlanData; groups: TradeGroup[]; userName: string; isCad?: boolean; haloDefault?: boolean;
}) {
  const { groups } = props;
  const usesNoGroup = props.data.items.some((i) => i.kind === 'device' && !groups.some((g) => g.id === i.groupId));
  const [sel, setSel] = useState<Set<number | null>>(() => new Set<number | null>([...groups.map((g) => g.id), null]));
  // CAD-Pläne haben meist schon einen eigenen Plankopf → dann standardmäßig keinen zusätzlichen
  const [opt, setOpt] = useState({ titleBlock: !props.isCad, bom: true, texts: true, labels: true, halo: props.haloDefault ?? true, rooms: true, drawings: true, images: true });
  // Lage von Plankopf und Legende je Plan merken (nur in diesem Browser)
  const memKey = `elektroplaner.export.${props.planId}`;
  const mem = useMemo(() => { try { return JSON.parse(localStorage.getItem(memKey) || '{}') || {}; } catch { return {}; } }, [memKey]);
  const [legendMode, setLegendMode] = useState<LegendMode>(mem.legendMode || 'plan');
  const [titlePos, setTitlePos] = useState<Pos>(mem.titlePos || 'auto');
  const [legendPos, setLegendPos] = useState<Pos>(mem.legendPos || 'auto');
  /** frei verschoben (Anteil der Seite, linke obere Ecke) */
  const [titleAt, setTitleAt] = useState<At | null>(mem.titleAt || null);
  const [legendAt, setLegendAt] = useState<At | null>(mem.legendAt || null);
  const [boxScale, setBoxScale] = useState<number>(mem.boxScale || 1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    try { localStorage.setItem(memKey, JSON.stringify({ legendMode, titlePos, legendPos, titleAt, legendAt, boxScale })); } catch { /* egal */ }
  }, [memKey, legendMode, titlePos, legendPos, titleAt, legendAt, boxScale]);

  const options: ExportOptions = useMemo(() => ({
    ...opt, groupIds: sel, legendOnPlan: legendMode === 'plan', legend: legendMode === 'page', titlePos, legendPos, titleAt, legendAt, boxScale,
  }), [opt, sel, legendMode, titlePos, legendPos, titleAt, legendAt, boxScale]);

  const toggle = (id: number | null) => { const n = new Set(sel); n.has(id) ? n.delete(id) : n.add(id); setSel(n); };

  // ---- Original-PDF, Firmendaten und Logo einmal laden
  const srcRef = useRef<Promise<Src> | null>(null);
  const getSrc = () => {
    if (!srcRef.current) {
      srcRef.current = (async () => {
        const [pdfBytes, settings] = await Promise.all([api.buffer(`/api/plans/${props.planId}/pdf`), api.get('/api/settings')]);
        let logo = null;
        if (settings.hasLogo) {
          const res = await fetch('/api/settings/logo', { credentials: 'same-origin' });
          if (res.ok) logo = { bytes: await res.arrayBuffer(), type: res.headers.get('Content-Type') || 'image/png' };
        }
        return { pdfBytes, settings, logo };
      })();
      srcRef.current.catch(() => { srcRef.current = null; });
    }
    return srcRef.current;
  };

  const make = async (o: ExportOptions, base: Base | null) => {
    const src = await getSrc();
    return exportPlanPdf({
      pdfBytes: src.pdfBytes, pageIndex: props.pageIndex, data: props.data, groups, options: o,
      project: props.project, planName: props.planName, settings: src.settings, logo: src.logo, userName: props.userName,
      inkAt: base ? (r) => inkIn(base, r) : undefined,
    });
  };

  // ---- Vorschau: erst die Seite ohne Plankopf/Legende (was liegt wo?), dann die fertige erste Seite
  const [base, setBase] = useState<Base | null>(null);
  const [preview, setPreview] = useState<{ url: string; layout: OverlayLayout; cover: { title?: number; legend?: number } } | null>(null);
  const [pvBusy, setPvBusy] = useState(false);
  const [pvErr, setPvErr] = useState('');
  const contentKey = JSON.stringify([[...sel], opt.texts, opt.labels, opt.halo, opt.rooms, opt.drawings, opt.images]);

  useEffect(() => {
    let cancel = false;
    const t = setTimeout(async () => {
      try {
        setPvBusy(true);
        const { bytes } = await make({ ...options, titleBlock: false, legendOnPlan: false, legend: false, bom: false }, null);
        const doc = await loadPdf(toBuf(bytes));
        const { canvas, scale } = await renderSmall(doc, 0, 1000);
        doc.destroy();
        if (cancel) return;
        const img = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
        setBase({ data: img.data, w: canvas.width, h: canvas.height, scale });
      } catch (e: any) { if (!cancel) { setPvErr(e.message || String(e)); setPvBusy(false); } }
    }, 300);
    return () => { cancel = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentKey]);

  useEffect(() => {
    if (!base) return;
    let cancel = false;
    const t = setTimeout(async () => {
      try {
        setPvBusy(true); setPvErr('');
        const { bytes, layout } = await make(options, base);
        const doc = await loadPdf(toBuf(bytes));
        // etwas schärfer als das Prüfbild, damit man Plankopf und Legende lesen kann
        const { canvas } = await renderSmall(doc, 0, 2000);
        doc.destroy();
        if (cancel) return;
        setPreview({
          url: canvas.toDataURL('image/png'), layout,
          cover: { title: layout.title && inkIn(base, layout.title), legend: layout.legend && inkIn(base, layout.legend) },
        });
      } catch (e: any) { if (!cancel) setPvErr(e.message || String(e)); } finally { if (!cancel) setPvBusy(false); }
    }, 150);
    return () => { cancel = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, options]);

  const run = async () => {
    setBusy(true); setErr('');
    try {
      const { bytes } = await make(options, base);
      const onlySome = sel.size < groups.length + 1 ? ' (' + groups.filter((g) => sel.has(g.id)).map((g) => g.name).join(', ') + ')' : '';
      downloadBlob(new Blob([bytes], { type: 'application/pdf' }), safeFileName(`${props.project.number || ''} ${props.project.name} ${props.planName}${onlySome}.pdf`));
      props.onClose();
    } catch (e: any) {
      setErr('Export fehlgeschlagen: ' + e.message);
    } finally { setBusy(false); }
  };

  const cb = (k: keyof typeof opt, label: string) => (
    <label className="check"><input type="checkbox" checked={opt[k]} onChange={(e) => setOpt({ ...opt, [k]: e.target.checked })} /> {label}</label>
  );
  const posSelect = (v: Pos, set: (p: Pos) => void, auto: Corner | undefined, at: At | null, clearAt: () => void) => (
    <select value={at ? 'free' : v} onChange={(e) => { if (e.target.value === 'free') return; clearAt(); set(e.target.value as Pos); }} title="Wo auf dem Plan?">
      {at && <option value="free">frei verschoben (in der Vorschau gezogen)</option>}
      <option value="auto">automatisch (freieste Ecke){!at && v === 'auto' && auto ? ` – ${CORNER_LABELS[auto]}` : ''}</option>
      {(Object.keys(CORNER_LABELS) as Corner[]).map((c) => <option key={c} value={c}>{CORNER_LABELS[c]}</option>)}
    </select>
  );

  const L = preview?.layout;
  // Kasten in der Vorschau ziehen: Lage während des Ziehens (Anteil der Seite)
  const pageRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ which: 'title' | 'legend'; px: number; py: number; x0: number; y0: number; x: number; y: number } | null>(null);
  const startDrag = (which: 'title' | 'legend', r: Rect, e: React.PointerEvent) => {
    if (!L) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    setDrag({ which, px: e.clientX, py: e.clientY, x0: r.x / L.W, y0: r.y / L.H, x: r.x / L.W, y: r.y / L.H });
  };
  const moveDrag = (e: React.PointerEvent) => {
    if (!drag || !L || !pageRef.current) return;
    const b = pageRef.current.getBoundingClientRect();
    const r = drag.which === 'title' ? L.title! : L.legend!;
    const x = Math.max(0, Math.min(1 - r.w / L.W, drag.x0 + (e.clientX - drag.px) / b.width));
    const y = Math.max(0, Math.min(1 - r.h / L.H, drag.y0 + (e.clientY - drag.py) / b.height));
    setDrag({ ...drag, x, y });
  };
  const endDrag = () => {
    if (!drag) return;
    const moved = Math.abs(drag.x - drag.x0) > 0.002 || Math.abs(drag.y - drag.y0) > 0.002;
    if (moved) (drag.which === 'title' ? setTitleAt : setLegendAt)({ x: Math.round(drag.x * 10000) / 10000, y: Math.round(drag.y * 10000) / 10000 });
    setDrag(null);
  };
  const box = (which: 'title' | 'legend', r: Rect, label: string, covers: boolean) => {
    if (!L) return null;
    const d = drag?.which === which ? drag : null;
    // gerade gezogen, Vorschau noch nicht neu: schon an der neuen Stelle zeigen
    const at = which === 'title' ? titleAt : legendAt;
    const cl = (v: number, size: number) => Math.max(0, Math.min(1 - size, v));
    const x = d ? d.x : at ? cl(at.x, r.w / L.W) : r.x / L.W, y = d ? d.y : at ? cl(at.y, r.h / L.H) : r.y / L.H;
    return (
      <div className={'pv-box movable' + (covers && !d ? ' bad' : '') + (d ? ' moving' : '')} title="Ziehen zum Verschieben"
        style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${(r.w / L.W) * 100}%`, height: `${(r.h / L.H) * 100}%` }}
        onPointerDown={(e) => startDrag(which, r, e)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
        <span>✥ {label}</span>
      </div>
    );
  };
  const status = (name: string, v: number | undefined) => v === undefined ? null : v > COVER_LIMIT
    ? <div className="pv-warn">⚠ {name} verdeckt einen Teil des Plans – andere Ecke wählen oder kleiner machen.</div>
    : <div className="pv-ok">✓ {name} liegt frei.</div>;
  const extraPages = [legendMode === 'page' && 'Legende', opt.bom && 'Stückliste'].filter(Boolean).join(' und ');

  return (
    <div className="modal-back" onClick={props.onClose}>
      <div className="modal export-modal" onClick={(e) => e.stopPropagation()}>
        <h3>Als PDF exportieren / drucken</h3>
        <div className="export-grid">
          <div>
            <p className="hint">Das Original-Format und der Maßstab des Plans bleiben erhalten.</p>
            <h4>Welche Gruppen?</h4>
            <div className="check-list">
              {groups.map((g) => (
                <label key={g.id} className="check"><input type="checkbox" checked={sel.has(g.id)} onChange={() => toggle(g.id)} />
                  <span className="swatch" style={{ background: g.color }} /> {g.name}</label>
              ))}
              {usesNoGroup && <label className="check"><input type="checkbox" checked={sel.has(null)} onChange={() => toggle(null)} /> ohne Gruppe</label>}
            </div>
            <div className="row small-gap">
              <button className="small" onClick={() => setSel(new Set<number | null>([...groups.map((g) => g.id), null]))}>alle</button>
              <button className="small" onClick={() => setSel(new Set())}>keine</button>
            </div>
            <h4>Auf dem Plan</h4>
            <div className="check-list">
              {cb('titleBlock', 'Plankopf mit Projektdaten und Logo')}
              {props.isCad && <p className="hint tiny">Dieser Plan kommt aus dem CAD und hat meist schon einen Plankopf – deshalb ist der zusätzliche Plankopf aus.</p>}
              {opt.titleBlock && <label className="sub-opt"><b>Position</b> {posSelect(titlePos, setTitlePos, L?.title?.corner, titleAt, () => setTitleAt(null))}</label>}
              <label className="sub-opt"><b>Legende</b>
                <select value={legendMode} onChange={(e) => setLegendMode(e.target.value as LegendMode)}>
                  <option value="plan">auf dem Plan (erste Seite)</option>
                  <option value="page">als Zusatzseite</option>
                  <option value="none">keine</option>
                </select>
              </label>
              {legendMode === 'plan' && <label className="sub-opt"><b>Position</b> {posSelect(legendPos, setLegendPos, L?.legend?.corner, legendAt, () => setLegendAt(null))}</label>}
              {(opt.titleBlock || legendMode === 'plan') && (
                <p className="hint tiny">Plankopf und Legende lassen sich auch frei platzieren: in der Vorschau rechts den Kasten anfassen und an die gewünschte Stelle ziehen.</p>
              )}
              {(opt.titleBlock || legendMode === 'plan') && (
                <label className="sub-opt"><b>Größe</b>
                  <select value={boxScale} onChange={(e) => setBoxScale(Number(e.target.value))}>
                    {[0.6, 0.75, 1, 1.25, 1.5].map((v) => <option key={v} value={v}>{Math.round(v * 100)} %</option>)}
                  </select>
                </label>
              )}
            </div>
            <h4>Inhalt</h4>
            <div className="check-list">
              {cb('bom', 'Stückliste (Zusatzseite)')}
              {cb('texts', 'Texte')}
              {props.data.items.some((i) => i.kind === 'image') && cb('images', 'Bilder (Fotos, Skizzen)')}
              {props.data.items.some((i) => i.kind === 'shape' || i.kind === 'part') && cb('drawings', 'Umzeichnungen, Türen/Fenster/Treppen und Bemaßungen')}
              {props.data.items.some((i) => i.kind === 'room') && cb('rooms', 'Räume (Umriss, Name, Fläche)')}
              {cb('labels', 'Beschriftungen (Stromkreis/Höhe)')}
              {cb('halo', 'Gruppenfarbe hinterlegen')}
            </div>
          </div>
          <div className="export-preview">
            <h4>Vorschau erste Seite {pvBusy && <span className="muted">– wird erstellt …</span>}</h4>
            <div className="pv-page" ref={pageRef}>
              {preview ? (
                <>
                  <img src={preview.url} alt="Vorschau" draggable={false} />
                  {L?.title && box('title', L.title, 'Plankopf', (preview.cover.title || 0) > COVER_LIMIT)}
                  {L?.legend && box('legend', L.legend, 'Legende', (preview.cover.legend || 0) > COVER_LIMIT)}
                </>
              ) : <div className="pv-empty">{pvErr ? 'Vorschau nicht möglich: ' + pvErr : 'Vorschau wird erstellt …'}</div>}
            </div>
            {preview && (
              <>
                {status('Der Plankopf', preview.cover.title)}
                {status('Die Legende', preview.cover.legend)}
                {extraPages && <div className="muted small">Dazu als weitere Seite(n): {extraPages}.</div>}
              </>
            )}
          </div>
        </div>
        {err && <div className="error">{err}</div>}
        <div className="modal-buttons">
          <button onClick={props.onClose}>Abbrechen</button>
          <button className="primary" disabled={busy} onClick={run}>{busy ? 'Erstelle PDF …' : 'PDF erstellen'}</button>
        </div>
      </div>
    </div>
  );
}
