import React, { Fragment, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { PlanData, Project, TradeGroup } from '../types';
import { countByArt, countByRoom, countPlans, totalsByGroup } from './count';
import { fmtM2 } from './rooms';
import { exportCountExcel } from './exportExcel';
import { normalizePlanData } from '../util';
import SymbolPreview from '../components/SymbolPreview';
import { getSymbol } from '../symbols';

/** abgewählte Pläne je Baustelle – nur auf diesem Gerät gemerkt; neue Pläne zählen dadurch automatisch mit */
const offKey = (projectId: number) => `ep_countoff_${projectId}`;
const readOff = (projectId: number): number[] => {
  try { const v = JSON.parse(localStorage.getItem(offKey(projectId)) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'number') : []; } catch { return []; }
};

export default function CountPanel({ data, groups, project, planId, planName, onSelectRoom }: {
  data: PlanData; groups: TradeGroup[]; project: Project; planId: number; planName: string; onSelectRoom?: (id: string) => void;
}) {
  const [scope, setScope] = useState<'plan' | 'project'>('plan');
  // je Ansicht gemerkt: „Dieser Plan“ startet mit Räumen (falls gezeichnet), „Ganze Baustelle“ mit den Spalten je Plan
  const [roomView, setRoomView] = useState(() => ({ plan: data.items.some((i) => i.kind === 'room'), project: false }));
  const byRoom = roomView[scope];
  const [off, setOffState] = useState<number[]>(() => readOff(project.id));
  const [plansOpen, setPlansOpen] = useState(off.length > 0);
  const setOff = (ids: number[]) => { setOffState(ids); try { localStorage.setItem(offKey(project.id), JSON.stringify(ids)); } catch { /* egal */ } };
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
    return projectPlans.filter((p) => !off.includes(p.id)).map((p) => (p.id === planId ? { ...p, data } : p));
  }, [scope, projectPlans, off, data, planId, planName]);
  const leftOut = scope === 'project' ? (projectPlans || []).filter((p) => off.includes(p.id)).map((p) => p.name) : [];

  const rows = useMemo(() => {
    if (!plansForScope) return [];
    return countPlans(plansForScope.map((p) => normalizePlanData(p.data).items), groups);
  }, [plansForScope, groups]);
  const arts = useMemo(() => countByArt(rows), [rows]);
  /** Spalte je Plan statt „Sym.“ */
  const perPlan = scope === 'project' && !!plansForScope && plansForScope.length > 1;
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
      {scope === 'project' && projectPlans && projectPlans.length > 1 && (
        <details className="count-plans" open={plansOpen} onToggle={(e) => setPlansOpen(e.currentTarget.open)}>
          <summary>Pläne: <b>{leftOut.length ? `${projectPlans.length - leftOut.length} von ${projectPlans.length}` : `alle ${projectPlans.length}`}</b> <small className="muted">auswählen</small></summary>
          {projectPlans.map((p) => (
            <label key={p.id} className="check small">
              <input type="checkbox" checked={!off.includes(p.id)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== p.id) : [...off, p.id])} />
              <span>{p.name}{p.id === planId && <small className="muted"> (dieser Plan)</small>}</span>
            </label>
          ))}
          {leftOut.length > 0 && <button className="small" onClick={() => setOff([])}>Alle mitzählen</button>}
        </details>
      )}
      <label className="check"><input type="checkbox" checked={byRoom} onChange={(e) => setRoomView({ ...roomView, [scope]: e.target.checked })} /> nach Räumen aufteilen</label>
      {err && <div className="error">{err}</div>}
      {!plansForScope && <p>Lade …</p>}
      {plansForScope && !plansForScope.length && <p className="hint">{leftOut.length ? 'Kein Plan ausgewählt. Bitte oben mindestens einen Plan anhaken.' : 'Noch keine Pläne in dieser Baustelle.'}</p>}
      {plansForScope && plansForScope.length > 0 && byRoom && (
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
          <button className="full" onClick={() => exportCountExcel(project, plansForScope, groups, leftOut).catch((e) => alert(e.message))}>
            Als Excel exportieren (mit Blatt „Je Raum“)
          </button>
        </>
      )}
      {plansForScope && plansForScope.length > 0 && !byRoom && (
        <>
          <div className="count-scroll">
            <table className={`table count ${perPlan ? 'per-plan' : ''}`}>
              <thead>
                <tr>
                  <th></th><th>Betriebsmittel</th>
                  {perPlan ? plansForScope.map((p) => <th key={p.id} className="plan-col" title={p.name}><span>{p.name}</span></th>) : <th className="num" title="Gezeichnete Symbole">Sym.</th>}
                  {perPlan ? <th className="plan-col"><span>Summe</span></th> : <th className="num">Stück</th>}
                </tr>
              </thead>
              <tbody>
                {arts.map((a) => (
                  <Fragment key={a.art}>
                    <tr className="art">
                      <td colSpan={2}>{a.art}</td>
                      {perPlan ? a.perPlan.map((v, i) => <td key={plansForScope[i].id} className="num">{v || '–'}</td>) : <td className="num">{a.symbols}</td>}
                      <td className="num">{a.qty}</td>
                    </tr>
                    {a.rows.map((r) => (
                      <tr key={r.key}>
                        <td><SymbolPreview sym={getSymbol(r.symbolId)} color={colorOf(r.groupId)} fill={groups.find((g) => g.id === r.groupId)?.fill} size={22} /></td>
                        <td>{r.name}<br /><small style={{ color: colorOf(r.groupId) }}>{r.groupName}</small></td>
                        {perPlan ? r.perPlan.map((v, i) => <td key={plansForScope[i].id} className="num">{v || '–'}</td>) : <td className="num">{r.symbols}</td>}
                        <td className="num"><b>{r.qty}</b></td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
                {perPlan && rows.length > 0 && (
                  <tr className="sum">
                    <td colSpan={2}>Gesamt</td>
                    {plansForScope.map((p, i) => <td key={p.id} className="num">{rows.reduce((s, r) => s + r.perPlan[i], 0)}</td>)}
                    <td className="num"><b>{rows.reduce((s, r) => s + r.qty, 0)}</b></td>
                  </tr>
                )}
                {!rows.length && <tr><td colSpan={(perPlan ? plansForScope.length : 1) + 3} className="muted">Noch keine Betriebsmittel.</td></tr>}
              </tbody>
            </table>
          </div>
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
          <button className="full" onClick={() => exportCountExcel(project, plansForScope, groups, leftOut).catch((e) => alert(e.message))}>
            Als Excel exportieren
          </button>
        </>
      )}
    </div>
  );
}
