import React, { useState } from 'react';
import { api } from '../api';

export default function Login({ needsSetup, needsSetupKey, onDone }: { needsSetup: boolean; needsSetupKey?: boolean; onDone: () => void }) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (needsSetup && password !== password2) { setErr('Die Passwörter stimmen nicht überein.'); return; }
    setBusy(true);
    try {
      if (needsSetup) await api.post('/api/auth/setup', { username, displayName, password, setupKey });
      else await api.post('/api/auth/login', { username, password });
      onDone();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="center-page">
      <form className="card login" onSubmit={submit}>
        <h1>⚡ Elektroplaner</h1>
        {needsSetup && <p className="hint">Erster Start: Lege jetzt das Inhaber-/Admin-Konto an. Weitere Mitarbeiter legst du danach unter „Verwaltung“ an.</p>}
        {needsSetup && needsSetupKey && (
          <label>Einrichtungs-Schlüssel<input value={setupKey} onChange={(e) => setSetupKey(e.target.value)} autoCapitalize="none" placeholder="steht in der Server-Anleitung" /></label>
        )}
        <label>Benutzername<input autoFocus value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoComplete="username" /></label>
        {needsSetup && <label>Anzeigename<input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="z. B. Max Mustermann" /></label>}
        <label>Passwort<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={needsSetup ? 'new-password' : 'current-password'} /></label>
        {needsSetup && <label>Passwort wiederholen<input type="password" value={password2} onChange={(e) => setPassword2(e.target.value)} autoComplete="new-password" /></label>}
        {err && <div className="error">{err}</div>}
        <button className="primary" disabled={busy}>{needsSetup ? 'Konto anlegen' : 'Anmelden'}</button>
      </form>
    </div>
  );
}
