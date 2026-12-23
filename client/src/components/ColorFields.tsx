import React from 'react';

const COLORS = [['#ff0000', 'Rot'], ['#ffe680', 'Hellgelb'], ['#ffd600', 'Gelb'], ['#ff8f00', 'Orange'], ['#00a83b', 'Grün'], ['#0000ff', 'Blau'], ['#7b4fc9', 'Violett'], ['#222222', 'Schwarz'], ['#ffffff', 'Weiß']];

/** Eigene Farben eines Symbols: außen (Linien) und innen (Fläche). undefined/'' = keine eigene (Farbe der Gruppe) */
export default function ColorFields({ line, fill, setLine, setFill, groupLine, groupFill, noFill, none = 'wie Gruppe' }: {
  line?: string; fill?: string; setLine: (c: string) => void; setFill: (c: string) => void; groupLine: string; groupFill?: string;
  /** Symbol hat keine Fläche */ noFill?: boolean; /** Beschriftung für „keine eigene Farbe“ */ none?: string;
}) {
  const row = (label: string, v: string | undefined, set: (c: string) => void, def: string, off = false) => (
    <div className="color-row" role="group" aria-label={label}>
      <span className="color-label">{label}</span>
      <button type="button" className={`small ${!v ? 'on' : ''}`} onClick={() => set('')} title="keine eigene Farbe">{none}</button>
      <span className="color-dots">
        {COLORS.map(([c, n]) => (
          <button type="button" key={c} disabled={off} className={`color-dot ${v?.toLowerCase() === c ? 'on' : ''}`} style={{ background: c }} title={n} aria-label={`${label} ${n}`} onClick={() => set(c)} />
        ))}
        <input type="color" disabled={off} value={v || def} onChange={(e) => set(e.target.value)} title="andere Farbe wählen" aria-label={`${label} andere Farbe`} />
      </span>
    </div>
  );
  return (
    <div className="color-fields">
      {row('Außen (Linien)', line, setLine, groupLine)}
      {row('Innen (Fläche)', fill, setFill, groupFill || '#ffe680', noFill)}
      {noFill && <small className="muted">Dieses Symbol hat keine Fläche, die sich füllen lässt.</small>}
    </div>
  );
}
