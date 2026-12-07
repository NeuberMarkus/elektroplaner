import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { PlanData, Project, TradeGroup } from '../types';
import { countByRoom, countItems, totalsByGroup } from './count';
import { fmtM2 } from './rooms';
import { exportCountExcel } from './exportExcel';
import { normalizePlanData } from '../util';
import SymbolPreview from '../components/SymbolPreview';
import { getSymbol } from '../symbols';

export default function CountPanel({ data, groups, project, planId, planName, onSelectRoom }: {
  data: PlanData; groups: TradeGroup[]; project: Project; planId: number; planName: string; onSelectRoom?: (id: string) => void;
}) {
  const [scope, setScope] = useState<'plan' | 'project'>('plan');
  const [byRoom, setByRoom] = useState(() => data.items.some((i) => i.kind === 'room'));
  const [projectPlans, setProjectPlans] = useState<{ id: number; name: string; data: any }[] | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (scope !== 'project') return;
    api.get(`/api/projects/${project.id}/plan-data`).then(setProjectPlans).catch((e) => setErr(e.message));
  }, [scope, project.id]);

  // für die Baustelle: aktueller Plan immer mit dem Stand aus dem Editor
  const plansForScope = useMemo(() => {
    if (scope === 'plan') return [{ id: planId, name: planName, data }];
    if (!projectPlans) return null;
    return projectPlans.map((p) => (p.id === planId ? { ...p, data } : p));
  }, [scope, projectPlans, data, planId, planName]);

  const rows = useMemo(() => {
    if (!plansForScope) return [];
    const items = plansForScope.flatMap((p) => normalizePlanData(p.data).items);
    return countItems(items, groups);
  }, [plansForScope, groups]);
  const totals = totalsByGroup(rows);
  const colorOf = (gid: number | null) => groups.find((g) => g.id === gid)?.color || '#222';
  const roomCounts = useMemo(() => {
    if (!byRoom || !plansForScope) return [];
    return plansForScope.map((p) => { const d = normalizePlanData(p.data); return { plan: p, rooms: countByRoom(d.items, groups, d.meta.massstab) }; });
  }, [byRoom, plansForScope, groups]);
  const hasRooms = roomCounts.some((pc) => pc.rooms.some((r) => r.roomId));

  return (
    <div className="panel-section">
      <div className="seg">
        <button className={scope === 'plan' ? 'on' : ''} onClick={() => setScope('plan')}>Dieser Plan</button>
        <button className={scope === 'project' ? 'on' : ''} onClick={() => setScope('project')}>Ganze Baustelle</button>
      </div>
      <label className="check"><input type="checkbox" checked={byRoom} onChange={(e) => setByRoom(e.target.checked)} /> nach Räumen aufteilen</label>
      {err && <div className="error">{err}</div>}
      {!plansForScope && <p>Lade …</p>}
      {plansForScope && byRoom && (
        <>
          {!hasRooms && <p className="hint">Noch keine Räume gezeichnet. Werkzeug „▱ Raum“ oben: Rechteck aufziehen oder Ecken antippen.</p>}
          {roomCounts.map((pc) => (
            <div key={pc.plan.id}>
              {scope === 'project' && <h4>{pc.plan.name}</h4>}
              {pc.rooms.map((rc) => (
                <details key={rc.roomId || '_none'} className="room-count" open={pc.rooms.length <= 6}>
                  <summary>
                    <span className={rc.roomId ? 'room-name' : 'muted'}
                      onClick={(e) => { if (rc.roomId && pc.plan.id === planId && onSelectRoom) { e.preventDefault(); onSelectRoom(rc.roomId); } }}>{rc.name}</span>
                    {rc.area != null && <small> · {fmtM2(rc.area)}</small>}
                    <b className="num"> {rc.qty} Stk.</b>
                  </summary>
                  <table className="table count">
                    <tbody>
                      {rc.rows.map((r) => (
                        <tr key={r.key}>
                          <td><SymbolPreview sym={getSymbol(r.symbolId)} color={colorOf(r.groupId)} fill={groups.find((g) => g.id === r.groupId)?.fill} size={20} /></td>
                          <td>{r.name}</td>
                          <td className="num"><b>{r.qty}</b></td>
                        </tr>
                      ))}
                      {!rc.rows.length && <tr><td colSpan={3} className="muted">leer</td></tr>}
                    </tbody>
                  </table>
                </details>
              ))}
            </div>
          ))}
          <button className="full" onClick={() => exportCountExcel(project, plansForScope, groups).catch((e) => alert(e.message))}>
            Als Excel exportieren (mit Blatt „Je Raum“)
          </button>
        </>
      )}
      {plansForScope && !byRoom && (
        <>
          <table className="table count">
            <thead><tr><th></th><th>Betriebsmittel</th><th title="Gezeichnete Symbole">Sym.</th><th>Stück</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td><SymbolPreview sym={getSymbol(r.symbolId)} color={colorOf(r.groupId)} fill={groups.find((g) => g.id === r.groupId)?.fill} size={22} /></td>
                  <td>{r.name}<br /><small style={{ color: colorOf(r.groupId) }}>{r.groupName}</small></td>
                  <td className="num">{r.symbols}</td>
                  <td className="num"><b>{r.qty}</b></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={4} className="muted">Noch keine Betriebsmittel.</td></tr>}
            </tbody>
          </table>
          {totals.length > 0 && (
            <>
              <h4>Je Gruppe</h4>
              <table className="table count">
                <tbody>
                  {totals.map((t) => (
                    <tr key={String(t.groupId)}><td><span className="swatch" style={{ background: colorOf(t.groupId) }} /> {t.groupName}</td><td className="num"><b>{t.qty}</b> Stk.</td></tr>
                  ))}
                  <tr className="sum"><td>Gesamt</td><td className="num"><b>{totals.reduce((s, t) => s + t.qty, 0)}</b> Stk.</td></tr>
                </tbody>
              </table>
            </>
          )}
          <button className="full" onClick={() => exportCountExcel(project, plansForScope, groups).catch((e) => alert(e.message))}>
            Als Excel exportieren
          </button>
        </>
      )}
    </div>
  );
}
