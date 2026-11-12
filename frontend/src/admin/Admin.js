// The staff back end, at /admin. Loaded only when someone opens it.
import React, { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Inbox as InboxIcon, LogOut, Trash2, Undo2 } from "lucide-react";
import { api, getToken, setToken } from "../lib/api";
import { EmergencyEditor, FaqEditor, MenuEditor, NewsEditor, NoticeEditor } from "./Editors";
import { Labeled, Notice, btnDanger, btnGhost, btnPrimary, inputCls } from "./ui";

const when = (isoStr) => (isoStr ? new Date(isoStr).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

// --------------------------------------------------------------- Passcode ----
// One shared passcode opens the back end for now. The server checks it and slows
// down repeated wrong guesses; nothing here knows what the passcode is.
function Login({ onDone }) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const r = await api("/admin/login", { method: "POST", body: { passcode } });
      setToken(r.token); onDone({ database: r.database !== false });
    } catch (err) { setError(err.message); setPasscode(""); }
    setBusy(false);
  };
  return (
    <div className="grid min-h-screen place-items-center bg-stone-100 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-3xl border border-stone-200 bg-white p-8 shadow-sm" data-testid="admin-login">
        <img src="/brand/logo.png" alt="Cater Tots" className="mx-auto h-16 w-auto" />
        <h1 className="text-center text-xl font-black text-stone-900">Website back end</h1>
        {error && <Notice tone="error">{error}</Notice>}
        <Labeled label="Staff passcode"><input type="password" required autoFocus autoComplete="current-password" className={inputCls} value={passcode} onChange={(e) => setPasscode(e.target.value)} data-testid="admin-passcode" /></Labeled>
        <button className={`${btnPrimary} w-full`} disabled={busy} data-testid="admin-login-submit">{busy ? "Checking…" : "Open"}</button>
        <a href="/" className="block text-center text-xs font-semibold text-stone-500 hover:text-stone-800">← Back to the website</a>
      </form>
    </div>
  );
}

// ------------------------------------------------------------------- Inbox ----
function Inbox({ onCount }) {
  const [items, setItems] = useState(null);
  const [filter, setFilter] = useState("open");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { const list = await api("/admin/inbox", { auth: true }); setItems(list); onCount(list.filter((i) => !i.handled).length); }
    catch (e) { if (e.status === 503) setItems([]); else setError(e.message); } // 503: no database yet, so no messages yet
  }, [onCount]);
  useEffect(() => { load(); }, [load]);

  const mark = async (it, handled) => { try { await api(`/admin/inbox/${it.id}`, { method: "PATCH", auth: true, body: { handled } }); load(); } catch (e) { setError(e.message); } };
  const remove = async (it) => { if (!window.confirm("Delete this for good?")) return; try { await api(`/admin/inbox/${it.id}`, { method: "DELETE", auth: true }); load(); } catch (e) { setError(e.message); } };

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!items) return <p className="text-stone-500">Loading…</p>;
  const shown = items.filter((i) => (filter === "open" ? !i.handled : filter === "done" ? i.handled : true));
  const open = items.filter((i) => !i.handled).length;

  return (
    <div data-testid="inbox">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-lg font-black text-stone-900">Inbox</h2>
        {[["open", `To do (${open})`], ["done", "Done"], ["all", "All"]].map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className={`rounded-full px-3.5 py-1.5 text-sm font-bold ${filter === k ? "bg-stone-900 text-white" : "bg-white text-stone-600 ring-1 ring-stone-300"}`}>{l}</button>
        ))}
        <button className={btnGhost} onClick={load}>Refresh</button>
      </div>
      <div className="mb-4"><Notice tone="warn">Messages from the Contact page appear here only — nobody is emailed or texted. Check this page through the day.</Notice></div>
      <ul className="space-y-3">
        {shown.map((it) => (
            <li key={it.id} className={`rounded-2xl border bg-white p-4 ${it.handled ? "border-stone-200 opacity-70" : "border-stone-300"}`} data-testid="inbox-item">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-black uppercase tracking-wide ${it.audience === "school" ? "bg-amber-100 text-amber-800" : "bg-sky-100 text-sky-800"}`}>{it.audience === "school" ? "School" : "Parent"}</span>
                {it.inquiry_type && <span className="text-xs font-semibold text-stone-500">{it.inquiry_type}</span>}
                <span className="ml-auto text-xs text-stone-500">{when(it.created_at)}</span>
              </div>
              <p className="mt-2 font-bold text-stone-900">{it.name}{it.child_or_school && <span className="font-normal text-stone-600"> · {it.child_or_school}</span>}</p>
              <p className="text-sm text-stone-600">
                {it.email && <a className="font-semibold text-brand-green hover:underline" href={`mailto:${it.email}`}>{it.email}</a>}
                {it.email && it.phone && " · "}
                {it.phone && <a className="font-semibold text-brand-green hover:underline" href={`tel:${it.phone}`}>{it.phone}</a>}
              </p>
              {it.message && <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-stone-700">{it.message}</p>}
              <div className="mt-3 flex items-center gap-2">
                {it.handled
                  ? <button className={btnGhost} onClick={() => mark(it, false)}><Undo2 className="h-4 w-4" /> Move back to To do</button>
                  : <button className={btnPrimary} onClick={() => mark(it, true)} data-testid="inbox-done"><Check className="h-4 w-4" /> Mark done</button>}
                <button className={`${btnDanger} ml-auto`} onClick={() => remove(it)} title="Delete"><Trash2 className="h-4 w-4" /></button>
              </div>
            </li>
        ))}
        {shown.length === 0 && <li className="rounded-2xl border border-dashed border-stone-300 p-10 text-center text-sm text-stone-500"><InboxIcon className="mx-auto mb-2 h-6 w-6" />{filter === "open" ? "Nothing waiting. You're all caught up." : "Nothing here."}</li>}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------- Shell ----
export default function Admin() {
  const [user, setUser] = useState(undefined); // undefined = checking, false = locked, { database } = open
  const [tab, setTab] = useState("inbox");
  const [openCount, setOpenCount] = useState(0);

  useEffect(() => {
    document.title = "Staff | Cater Tots";
    // Keep the staff pages out of search results.
    const robots = document.createElement("meta"); robots.name = "robots"; robots.content = "noindex, nofollow";
    document.head.appendChild(robots);
    if (!getToken()) { setUser(false); return; }
    api("/admin/me", { auth: true }).then((r) => setUser({ database: r.database !== false })).catch(() => { setToken(""); setUser(false); });
  }, []);

  if (user === undefined) return <div className="grid min-h-screen place-items-center bg-stone-100 text-stone-400">Loading…</div>;
  if (!user) return <Login onDone={setUser} />;

  const tabs = [
    ["inbox", openCount ? `Inbox (${openCount})` : "Inbox"], ["menu", "Menu"], ["news", "News"], ["faq", "FAQ"], ["emergency", "Emergency meal"], ["notice", "Home notice"],
  ];
  const signOut = () => { setToken(""); setUser(false); };

  return (
    <div className="min-h-screen bg-stone-100 text-stone-900" data-testid="admin-shell">
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2.5">
          <img src="/brand/logo.png" alt="" className="h-9 w-auto" />
          <span className="font-black">Website back end</span>
          <a href="/" target="_blank" rel="noopener noreferrer" className={`${btnGhost} ml-auto`}><ExternalLink className="h-4 w-4" /> View site</a>
          <button className={btnGhost} onClick={signOut} data-testid="admin-sign-out"><LogOut className="h-4 w-4" /> Lock</button>
        </div>
      </header>
      <nav className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4" data-testid="admin-tabs">
          {tabs.map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} data-testid={`admin-tab-${k}`} className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-bold ${tab === k ? "border-brand-green text-brand-greenDark" : "border-transparent text-stone-500 hover:text-stone-900"}`}>{l}</button>
          ))}
        </div>
      </nav>
      <main className="mx-auto max-w-5xl px-4 py-6">
        {!user.database && (
          <div className="mb-5" data-testid="no-database-notice">
            <Notice tone="warn"><strong>You're looking around — nothing can be saved yet.</strong> The website isn't connected to a database, so this shows the content built into the site, changes won't save, and the inbox is empty. Add <code className="rounded bg-amber-100 px-1">MONGO_URL</code> in Vercel (Settings → Environment Variables) and redeploy to switch saving on.</Notice>
          </div>
        )}
        {tab === "inbox" && <Inbox onCount={setOpenCount} />}
        {tab === "menu" && <MenuEditor />}
        {tab === "news" && <NewsEditor />}
        {tab === "faq" && <FaqEditor />}
        {tab === "emergency" && <EmergencyEditor />}
        {tab === "notice" && <NoticeEditor />}
      </main>
    </div>
  );
}
