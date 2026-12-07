// DXF-Legende → Symbol-Definitionen für den Elektroplaner
// Aufruf: node dxf2sym.mjs <legende.dxf> <ausgabe.ts> <kontaktbogen.svg>
import fs from 'node:fs';
const [, , inFile, outTs, outSvg] = process.argv;
const raw = fs.readFileSync(inFile, 'utf8').split(/\r?\n/);
const pairs = [];
for (let i = 0; i + 1 < raw.length; i += 2) pairs.push([parseInt(raw[i].trim(), 10), raw[i + 1]]);
const sections = {};
for (let i = 0; i < pairs.length; i++) if (pairs[i][0] === 0 && pairs[i][1] === 'SECTION') sections[pairs[i + 1][1]] = i + 2;
function readEntities(start) {
  const out = []; let cur = null;
  for (let i = start; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0) { if (cur) out.push(cur); if (v === 'ENDSEC') return out; cur = { type: v, codes: [] }; }
    else if (cur) cur.codes.push([c, v]);
  }
  return out;
}
const g = (e, c, d) => { const x = e.codes.find((p) => p[0] === c); return x ? x[1] : d; };
const gn = (e, c, d = 0) => { const v = g(e, c); return v === undefined ? d : Number(v); };
const blocks = {};
{ let cur = null; for (const e of readEntities(sections.BLOCKS)) {
  if (e.type === 'BLOCK') { cur = { name: g(e, 2), bx: gn(e, 10), by: gn(e, 20), ents: [] }; blocks[cur.name] = cur; }
  else if (e.type === 'ENDBLK') cur = null; else if (cur) cur.ents.push(e); } }
const ms = readEntities(sections.ENTITIES);

// ---------- Geometrie: alles in Linienzüge zerlegen (DXF-Koordinaten, y nach oben)
const mat = (a, b, c, d, e, f) => [a, b, c, d, e, f];
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const insertMat = (e, blk) => {
  const sx = gn(e, 41, 1), sy = gn(e, 42, 1), r = (gn(e, 50, 0) * Math.PI) / 180;
  const c = Math.cos(r), s = Math.sin(r);
  return mul(mul(mat(1, 0, 0, 1, gn(e, 10), gn(e, 20)), mat(c, s, -s, c, 0, 0)), mul(mat(sx, 0, 0, sy, 0, 0), mat(1, 0, 0, 1, -blk.bx, -blk.by)));
};
const arcPts = (cx, cy, r, a0, a1) => { // Grad, gegen Uhrzeigersinn
  let sweep = a1 - a0; while (sweep <= 0) sweep += 360;
  const n = Math.max(6, Math.ceil(sweep / 10));
  const out = [];
  for (let i = 0; i <= n; i++) { const a = ((a0 + (sweep * i) / n) * Math.PI) / 180; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return out;
};
const bulgePts = (p1, p2, b) => {
  if (!b) return [p2];
  const ang = 4 * Math.atan(b);
  const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
  const chord = Math.hypot(dx, dy);
  const r = chord / (2 * Math.sin(ang / 2));
  const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
  const h = r * Math.cos(ang / 2);
  const nx = -dy / chord, ny = dx / chord;
  const cx = mx + nx * h, cy = my + ny * h;
  const a0 = Math.atan2(p1[1] - cy, p1[0] - cx);
  const n = Math.max(4, Math.ceil((Math.abs(ang) * 180) / Math.PI / 10));
  const out = [];
  for (let i = 1; i <= n; i++) { const a = a0 + (ang * i) / n; out.push([cx + Math.abs(r) * Math.cos(a), cy + Math.abs(r) * Math.sin(a)]); }
  out[out.length - 1] = p2;
  return out;
};
const clean = (s) => (s || '').replace(/\\P/g, ' ').replace(/\\[A-Za-z][^;\\]*;/g, '').replace(/\\[A-Za-z]/g, '').replace(/[{}]/g, '').replace(/%%c/gi, 'Ø').replace(/%%d/gi, '°').replace(/%%p/gi, '±').replace(/%%u/gi, '').trim();

/** Elemente eines Blocks (rekursiv) → {lines:[{pts,closed,fill}], texts:[{t,x,y,h}]} */
function collect(ents, m, out, depth = 0) {
  if (depth > 8) return;
  for (let i = 0; i < ents.length; i++) {
    const e = ents[i];
    if (gn(e, 60, 0) === 1) continue; // in diesem Zustand des dynamischen Blocks unsichtbar
    const T =(pts, closed = false, fill = false) => out.lines.push({ pts: pts.map(([x, y]) => ap(m, x, y)), closed, fill });
    switch (e.type) {
      case 'LINE': T([[gn(e, 10), gn(e, 20)], [gn(e, 11), gn(e, 21)]]); break;
      case 'CIRCLE': T(arcPts(gn(e, 10), gn(e, 20), gn(e, 40), 0, 360), true); break;
      case 'ARC': T(arcPts(gn(e, 10), gn(e, 20), gn(e, 40), gn(e, 50), gn(e, 51))); break;
      case 'ELLIPSE': {
        const cx = gn(e, 10), cy = gn(e, 20), mx = gn(e, 11), my = gn(e, 21), k = gn(e, 40, 1);
        let t0 = gn(e, 41, 0), t1 = gn(e, 42, Math.PI * 2); if (t1 <= t0) t1 += Math.PI * 2;
        const pts = []; const n = 36;
        for (let j = 0; j <= n; j++) { const t = t0 + ((t1 - t0) * j) / n; pts.push([cx + mx * Math.cos(t) - my * k * Math.sin(t), cy + my * Math.cos(t) + mx * k * Math.sin(t)]); }
        T(pts); break;
      }
      case 'LWPOLYLINE': {
        const closed = (gn(e, 70) & 1) === 1;
        const vs = []; let cur = null;
        for (const [c, v] of e.codes) {
          if (c === 10) { cur = { x: +v, y: 0, b: 0 }; vs.push(cur); } else if (c === 20 && cur) cur.y = +v; else if (c === 42 && cur) cur.b = +v;
        }
        if (vs.length < 2) break;
        const pts = [[vs[0].x, vs[0].y]];
        const n = closed ? vs.length : vs.length - 1;
        for (let j = 0; j < n; j++) { const a = vs[j], b = vs[(j + 1) % vs.length]; pts.push(...bulgePts([a.x, a.y], [b.x, b.y], a.b)); }
        T(pts, closed); break;
      }
      case 'POLYLINE': {
        const closed = (gn(e, 70) & 1) === 1;
        const vs = [];
        for (let j = i + 1; j < ents.length && ents[j].type === 'VERTEX'; j++) vs.push({ x: gn(ents[j], 10), y: gn(ents[j], 20), b: gn(ents[j], 42) });
        if (vs.length < 2) break;
        const pts = [[vs[0].x, vs[0].y]];
        const n = closed ? vs.length : vs.length - 1;
        for (let j = 0; j < n; j++) { const a = vs[j], b = vs[(j + 1) % vs.length]; pts.push(...bulgePts([a.x, a.y], [b.x, b.y], a.b)); }
        T(pts, closed); break;
      }
      case 'SOLID': case 'TRACE': {
        const p = [[gn(e, 10), gn(e, 20)], [gn(e, 11), gn(e, 21)], [gn(e, 13), gn(e, 23)], [gn(e, 12), gn(e, 22)]];
        T(p, true, true); break;
      }
      case 'HATCH': {
        const solid = gn(e, 70) === 1;
        // Randpfade lesen
        const c = e.codes; let k = c.findIndex((x) => x[0] === 91);
        if (k < 0) break;
        const nPaths = +c[k][1]; k++;
        for (let p = 0; p < nPaths && k < c.length; p++) {
          while (k < c.length && c[k][0] !== 92) k++;
          const flag = +c[k][1]; k++;
          const pts = [];
          if (flag & 2) { // Polylinie
            let hasB = 0, n = 0;
            while (k < c.length && c[k][0] !== 93) { if (c[k][0] === 72) hasB = +c[k][1]; k++; }
            n = +c[k][1]; k++;
            const vs = [];
            for (let j = 0; j < n; j++) {
              const v = { x: 0, y: 0, b: 0 };
              while (k < c.length && c[k][0] !== 10) k++; v.x = +c[k][1]; k++;
              v.y = +c[k][1]; k++;
              if (hasB && c[k] && c[k][0] === 42) { v.b = +c[k][1]; k++; }
              vs.push(v);
            }
            if (vs.length) { pts.push([vs[0].x, vs[0].y]); for (let j = 0; j < vs.length; j++) pts.push(...bulgePts([vs[j].x, vs[j].y], [vs[(j + 1) % vs.length].x, vs[(j + 1) % vs.length].y], vs[j].b)); }
          } else {
            while (k < c.length && c[k][0] !== 93) k++;
            const n = +c[k][1]; k++;
            for (let j = 0; j < n; j++) {
              while (k < c.length && c[k][0] !== 72) k++;
              const typ = +c[k][1]; k++;
              const val = {}; // Codes bis zum nächsten 72/97/92
              while (k < c.length && ![72, 97, 92].includes(c[k][0])) { if (val[c[k][0]] === undefined) val[c[k][0]] = +c[k][1]; k++; }
              if (typ === 1) { if (!pts.length) pts.push([val[10], val[20]]); pts.push([val[11], val[21]]); }
              else if (typ === 2) { let a = arcPts(val[10], val[20], val[40], val[50], val[51]); if (val[73] === 0) a = a.reverse().map(([x, y]) => [x, y]); if (val[73] === 0) a = arcPts(val[10], val[20], val[40], 360 - val[51], 360 - val[50]).map(([x, y]) => [x, 2 * val[20] - y]); pts.push(...a); }
            }
          }
          while (k < c.length && c[k][0] === 97) { const nb = +c[k][1]; k++; for (let j = 0; j < nb; j++) k++; }
          if (pts.length > 2) T(pts, true, solid);
        }
        break;
      }
      case 'TEXT': case 'MTEXT': case 'ATTRIB': {
        if (e.type === 'ATTRIB' && (gn(e, 70) & 1)) break; // unsichtbar
        const t = clean(e.codes.filter((x) => x[0] === 1 || x[0] === 3).map((x) => x[1]).join(''));
        if (!t) break;
        const h = gn(e, 40, 2.5);
        let x = gn(e, 10), y = gn(e, 20);
        const w = t.length * h * 0.65;
        if (e.type === 'MTEXT') {
          const ap7 = gn(e, 71, 1); const col = (ap7 - 1) % 3, row = Math.floor((ap7 - 1) / 3);
          x += [w / 2, 0, -w / 2][col]; y += [-h / 2, 0, h / 2][row];
        } else {
          const hj = gn(e, 72, 0), vj = gn(e, 73, 0);
          if (hj || vj) { x = gn(e, 11, x); y = gn(e, 21, y); }
          x += hj === 1 || hj === 4 ? 0 : hj === 2 ? -w / 2 : w / 2;
          y += vj === 2 || hj === 4 ? 0 : vj === 3 ? -h / 2 : h / 2;
        }
        const [px, py] = ap(m, x, y);
        const sc = Math.hypot(m[0], m[1]);
        out.texts.push({ t, x: px, y: py, h: h * sc });
        break;
      }
      case 'INSERT': {
        const b = blocks[g(e, 2)];
        if (!b || b.name === 'leer') break;
        collect(b.ents, mul(m, insertMat(e, b)), out, depth + 1);
        break;
      }
    }
  }
}

// ---------- Legenden-Einträge
const HEADINGS = [
  ['REV', 'Ausbau', 692], ['BEL', 'Beleuchtung', 675], ['VLS', 'Verlegesysteme', 618], ['AUS', 'Aussparungen', 579],
  ['EMA', 'Einbruchmeldeanlage', 550], ['VID', 'Videoanlage', 461], ['UHR', 'Zeitdienstanlage', 432], ['TVA', 'TV / Antennen', 415],
  ['LRA', 'Lichtrufanlage', 392], ['ZUT', 'Zutrittskontrolle', 339], ['SPR', 'Türsprechanlage', 310], ['BMA', 'Brandmeldeanlage', 254],
  ['RWA', 'Rauch- und Wärmeabzug', 141], ['ELA', 'Kommunikation / ELA', 118], ['PSA', 'Personensuchanlage', 89], ['INS', 'Installationen', 66],
  ['IT', 'Datentechnik / IT', -41],
];
const GROUP_OF = { INS: 'Elektro', BEL: 'Elektro', REV: 'Elektro', VLS: 'Elektro', AUS: 'Elektro', IT: 'Netzwerk', SPR: 'Sprechanlage', BMA: 'BMA', RWA: 'BMA', EMA: 'EMA', VID: 'EMA', ZUT: 'EMA' };
const headingOf = (y) => { let h = null; for (const x of HEADINGS) if (y <= x[2] + 0.5) h = x; return h; };
const entries = [];
const seen = new Set();
for (const ins of ms.filter((e) => e.type === 'INSERT')) {
  const name = g(ins, 2); const b = blocks[name];
  const x = gn(ins, 10), y = gn(ins, 20);
  if (!b || x < -200 || x > -40 || y > 700) continue;
  const texts = b.ents.filter((e) => e.type === 'TEXT' || e.type === 'MTEXT')
    .map((e) => ({ t: clean(e.codes.filter((q) => q[0] === 1 || q[0] === 3).map((q) => q[1]).join('')), x: gn(e, 10), y: gn(e, 20) }))
    .filter((t) => t.t);
  const syms = b.ents.filter((e) => e.type === 'INSERT' && g(e, 2) !== 'leer' && blocks[g(e, 2)]);
  if (!texts.length || !syms.length || /^ABK_|_Typ_Leg$/.test(name)) continue;
  texts.sort((a, c) => c.y - a.y || a.x - c.x);
  let lines = texts.map((t) => t.t);
  // zweizeilige Texte stehen teils „verkehrt“: „mit Sprechfunktion | Zimmerterminal“ → „Zimmerterminal mit Sprechfunktion“
  if (lines.length === 2) {
    const [a, b] = lines;
    if (/^[a-zäöü]/.test(a) || /^B=/.test(a) || /(-|\/| und| mit)$/.test(b) || b === 'Wirksame') lines = [b, a];
  }
  let label = lines.join(' ').replace(/\s+/g, ' ').replace(/(\w)- (?!und\b)([a-zäöü])/g, '$1$2').replace(/ \/$/, '').trim();
  const h = headingOf(y);
  if (!h) continue;
  // Geometrie des Symbols: nur das/die Symbol-Inserts (+ deren Attribute), Ursprung = Einfügepunkt des ersten Symbols
  const out = { lines: [], texts: [] };
  const base = syms[0];
  const ox = gn(base, 10), oy = gn(base, 20);
  for (let i = 0; i < b.ents.length; i++) {
    const e = b.ents[i];
    if (e.type === 'INSERT' && syms.includes(e)) {
      collect([e], mat(1, 0, 0, 1, -ox, -oy), out);
      // zugehörige Attribute (sichtbare Werte)
      for (let j = i + 1; j < b.ents.length && b.ents[j].type === 'ATTRIB'; j++) collect([b.ents[j]], mat(1, 0, 0, 1, -ox, -oy), out);
    }
  }
  if (!out.lines.length) continue;
  const key = label + '|' + h[0];
  if (seen.has(key)) continue;
  seen.add(key);
  entries.push({ leg: name, label, cat: h[1], group: GROUP_OF[h[0]] || 'Elektro', out, y });
}

// ---------- einheitliche Skalierung: typische Symbolgröße → 32 Einheiten
const ext = (o) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of o.lines) for (const [x, y] of l.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, s: Math.max(x1 - x0, y1 - y0) };
};
const sizes = entries.map((e) => ext(e.out).s).sort((a, b) => a - b);
const median = sizes[Math.floor(sizes.length / 2)];
const U = 32 / median;
const f = (v) => Math.round(v * 10) / 10;
const defs = [];
const slug = (s) => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase();
for (const e of entries) {
  const bb = ext(e.out);
  let u = U;
  if (bb.s * u > 64) u = 64 / bb.s; // sehr große Symbole begrenzen
  // Ursprung: Einfügepunkt; liegt er weit außerhalb, auf die Mitte legen
  let cx = 0, cy = 0;
  if (0 < bb.x0 - bb.s * 0.25 || 0 > bb.x1 + bb.s * 0.25 || 0 < bb.y0 - bb.s * 0.25 || 0 > bb.y1 + bb.s * 0.25) { cx = (bb.x0 + bb.x1) / 2; cy = (bb.y0 + bb.y1) / 2; }
  const P = ([x, y]) => `${f((x - cx) * u)} ${f(-(y - cy) * u)}`;
  const prims = [];
  // Linien ohne Füllung in einem Pfad zusammenfassen, gefüllte einzeln
  let d = '';
  for (const l of e.out.lines) {
    const s = 'M ' + l.pts.map(P).join(' L ') + (l.closed ? ' Z' : '');
    if (l.fill) prims.push({ d: s, fill: 'color' }); else d += (d ? ' ' : '') + s;
  }
  if (d) prims.unshift({ d });
  for (const t of e.out.texts) {
    if (t.t.length > 6) continue; // lange Attributwerte (Platzhalter) weglassen
    prims.push({ text: t.t, x: f((t.x - cx) * u), y: f(-(t.y - cy) * u), size: f(Math.max(6, Math.min(16, t.h * u))) });
  }
  defs.push({ id: 'cad_' + slug(e.leg), name: e.label, category: 'CAD · ' + e.cat, defaultGroup: e.group, prims });
}
const header = `// Automatisch erzeugt aus der AutoCAD-Legende (Legende_INST.dxf) – nicht von Hand ändern.\n// ${defs.length} Symbole. Neu erzeugen: node dxf2sym.mjs <Legende.dxf> symbols-cad.ts\nimport type { SymbolDef } from './symbols';\n\n`;
fs.writeFileSync(outTs, header + 'export const CAD_SYMBOLS: SymbolDef[] = ' + JSON.stringify(defs, null, 0).replace(/\},\{"id"/g, '},\n{"id"') + ';\n');
// Kontaktbogen
const cols = 12, cw = 110, ch = 100;
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * cw}" height="${Math.ceil(defs.length / cols) * ch}" style="background:#fff;font-family:Arial">`;
defs.forEach((s, i) => {
  const x = (i % cols) * cw + cw / 2, y = Math.floor(i / cols) * ch + 40;
  svg += `<g transform="translate(${x},${y})"><circle r="22" fill="#1a73e8" opacity="0.08"/>`;
  for (const p of s.prims) {
    if (p.d) svg += `<path d="${p.d}" fill="${p.fill ? '#1a3d6e' : 'none'}" stroke="#1a3d6e" stroke-width="1.2"/>`;
    else svg += `<text x="${p.x}" y="${p.y + p.size * 0.35}" font-size="${p.size}" text-anchor="middle" fill="#1a3d6e" font-weight="bold">${p.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`;
  }
  svg += `</g><text x="${x}" y="${y + 48}" font-size="8" text-anchor="middle">${s.name.slice(0, 26).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`;
});
fs.writeFileSync(outSvg, svg + '</svg>');
console.log('Symbole:', defs.length, 'Median-Größe', median.toFixed(2), 'U', U.toFixed(2));
const cats = {}; for (const s of defs) cats[s.category] = (cats[s.category] || 0) + 1; console.log(cats);
