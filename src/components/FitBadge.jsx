import React from 'react';
import { CheckCircle2, AlertCircle, XCircle } from 'lucide-react';
import { setupFit, TIER_LABEL, SETUP_NAME } from '../services/setupFit';

export const TIER_STYLE = {
  ideal: { Icon: CheckCircle2, text: 'text-emerald-300', box: 'bg-emerald-500/10 border-emerald-500/40' },
  ok: { Icon: AlertCircle, text: 'text-amber-300', box: 'bg-amber-500/10 border-amber-500/40' },
  poor: { Icon: XCircle, text: 'text-red-300', box: 'bg-red-500/10 border-red-500/40' },
};

// Csak ikon (Specs-lista sorai).
export function FitIcon({ src, className = 'w-4 h-4' }) {
  if (!src) return null;
  const fit = setupFit(src);
  const { Icon, text } = TIER_STYLE[fit.tier];
  return (
    <Icon
      className={`${className} shrink-0 ${text}`}
      aria-label={TIER_LABEL[fit.tier]}
      title={[TIER_LABEL[fit.tier], ...fit.issues].join(' · ')}
    />
  );
}

// Teljes jelzés (adatlap): ikon + címke, alatta a rövid okok.
export default function FitBadge({ src }) {
  const fit = setupFit(src);
  const { Icon, text, box } = TIER_STYLE[fit.tier];
  return (
    <div className={`rounded-xl border px-3 py-2 ${box}`} title={SETUP_NAME}>
      <p className={`flex items-center gap-1.5 font-bold ${text}`}>
        <Icon className="w-4 h-4" />
        {TIER_LABEL[fit.tier]}
      </p>
      {fit.issues.length > 0 && <p className="mt-0.5 text-[11px] text-slate-300">{fit.issues.join(' · ')}</p>}
      {fit.notes.length > 0 && <p className="mt-0.5 text-[10px] text-slate-500">{fit.notes.join(' · ')}</p>}
    </div>
  );
}
