import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { fmtDate } from '../util';

export default function VersionsDialog({ planId, onClose }: { planId: number; onClose: () => void }) {
  const [list, setList] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.get(`/api/plans/${planId}/versions`).then(setList).catch((e) => setErr(e.message)); }, [planId]);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Frühere Stände</h3>
        <p className="hint">Jedes Mal, wenn jemand den Plan zum Bearbeiten öffnet und wieder schließt, wird der Stand gesichert. Nichts wird überschrieben – du kannst jeden Stand ansehen und vergleichen.</p>
        {err && <div className="error">{err}</div>}
        {!list && !err && <p>Lade …</p>}
        {list && list.length === 0 && <p className="muted">Noch keine früheren Stände vorhanden.</p>}
        {list && list.length > 0 && (
          <table className="table">
            <thead><tr><th>Datum</th><th>Beschreibung</th><th></th></tr></thead>
            <tbody>
              {list.map((v) => (
                <tr key={v.id}>
                  <td className="nowrap">{fmtDate(v.createdAt)}</td>
                  <td>{v.start ? <><b>{v.reason}</b><br /><small className="muted">ohne Einzeichnungen, Abdeckungen und eigene Ebenen</small></> : v.reason}</td>
                  <td><a className="button small" href={`#/plan/${planId}/version/${v.id}`} onClick={onClose}>Ansehen</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="modal-buttons"><button onClick={onClose}>Schließen</button></div>
      </div>
    </div>
  );
}
