import React, { useState } from 'react';
import { SchoolAgreement, SchoolAgreementTerms } from '../types';
import { AGREEMENT_COMPANY, buildAgreementClauses } from '../constants';
import ctLogo from '../src/assets/images/Webp.svg';

// Renders the full agreement body from its terms — shared by the on-screen contract,
// the signed view, and the printable copy so they're always identical.
export const AgreementContract: React.FC<{ terms: SchoolAgreementTerms; schoolName: string }> = ({ terms, schoolName }) => (
  <div className="text-sm text-stone-700">
    {/* Both parties' logos */}
    <div className="flex items-center justify-between gap-4 mb-5 pb-4 border-b border-stone-100">
      <img src={ctLogo} alt={AGREEMENT_COMPANY} className="h-10 w-auto object-contain" referrerPolicy="no-referrer" />
      {terms.schoolLogoUrl
        ? <img src={terms.schoolLogoUrl} alt={schoolName} className="h-10 w-auto object-contain" referrerPolicy="no-referrer" />
        : <span className="font-black text-stone-700 text-right">{schoolName}</span>}
    </div>
    <div className="text-center mb-5">
      <h2 className="text-xl font-black text-stone-900 font-display uppercase tracking-wide">Food Service Agreement</h2>
      <p className="text-stone-500 font-bold mt-1">{AGREEMENT_COMPANY}</p>
    </div>
    <p className="mb-4 leading-relaxed">{AGREEMENT_COMPANY} will provide delivered pre-order lunch service to <b>{schoolName}</b>, and both parties agree as follows:</p>

    <div className="grid grid-cols-2 gap-3 mb-4">
      <div className="bg-stone-50 rounded-xl p-3"><p className="text-[10px] font-black uppercase tracking-widest text-stone-400">Service Period</p><p className="font-bold text-stone-800">{terms.servicePeriod || '—'}</p></div>
      <div className="bg-stone-50 rounded-xl p-3"><p className="text-[10px] font-black uppercase tracking-widest text-stone-400">Service Days</p><p className="font-bold text-stone-800">{terms.serviceDays || '—'}</p></div>
    </div>

    <p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1.5">Prices & Service Styles</p>
    <table className="w-full mb-5 border-collapse">
      <thead><tr className="text-[10px] font-black uppercase tracking-widest text-stone-400 border-b-2 border-stone-200">
        <th className="text-left py-1.5">Item</th><th className="text-left py-1.5">Portion</th><th className="text-left py-1.5">Price</th><th className="text-left py-1.5">Offered to</th>
      </tr></thead>
      <tbody>
        {(terms.priceLines || []).map((l, i) => (
          <tr key={i} className="border-b border-stone-100">
            <td className="py-1.5 font-bold text-stone-800">{l.item}</td><td className="py-1.5">{l.portion}</td><td className="py-1.5 font-bold">{l.price}</td><td className="py-1.5">{l.offeredTo}</td>
          </tr>
        ))}
        {(terms.priceLines || []).length === 0 && <tr><td colSpan={4} className="py-2 text-stone-400 italic">No price lines set.</td></tr>}
      </tbody>
    </table>

    <p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">General Information</p>
    <div className="space-y-3">
      {buildAgreementClauses(terms).map((c, i) => (
        <div key={i}>
          <p className="font-black text-stone-800">{c.h}</p>
          <p className="leading-relaxed text-stone-600">{c.p}</p>
        </div>
      ))}
    </div>
  </div>
);

// Opens a printable copy of the (signed) agreement in a new window.
export function printAgreement(agreement: SchoolAgreement, schoolName: string) {
  const t = agreement.termsSnapshot || agreement.terms;
  // Escapes for BOTH text and double-quoted attribute contexts (logo URLs are injected
  // into src="…"), so a stray quote can't break out and inject markup.
  const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
  const rows = (t.priceLines || []).map(l => `<tr><td>${esc(l.item)}</td><td>${esc(l.portion)}</td><td>${esc(l.price)}</td><td>${esc(l.offeredTo)}</td></tr>`).join('');
  const clauses = buildAgreementClauses(t).map(c => `<h4>${esc(c.h)}</h4><p>${esc(c.p)}</p>`).join('');
  const sig = agreement.status === 'signed'
    ? `<div class="sig"><b>Electronically signed</b><br>${esc(agreement.signerName || '')}${agreement.signerTitle ? ', ' + esc(agreement.signerTitle) : ''}<br>${esc(agreement.signedAt || '')}<br><span class="muted">${esc(agreement.signerEmail || '')} · IP ${esc(agreement.ip || '')} · v${esc(agreement.version || '')}</span></div>`
    : '<div class="sig muted">Not yet signed</div>';
  const abs = (u: string) => (!u ? '' : /^https?:/.test(u) ? u : window.location.origin + u);
  const ctLogoAbs = abs(ctLogo);
  const schoolLogoAbs = abs(t.schoolLogoUrl || '');
  const logosRow = `<div class="logos"><img src="${esc(ctLogoAbs)}" alt="logo"/>${schoolLogoAbs ? `<img src="${esc(schoolLogoAbs)}" alt="school"/>` : `<b>${esc(schoolName)}</b>`}</div>`;
  const w = window.open('', '_blank', 'width=820,height=1000');
  if (!w) return;
  w.document.write(`<!doctype html><html><head><title>Food Service Agreement — ${esc(schoolName)}</title>
    <style>body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#292524;max-width:720px;margin:32px auto;padding:0 24px;line-height:1.5}
    h1{text-align:center;text-transform:uppercase;letter-spacing:1px;font-size:20px;margin:0}.co{text-align:center;color:#78716c;font-weight:700;margin:4px 0 20px}
    .logos{display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:1px solid #e7e5e4;padding-bottom:14px;margin-bottom:18px}.logos img{height:44px;width:auto;object-fit:contain}
    table{width:100%;border-collapse:collapse;margin:8px 0 20px;font-size:13px}th,td{text-align:left;padding:6px 4px;border-bottom:1px solid #e7e5e4}th{font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:#a8a29e}
    h4{margin:14px 0 2px;font-size:14px}p{margin:0 0 8px;font-size:13px;color:#44403c}.grid{display:flex;gap:16px;margin-bottom:16px}.box{background:#fafaf9;border-radius:10px;padding:10px 12px;flex:1}.lbl{font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:#a8a29e;font-weight:800}
    .sig{margin-top:28px;padding-top:14px;border-top:2px solid #292524;font-size:13px}.muted{color:#a8a29e;font-size:11px}</style></head>
    <body>${logosRow}<h1>Food Service Agreement</h1><div class="co">${esc(AGREEMENT_COMPANY)}</div>
    <p>${esc(AGREEMENT_COMPANY)} will provide delivered pre-order lunch service to <b>${esc(schoolName)}</b>, and both parties agree as follows:</p>
    <div class="grid"><div class="box"><div class="lbl">Service Period</div><b>${esc(t.servicePeriod || '—')}</b></div><div class="box"><div class="lbl">Service Days</div><b>${esc(t.serviceDays || '—')}</b></div></div>
    <table><thead><tr><th>Item</th><th>Portion</th><th>Price</th><th>Offered to</th></tr></thead><tbody>${rows}</tbody></table>
    ${clauses}${sig}</body></html>`);
  w.document.close();
  setTimeout(() => { try { w.print(); } catch { /* ignore */ } }, 300);
}

// Modal: lets a school review & e-sign, or shows the signed copy (read-only).
const SchoolAgreementModal: React.FC<{
  agreement: SchoolAgreement;
  schoolName: string;
  canSign: boolean;            // true for the school admin on an unsigned agreement
  onClose: () => void;
  onSign?: (name: string, title: string) => Promise<void>;
  busy?: boolean;
}> = ({ agreement, schoolName, canSign, onClose, onSign, busy }) => {
  const signed = agreement.status === 'signed';
  const terms = agreement.termsSnapshot || agreement.terms;
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [agree, setAgree] = useState(false);

  return (
    <div className="fixed inset-0 z-[120] bg-black/40 flex items-center justify-center p-4 animate-in fade-in" onClick={() => !busy && onClose()}>
      <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto custom-scrollbar" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 bg-white/95 backdrop-blur border-b border-stone-100 px-6 py-4 flex items-center justify-between z-10">
          <h3 className="font-black text-stone-800 font-display text-lg">Service Agreement</h3>
          <div className="flex items-center gap-2">
            <button onClick={() => printAgreement(agreement, schoolName)} className="px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-[11px] font-black uppercase tracking-wide text-stone-600 hover:border-stone-800 transition-colors">🖨 Print</button>
            <button onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-stone-100 flex items-center justify-center text-stone-400">✕</button>
          </div>
        </div>

        <div className="p-6">
          <AgreementContract terms={terms} schoolName={schoolName} />

          {signed ? (
            <div className="mt-6 rounded-2xl border-2 border-emerald-200 bg-emerald-50 p-4">
              <p className="text-[11px] font-black uppercase tracking-widest text-emerald-700">✅ Electronically signed</p>
              <p className="font-black text-stone-800 mt-1">{agreement.signerName}{agreement.signerTitle ? `, ${agreement.signerTitle}` : ''}</p>
              <p className="text-xs font-bold text-stone-500">{agreement.signedAt ? new Date(agreement.signedAt).toLocaleString() : ''}</p>
              <p className="text-[11px] text-stone-400 mt-1">{agreement.signerEmail} · IP {agreement.ip || '—'} · v{agreement.version}</p>
            </div>
          ) : canSign ? (
            <div className="mt-6 rounded-2xl border border-stone-200 p-5 bg-stone-50">
              <p className="font-black text-stone-800 mb-3">Sign this agreement</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                <input value={name} onChange={e => setName(e.target.value)} placeholder="Your full legal name *" className="bg-white border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-orange-200" />
                <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Your title (e.g. Director)" className="bg-white border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-orange-200" />
              </div>
              <label className="flex items-start gap-2 text-sm font-medium text-stone-600 mb-4">
                <input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} className="w-4 h-4 mt-0.5 accent-brand-green shrink-0" />
                <span>I am authorized to sign on behalf of <b>{schoolName}</b> and agree to the terms of this Food Service Agreement. I consent to signing electronically.</span>
              </label>
              <button
                onClick={() => onSign?.(name.trim(), title.trim())}
                disabled={busy || !name.trim() || !agree}
                className="w-full py-3 bg-brand-green text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors disabled:opacity-40"
              >
                {busy ? 'Signing…' : '✍️ Agree & sign'}
              </button>
            </div>
          ) : (
            <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-700">Awaiting the school's signature.</div>
          )}
        </div>
      </div>
    </div>
  );
};

export default SchoolAgreementModal;
