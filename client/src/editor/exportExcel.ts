import type { Project, TradeGroup } from '../types';
import { countByArt, countByRoom, countPlans, sortRows, totalsByGroup } from './count';
import { downloadBlob, normalizePlanData, safeFileName } from '../util';

/**
 * Zählliste als Excel-Datei:
 *  Blatt "Zählliste": je Betriebsmittel eine Zeile, je Plan eine Spalte, Summe
 *  Blatt "Je Art": alle Steckdosen, alle Schalter … zusammen, je Plan eine Spalte
 *  Blatt "Je Gruppe": Summen je Gewerk
 * leftOut = Namen der Pläne, die in der Zählung abgewählt sind (steht als Hinweis oben im Blatt)
 */
export async function exportCountExcel(project: Project, plans: { id: number; name: string; data: any }[], groups: TradeGroup[], leftOut: string[] = []) {
  const ExcelJS: any = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Elektroplaner';

  const rows = countPlans(plans.map((p) => normalizePlanData(p.data).items), groups);

  // ---- Blatt 1
  const ws = wb.addWorksheet('Zählliste');
  ws.addRow([`Zählliste – ${project.name}`]).font = { bold: true, size: 14 };
  ws.addRow([[project.number && `Projekt-Nr. ${project.number}`, project.customer && `Kunde: ${project.customer}`, project.address].filter(Boolean).join('   ·   ')]);
  ws.addRow([`Stand: ${new Date().toLocaleString('de-DE')}`]);
  ws.addRow([leftOut.length ? `Nicht mitgezählt: ${leftOut.join(', ')}` : '']);
  // Stammdaten (Hersteller, Art.-Nr., Preis) nur, wenn sie vorkommen
  const hasArt = rows.some((r) => r.manufacturer || r.articleNo || r.price != null);
  const artHead = hasArt ? ['Hersteller', 'Artikel-Nr.'] : [];
  const priceHead = hasArt ? ['Einheit', 'Einzelpreis €', 'Gesamtpreis €'] : [];
  const header = ws.addRow(['Gruppe', 'Kategorie', 'Betriebsmittel', ...artHead, ...plans.map((p) => p.name), 'Summe Stück', 'Anzahl Symbole', ...priceHead]);
  header.font = { bold: true };
  header.eachCell((c: any) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF6' } }; c.border = { bottom: { style: 'thin' } }; });
  let total = 0;
  for (const r of rows) {
    const line = r.price != null ? Math.round(r.price * r.qty * 100) / 100 : null;
    if (line != null) total += line;
    ws.addRow([r.groupName, r.category, r.name, ...(hasArt ? [r.manufacturer, r.articleNo] : []), ...r.perPlan, r.qty, r.symbols,
      ...(hasArt ? [r.unit, r.price ?? '', line ?? ''] : [])]);
  }
  const sumRow = ws.addRow(['', '', 'Gesamt', ...(hasArt ? ['', ''] : []), ...plans.map((_, i) => rows.reduce((s, r) => s + r.perPlan[i], 0)), rows.reduce((s, r) => s + r.qty, 0), rows.reduce((s, r) => s + r.symbols, 0),
    ...(hasArt ? ['', '', Math.round(total * 100) / 100] : [])]);
  sumRow.font = { bold: true };
  sumRow.eachCell((c: any) => { c.border = { top: { style: 'thin' } }; });
  ws.columns.forEach((col: any, i: number) => { col.width = i === 2 ? 34 : i < 2 ? 16 : 13; });
  if (hasArt) {
    const n = 3 + 2 + plans.length + 2; // Spalten vor „Einheit“
    ws.getColumn(n + 2).numFmt = '#,##0.00 €';
    ws.getColumn(n + 3).numFmt = '#,##0.00 €';
    ws.getColumn(4).width = 20; ws.getColumn(5).width = 16;
  }
  ws.views = [{ state: 'frozen', ySplit: 5 }];

  // ---- Blatt: Zwischensummen je Art
  const wa = wb.addWorksheet('Je Art');
  const ah = wa.addRow(['Art', 'Betriebsmittel', ...plans.map((p) => p.name), 'Summe Stück']);
  ah.font = { bold: true };
  ah.eachCell((c: any) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF6' } }; c.border = { bottom: { style: 'thin' } }; });
  for (const a of countByArt(rows)) {
    wa.addRow([a.art, 'Summe', ...a.perPlan, a.qty]).font = { bold: true };
    for (const r of a.rows) wa.addRow(['', r.name, ...r.perPlan.map((v) => v || ''), r.qty]);
  }
  wa.columns.forEach((col: any, i: number) => { col.width = i === 0 ? 22 : i === 1 ? 34 : 13; });
  wa.views = [{ state: 'frozen', xSplit: 2, ySplit: 1 }];

  // ---- Blatt 2
  const wg = wb.addWorksheet('Je Gruppe');
  wg.addRow(['Gruppe', 'Betriebsmittel', 'Stück', 'Symbole']).font = { bold: true };
  for (const g of totalsByGroup(rows)) {
    const gr = wg.addRow([g.groupName, 'Summe', g.qty, g.symbols]);
    gr.font = { bold: true };
    for (const r of rows.filter((x) => x.groupId === g.groupId)) wg.addRow(['', r.name, r.qty, r.symbols]);
  }
  wg.columns.forEach((col: any, i: number) => { col.width = i === 1 ? 34 : 16; });

  // ---- Blatt 3 + 4: je Raum (nur wenn es Räume gibt)
  const roomData = plans.map((p) => { const d = normalizePlanData(p.data); return { plan: p, rooms: countByRoom(d.items, groups, d.meta.massstab) }; });
  if (roomData.some((pd) => pd.rooms.some((r) => r.roomId))) {
    const multi = plans.length > 1;
    const wr = wb.addWorksheet('Je Raum');
    const h = wr.addRow([...(multi ? ['Plan'] : []), 'Raum', 'Fläche m²', 'Gruppe', 'Betriebsmittel', 'Stück', 'Symbole']);
    h.font = { bold: true };
    h.eachCell((c: any) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDE7F6' } }; c.border = { bottom: { style: 'thin' } }; });
    for (const pd of roomData) {
      for (const rc of pd.rooms) {
        const head = wr.addRow([...(multi ? [pd.plan.name] : []), rc.name, rc.area != null ? Math.round(rc.area * 100) / 100 : '', '', 'Summe Raum', rc.qty, '']);
        head.font = { bold: true };
        for (const r of rc.rows) wr.addRow([...(multi ? [''] : []), '', '', r.groupName, r.name, r.qty, r.symbols]);
      }
    }
    wr.columns.forEach((col: any, i: number) => { col.width = [...(multi ? [20] : []), 22, 11, 14, 34, 9, 9][i] || 12; });
    wr.views = [{ state: 'frozen', ySplit: 1 }];

    // Matrix: Betriebsmittel × Räume
    const cols = roomData.flatMap((pd) => pd.rooms.map((rc) => ({ label: multi ? `${pd.plan.name} – ${rc.name}` : rc.name, rc })));
    const keys = sortRows(Array.from(new Map(cols.flatMap((c) => c.rc.rows).map((r) => [r.key, r])).values()), groups);
    const wm = wb.addWorksheet('Raum-Matrix');
    const mh = wm.addRow(['Gruppe', 'Betriebsmittel', ...cols.map((c) => c.label), 'Summe']);
    mh.font = { bold: true };
    mh.alignment = { wrapText: true, vertical: 'top' };
    for (const k of keys) {
      const vals = cols.map((c) => c.rc.rows.find((r) => r.key === k.key)?.qty || 0);
      wm.addRow([k.groupName, k.name, ...vals.map((v) => v || ''), vals.reduce((s, v) => s + v, 0)]);
    }
    const ms = wm.addRow(['', 'Gesamt', ...cols.map((c) => c.rc.qty), cols.reduce((s, c) => s + c.rc.qty, 0)]);
    ms.font = { bold: true };
    wm.columns.forEach((col: any, i: number) => { col.width = i === 0 ? 14 : i === 1 ? 34 : 12; });
    wm.views = [{ state: 'frozen', xSplit: 2, ySplit: 1 }];
  }

  const buf = await wb.xlsx.writeBuffer();
  const name = safeFileName(`Zählliste ${project.number || ''} ${project.name}${plans.length === 1 ? ' ' + plans[0].name : ''}.xlsx`);
  downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
}
