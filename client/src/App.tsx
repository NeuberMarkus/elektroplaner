import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import type { Article, Template, TradeGroup, User } from './types';
import { markLibraryReady, registerArticles, registerLibrary, setSymbolTurn } from './symbols';
import { can, ROLE_LABELS } from './util';
import Login from './pages/Login';
import Projects from './pages/Projects';
import Admin from './pages/Admin';
import Editor from './editor/Editor';

type Route =
  | { page: 'projects'; projectId?: number }
  | { page: 'plan'; planId: number; versionId?: number }
  | { page: 'admin' };

function parseHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, '');
  const parts = h.split('/').filter(Boolean);
  if (parts[0] === 'plan' && parts[1]) {
    return { page: 'plan', planId: Number(parts[1]), versionId: parts[2] === 'version' ? Number(parts[3]) : undefined };
  }
  if (parts[0] === 'verwaltung') return { page: 'admin' };
  if (parts[0] === 'baustelle' && parts[1]) return { page: 'projects', projectId: Number(parts[1]) };
  return { page: 'projects' };
}

export const navigate = (hash: string) => { window.location.hash = hash; };

export default function App() {
  const [status, setStatus] = useState<{ needsSetup: boolean; user: User | null } | null>(null);
  const [route, setRoute] = useState<Route>(parseHash);
  const [groups, setGroups] = useState<TradeGroup[]>([]);
  const [err, setErr] = useState('');

  const loadStatus = useCallback(async () => {
    try { const s = await api.get('/api/auth/status'); setSymbolTurn(s.symbolTurn); setStatus(s); setErr(''); } catch (e: any) { setErr(e.message); }
  }, []);
  const reloadGroups = useCallback(async () => {
    try { setGroups(await api.get('/api/groups')); } catch { /* ignore */ }
  }, []);
  // Stammdaten + Vorlagen (für alle Baustellen)
  const [articles, setArticles] = useState<Article[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const reloadMaster = useCallback(async () => {
    try {
      const [a, t, lib, own] = await Promise.all([api.get('/api/articles'), api.get('/api/templates'), api.get('/api/library'), api.get('/api/library/own')]);
      registerLibrary(lib, own.own);
      registerArticles(a);
      setArticles(a);
      setTemplates(t);
    } catch { markLibraryReady(); }
  }, []);

  // Update erkannt? Alle 5 Minuten und beim Zurückkehren in die App nachsehen
  const [newVersion, setNewVersion] = useState(false);
  useEffect(() => {
    const check = async () => {
      try { const v = await api.get('/api/version'); if (v?.builtAt && __BUILD__.builtAt && v.builtAt !== __BUILD__.builtAt) setNewVersion(true); } catch { /* offline */ }
    };
    check();
    const iv = window.setInterval(check, 5 * 60_000);
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(iv); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  useEffect(() => { loadStatus(); }, [loadStatus]);
  useEffect(() => { if (status?.user) { reloadGroups(); reloadMaster(); } }, [status?.user, reloadGroups, reloadMaster]);
  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  if (err) return <div className="center-page"><div className="card"><h2>Server nicht erreichbar</h2><p>{err}</p><button onClick={loadStatus}>Erneut versuchen</button></div></div>;
  if (!status) return <div className="center-page">Lade …</div>;
  if (!status.user) return <Login needsSetup={status.needsSetup} needsSetupKey={(status as any).needsSetupKey} onDone={loadStatus} />;
  const updateBar = newVersion && (
    <div className="update-bar">
      Eine neue Version des Elektroplaners ist installiert. <button className="small primary" onClick={() => window.location.reload()}>Jetzt neu laden</button>
      <small> (Änderungen sind gespeichert)</small>
    </div>
  );

  const user = status.user;
  const logout = async () => { await api.post('/api/auth/logout'); navigate('/'); loadStatus(); };

  if (route.page === 'plan') {
    return (
      <>
      {updateBar}
      <Editor
        key={`${route.planId}-${route.versionId || ''}`}
        planId={route.planId}
        versionId={route.versionId}
        user={user}
        groups={groups}
        reloadGroups={reloadGroups}
        articles={articles}
        templates={templates}
        reloadMaster={reloadMaster}
      />
      </>
    );
  }

  return (
    <div className="app">
      {updateBar}
      <header className="topbar">
        <a className="brand" href="#/">⚡ Elektroplaner</a>
        <div className="spacer" />
        {can(user, 'projects') && <a className={`navlink ${route.page === 'admin' ? 'active' : ''}`} href="#/verwaltung">Verwaltung</a>}
        <span className="userbox">{user.displayName} <small>({ROLE_LABELS[user.role]})</small></span>
        <button className="ghost" onClick={logout}>Abmelden</button>
      </header>
      {route.page === 'admin'
        ? <Admin user={user} groups={groups} reloadGroups={reloadGroups} articles={articles} templates={templates} reloadMaster={reloadMaster} />
        : <Projects user={user} selectedId={route.projectId} groups={groups} />}
    </div>
  );
}
