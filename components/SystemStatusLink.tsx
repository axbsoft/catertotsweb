import React, { useEffect, useState } from 'react';

type Status = 'operational' | 'degraded' | 'down' | 'unknown';

// Footer "System status" link whose dot reflects live status from /api/status
// (which rolls up Better Stack server-side). Polls on mount, every 60s, and when
// the tab regains focus. Clicking opens the full public status page.
const STATUS_PAGE = 'https://status.catertots.com/';

const LOOK: Record<Status, { dot: string; ping: boolean; label: string }> = {
  operational: { dot: 'bg-emerald-500', ping: true, label: 'All systems operational' },
  degraded: { dot: 'bg-amber-500', ping: true, label: 'Degraded performance' },
  down: { dot: 'bg-rose-500', ping: true, label: 'System outage' },
  unknown: { dot: 'bg-stone-300', ping: false, label: 'Status unavailable' },
};

const SystemStatusLink: React.FC = () => {
  const [status, setStatus] = useState<Status>('operational');

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const r = await fetch('/api/status', { cache: 'no-store' });
        if (!r.ok) throw new Error('bad status');
        const data = await r.json();
        const s = data?.status as Status;
        if (!cancelled) setStatus(['operational', 'degraded', 'down'].includes(s) ? s : 'unknown');
      } catch {
        if (!cancelled) setStatus('unknown');
      }
    };
    check();
    const id = setInterval(check, 60_000);
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { cancelled = true; clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  const look = LOOK[status];

  return (
    <a
      href={STATUS_PAGE}
      target="_blank"
      rel="noopener noreferrer"
      title={look.label}
      className="inline-flex items-center gap-1.5 mt-3 text-[11px] font-bold text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 transition-colors"
    >
      <span className="relative flex w-2 h-2">
        {look.ping && <span className={`absolute inline-flex w-full h-full rounded-full opacity-75 animate-ping ${look.dot}`}></span>}
        <span className={`relative inline-flex w-2 h-2 rounded-full ${look.dot}`}></span>
      </span>
      System status
    </a>
  );
};

export default SystemStatusLink;
