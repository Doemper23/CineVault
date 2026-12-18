import React, { useState } from 'react';
import { X, Server, CheckCircle2, AlertCircle, Database } from 'lucide-react';

export default function ServerConnectModal({
  isOpen,
  onClose,
  connection,
  onConnectLive,
  onSwitchToDemo,
  note = '',
}) {
  const [serverUrl, setServerUrl] = useState(
    connection.serverUrl || import.meta.env?.VITE_JELLYFIN_URL || 'https://doemper.indigo.usbx.me/jellyfin'
  );
  const [username, setUsername] = useState(
    connection.username || import.meta.env?.VITE_JELLYFIN_USER || 'doemper'
  );
  const [password, setPassword] = useState('');
  const [useProxy, setUseProxy] = useState(
    connection.useProxy ?? (import.meta.env?.VITE_USE_PROXY === 'true')
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await onConnectLive({ serverUrl, username, password, useProxy });
      setPassword('');
      onClose();
    } catch (err) {
      setError(err.message || 'Nem sikerült csatlakozni a Jellyfin szerverhez.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Server className="w-5 h-5 text-brand-400" />
            <h2 className="text-lg font-bold text-white">Jellyfin Szerver Kapcsolat</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {note && (
          <p className="mb-4 rounded-xl border border-brand-500/30 bg-brand-500/10 px-3 py-2 text-xs text-slate-200">{note}</p>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Szerver URL</label>
            <input
              type="url"
              required
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 focus:border-brand-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Felhasználónév</label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 focus:border-brand-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Jelszó</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Add meg a Jellyfin jelszavad..."
              className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:border-brand-500 focus:outline-none"
            />
          </div>

          <label className="flex items-start gap-2.5 rounded-xl bg-slate-950/70 border border-slate-800 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={useProxy}
              onChange={(e) => setUseProxy(e.target.checked)}
              className="mt-0.5 rounded border-slate-700 bg-slate-900 text-brand-500 focus:ring-brand-500"
            />
            <div className="text-xs">
              <span className="font-semibold text-slate-200 block">
                Beépített CORS Proxy használata (/jellyfin-proxy)
              </span>
              <span className="text-slate-400">
                Ajánlott, ha a böngésző blokkolja a közvetlen cross-origin kérést.
              </span>
            </div>
          </label>

          {error && (
            <div className="flex items-start gap-2 rounded-xl bg-red-950/60 border border-red-500/40 p-3 text-xs text-red-200">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-500 to-violet-600 hover:from-blue-400 hover:to-violet-500 disabled:opacity-50 text-white font-bold py-2.5 px-4 text-sm transition"
            >
              <CheckCircle2 className="w-4 h-4" />
              {loading ? 'Csatlakozás...' : 'Belépés és szinkron'}
            </button>

            <button
              type="button"
              onClick={() => {
                onSwitchToDemo();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium py-2.5 px-3.5 text-xs transition"
            >
              <Database className="w-3.5 h-3.5" />
              Demo mód
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
