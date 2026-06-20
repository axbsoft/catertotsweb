import React, { useEffect, useState } from 'react';
import { listTeam, inviteMember, removeMember, TeamMember } from '../services/schoolTeamService';

// Team management for a school. Used both by the school OWNER (own school, no
// schoolId prop) and by CaterTots admins (pass the target schoolId). Members are
// equal — they can order & pay; only the owner/admin manages the team here.
const SchoolTeam: React.FC<{ schoolId?: string; bare?: boolean }> = ({ schoolId, bare }) => {
  const [owner, setOwner] = useState<TeamMember | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const load = async () => {
    setLoading(true);
    const res = await listTeam(schoolId);
    setLoading(false);
    if (res.ok) { setOwner(res.owner); setMembers(res.members || []); }
    else setMsg({ kind: 'err', text: res.error || 'Could not load the team.' });
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [schoolId]);

  const invite = async () => {
    if (!email.trim()) { setMsg({ kind: 'err', text: 'Enter an email.' }); return; }
    setBusy(true); setMsg(null);
    const res = await inviteMember(email.trim(), name.trim(), schoolId);
    setBusy(false);
    if (res.ok) {
      setEmail(''); setName('');
      setMsg({ kind: 'ok', text: `Invited ${res.member?.email}.${res.resetLink ? ' Share the password link if the email doesn’t arrive.' : ''}` });
      if (res.resetLink) console.info('Password setup link:', res.resetLink);
      load();
    } else setMsg({ kind: 'err', text: res.error || 'Could not invite.' });
  };

  const remove = async (m: TeamMember) => {
    if (!window.confirm(`Remove ${m.name || m.email} from the team? Their login will be deleted.`)) return;
    const res = await removeMember(m.id, schoolId);
    if (res.ok) load(); else setMsg({ kind: 'err', text: res.error || 'Could not remove.' });
  };

  return (
    <div className={bare ? "" : "bg-white rounded-[2rem] border border-stone-100 shadow-sm p-6"}>
      <h3 className="font-black text-stone-800 text-lg font-display flex items-center gap-2">👥 Team members</h3>
      <p className="text-sm text-stone-500 font-medium mt-0.5 mb-4">Everyone here shares this school's account — they can place and pay for orders. Add or remove staff as people come and go.</p>

      {loading ? (
        <p className="text-sm text-stone-400 font-bold py-4">Loading…</p>
      ) : (
        <div className="space-y-2 mb-4">
          {owner && (
            <div className="flex items-center justify-between bg-stone-50 rounded-xl px-4 py-3">
              <div><p className="font-bold text-stone-800 text-sm">{owner.name || owner.email}</p><p className="text-xs text-stone-400">{owner.email}</p></div>
              <span className="text-[10px] font-black uppercase tracking-wide bg-emerald-100 text-brand-greenDark px-2 py-1 rounded-full">Owner</span>
            </div>
          )}
          {members.map(m => (
            <div key={m.id} className="flex items-center justify-between bg-white border border-stone-100 rounded-xl px-4 py-3">
              <div><p className="font-bold text-stone-800 text-sm">{m.name || m.email}</p><p className="text-xs text-stone-400">{m.email}</p></div>
              <button onClick={() => remove(m)} className="text-[10px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red transition-colors">Remove</button>
            </div>
          ))}
          {members.length === 0 && <p className="text-xs text-stone-400 font-medium italic px-1">No team members yet — invite one below.</p>}
        </div>
      )}

      <div className="border-t border-stone-100 pt-4">
        <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2">Invite a team member</p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Name (optional)" className="flex-1 bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-emerald-200" />
          <input value={email} onChange={e => setEmail(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') invite(); }} placeholder="email@school.edu" type="email" className="flex-1 bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-emerald-200" />
          <button onClick={invite} disabled={busy} className="px-5 py-2.5 bg-brand-green hover:bg-brand-greenDark text-white font-black uppercase text-xs tracking-widest rounded-xl transition-colors disabled:opacity-50">{busy ? '…' : 'Invite'}</button>
        </div>
        {msg && <p className={`text-xs font-bold mt-2 ${msg.kind === 'ok' ? 'text-emerald-600' : 'text-brand-red'}`}>{msg.text}</p>}
      </div>
    </div>
  );
};

export default SchoolTeam;
