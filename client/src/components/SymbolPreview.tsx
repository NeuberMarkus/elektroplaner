import React from 'react';
import type { SymbolDef } from '../symbols';
import { STROKE, fillOf, symbolBox } from '../symbols';
import { drawPrims } from '../symbolFill';

/** Symbol als kleines SVG-Bild (für Seitenleiste, Listen) – große Symbole werden verkleinert, damit nichts abgeschnitten wird */
export default function SymbolPreview({ sym, color = '#222', size = 34, count, fill }: { sym: SymbolDef; color?: string; size?: number; count?: number; /** Füllfarbe der Gruppe (sonst Linienfarbe) */ fill?: string }) {
  const b = symbolBox(sym);
  // eigene Farben des Symbols gehen vor
  color = sym.line || color;
  fill = sym.fill || fill;
  // Ausschnitt um den Einfügepunkt (0/0), mindestens so groß wie die Markierung, sonst so groß wie die Zeichnung
  const h = Math.max(22, Math.max(Math.abs(b.x1), Math.abs(b.x2), Math.abs(b.y1), Math.abs(b.y2)) + STROKE + 1.5);
  const k = h / 22;
  return (
    <svg width={size} height={size} viewBox={`${-h} ${-h} ${2 * h} ${2 * h}`} aria-hidden="true">
      {drawPrims(sym).map((p, i) =>
        'img' in p ? (
          <image key={i} href={p.img} x={p.x} y={p.y} width={p.w} height={p.h} preserveAspectRatio="xMidYMid meet" />
        ) : 'd' in p ? (
          <path key={i} d={p.d} stroke={p.area ? 'none' : color} strokeWidth={STROKE * Math.min(k, 1.5)} strokeLinecap="round" strokeLinejoin="round"
            fill={fillOf(p.fill, fill || color, color) || 'none'} />
        ) : (
          <text key={i} x={p.x} y={p.y} fontSize={p.size} fill={color} textAnchor="middle" dominantBaseline="central"
            fontFamily="Arial, Helvetica, sans-serif" fontWeight="bold">{p.text}</text>
        ),
      )}
      {count && count > 1 ? <text x={-h + 1 * k} y={-h + 8 * k} fontSize={12 * k} fill={color} fontFamily="Arial" fontWeight="bold">{count}</text> : null}
    </svg>
  );
}
