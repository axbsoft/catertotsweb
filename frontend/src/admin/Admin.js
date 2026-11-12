// The staff back end, at /admin. Loaded only when someone opens it.
import React, { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Inbox as InboxIcon, LogOut, Trash2, Undo2 } from "lucide-react";
import { api, getToken, setToken } from "../lib/api";
import { money } from "../lib/site";
import { FaqEditor, MenuEditor, NewsEditor, OrderPagesEditor } from "./Editors";
import { Labeled, Notice, btnDanger, btnGhost, btnPrimary, inputCls } from "./ui";

const KIND = {
  contact: { label: "Message", cls: "bg-sky-100 text-sky-800" },
  emergency: { label: "Emergency lunch", cls: "bg-red-100 text-red-800" },
  family_tray: { label: "Family trays", cls: "bg-amber-100 text-amber-800" },
  birthday: { label: "Birthday treat", cls: "bg-fuchsia-100 text-fuchsia-800" },
};
const when = (isoStr) => (isoStr ? new Date(isoStr).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

// ----------------------------------------------------------------- Sign in ----
function Login({ onDone }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const r = await api("/admin/login", { method: "POST", body: { email, password } });
      setToken(r.token); onDone(r.user);
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  return (
    <div className="grid min-h-screen place-items-center bg-stone-100 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-3xl border border-stone-200 bg-white p-8 shadow-sm" data-testid="admin-login">
        <img src="/brand/logo.png" alt="Cater Tots" className="mx-auto h-16 w-auto" />
        <h1 className="text-center text-xl font-black text-stone-900">Staff sign in</h1>
        {error && <Notice tone="error">{error}</Notice>}
        <Labeled label="Email"><input type="email" required autoComplete="username" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} data-testid="admin-email" /></Labeled>
        <Labeled label="Password"><input type="password" required autoComplete="current-password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} data-testid="admin-password" /></Labeled>
        <button className={`${btnPrimary} w-full`} disabled={busy} data-testid="admin-login-submit">{busy ? "Signing in…" : "Sign in"}</button>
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
    catch (e) { setError(e.message); }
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
      <div className="mb-4"><Notice tone="warn">New messages and order requests appear here only — nobody is emailed or texted. Check this page through the day, especially for emergency lunches.</Notice></div>
      <ul className="space-y-3">
        {shown.map((it) => {
          const kind = KIND[it.kind] || KIND.contact;
          const isOrder = it.kind !== "contact";
          return (
            <li key={it.id} className={`rounded-2xl border bg-white p-4 ${it.handled ? "border-stone-200 opacity-70" : "border-stone-300"}`} data-testid="inbox-item">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-black uppercase tracking-wide ${kind.cls}`}>{kind.label}</span>
                {!isOrder && it.inquiry_type && <span className="text-xs font-semibold text-stone-500">{it.inquiry_type}</span>}
                <span className="ml-auto text-xs text-stone-500">{when(it.created_at)}</span>
              </div>
              <p className="mt-2 font-bold text-stone-900">{it.name}{(it.school || it.child_or_school) && <span className="font-normal text-stone-600"> · {it.school || it.child_or_school}</span>}</p>
              <p className="text-sm text-stone-600">
                {it.email && <a className="font-semibold text-brand-green hover:underline" href={`mailto:${it.email}`}>{it.email}</a>}
                {it.email && it.phone && " · "}
                {it.phone && <a className="font-semibold text-brand-green hover:underline" href={`tel:${it.phone}`}>{it.phone}</a>}
              </p>
              {isOrder && (
                <dl className="mt-3 grid gap-x-6 gap-y-1 rounded-xl bg-stone-50 p-3 text-sm sm:grid-cols-2">
                  {Object.entries(it.details || {}).map(([k, v]) => (<div key={k} className="flex justify-between gap-3"><dt className="text-stone-500">{k}</dt><dd className="text-right font-semibold text-stone-900">{v}</dd></div>))}
                  {it.estimated_total > 0 && <div className="flex justify-between gap-3 sm:col-span-2 sm:border-t sm:border-stone-200 sm:pt-1"><dt className="text-stone-500">Estimated total — not paid</dt><dd className="font-black text-stone-900">{money(it.estimated_total)}</dd></div>}
                </dl>
              )}
              {(it.message || it.notes) && <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-stone-700">{it.message || it.notes}</p>}
              <div className="mt-3 flex items-center gap-2">
                {it.handled
                  ? <button className={btnGhost} onClick={() => mark(it, false)}><Undo2 className="h-4 w-4" /> Move back to To do</button>
                  : <button className={btnPrimary} onClick={() => mark(it, true)} data-testid="inbox-done"><Check className="h-4 w-4" /> Mark done</button>}
                {it.handled && it.handled_by && <span className="text-xs text-stone-500">Done by {it.handled_by}</span>}
                <button className={`${btnDanger} ml-auto`} onClick={() => remove(it)} title="Delete"><Trash2 className="h-4 w-4" /></button>
              </div>
            </li>
          );
        })}
        {shown.length === 0 && <li className="rounded-2xl border border-dashed border-stone-300 p-10 text-center text-sm text-stone-500"><InboxIcon className="mx-auto mb-2 h-6 w-6" />{filter === "open" ? "Nothing waiting. You're all caught up." : "Nothing here."}</li>}
      </ul>
    </div>
  );
}

// ------------------------------------------------------- Staff and account ----
function Staff({ me }) {
  const [users, setUsers] = useState(null);
  const [form, setForm] = useState({ email: "", name: "", role: "editor", password: "" });
  const [msg, setMsg] = useState(null);
  const load = useCallback(async () => { try { setUsers(await api("/admin/users", { auth: true })); } catch (e) { setMsg({ tone: "error", text: e.message }); } }, []);
  useEffect(() => { load(); }, [load]);
  const add = async (e) => {
    e.preventDefault(); setMsg(null);
    try { await api("/admin/users", { method: "POST", auth: true, body: form }); setForm({ email: "", name: "", role: "editor", password: "" }); setMsg({ tone: "ok", text: "Account created. Give them the email and password you chose; they can change the password after signing in." }); load(); }
    catch (err) { setMsg({ tone: "error", text: err.message }); }
  };
  const remove = async (u) => { if (!window.confirm(`Remove ${u.email}? They will be signed out straight away.`)) return; try { await api(`/admin/users/${u.id}`, { method: "DELETE", auth: true }); load(); } catch (e) { setMsg({ tone: "error", text: e.message }); } };
  return (
    <div className="space-y-5" data-testid="staff-admin">
      <h2 className="text-lg font-black text-stone-900">Staff accounts</h2>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <ul className="space-y-2">
        {(users || []).map((u) => (
          <li key={u.id} className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3">
            <div className="min-w-0 flex-1"><p className="truncate font-bold text-stone-900">{u.name || u.email}</p><p className="truncate text-xs text-stone-500">{u.email} · {u.role === "admin" ? "Administrator" : "Editor"}</p></div>
            {u.id === me.id ? <span className="text-xs font-bold text-stone-400">You</span> : <button className={btnDanger} onClick={() => remove(u)}><Trash2 className="h-4 w-4" /> Remove</button>}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="grid gap-3 rounded-2xl border border-stone-200 bg-white p-5 sm:grid-cols-2">
        <h3 className="font-black text-stone-900 sm:col-span-2">Add a staff member</h3>
        <Labeled label="Name"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Labeled>
        <Labeled label="Email"><input type="email" required className={inputCls} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Labeled>
        <Labeled label="Role" hint="Editors change content and work the inbox. Administrators can also add and remove staff."><select className={inputCls} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}><option value="editor">Editor</option><option value="admin">Administrator</option></select></Labeled>
        <Labeled label="Starting password" hint="At least 10 characters."><input type="text" required minLength={10} className={inputCls} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="off" /></Labeled>
        <div className="sm:col-span-2"><button className={btnPrimary}>Create account</button></div>
      </form>
    </div>
  );
}

function Account() {
  const [f, setF] = useState({ current: "", new: "" });
  const [msg, setMsg] = useState(null);
  const submit = async (e) => {
    e.preventDefault(); setMsg(null);
    try { await api("/admin/password", { method: "POST", auth: true, body: f }); setF({ current: "", new: "" }); setMsg({ tone: "ok", text: "Password changed." }); }
    catch (err) { setMsg({ tone: "error", text: err.message }); }
  };
  return (
    <form onSubmit={submit} className="max-w-md space-y-4 rounded-2xl border border-stone-200 bg-white p-5">
      <h2 className="text-lg font-black text-stone-900">Change your password</h2>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Labeled label="Current password"><input type="password" required autoComplete="current-password" className={inputCls} value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Labeled>
      <Labeled label="New password" hint="At least 10 characters."><input type="password" required minLength={10} autoComplete="new-password" className={inputCls} value={f.new} onChange={(e) => setF({ ...f, new: e.target.value })} /></Labeled>
      <button className={btnPrimary}>Change password</button>
    </form>
  );
}

// ------------------------------------------------------------------- Shell ----
export default function Admin() {
  const [user, setUser] = useState(undefined); // undefined = checking, null = signed out
  const [tab, setTab] = useState("inbox");
  const [openCount, setOpenCount] = useState(0);

  useEffect(() => {
    document.title = "Staff | Cater Tots";
    // Keep the staff pages out of search results.
    const robots = document.createElement("meta"); robots.name = "robots"; robots.content = "noindex, nofollow";
    document.head.appendChild(robots);
    if (!getToken()) { setUser(null); return; }
    api("/admin/me", { auth: true }).then(setUser).catch(() => { setToken(""); setUser(null); });
  }, []);

  if (user === undefined) return <div className="grid min-h-screen place-items-center bg-stone-100 text-stone-400">Loading…</div>;
  if (!user) return <Login onDone={setUser} />;

  const tabs = [
    ["inbox", openCount ? `Inbox (${openCount})` : "Inbox"], ["menu", "Menu"], ["news", "News"], ["faq", "FAQ"], ["orders", "Order pages"],
    ...(user.role === "admin" ? [["staff", "Staff"]] : []), ["account", "My account"],
  ];
  const signOut = () => { setToken(""); setUser(null); };

  return (
    <div className="min-h-screen bg-stone-100 text-stone-900" data-testid="admin-shell">
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2.5">
          <img src="/brand/logo.png" alt="" className="h-9 w-auto" />
          <span className="font-black">Website back end</span>
          <span className="ml-auto hidden text-xs text-stone-500 sm:block">{user.email}</span>
          <a href="/" target="_blank" rel="noopener noreferrer" className={btnGhost}><ExternalLink className="h-4 w-4" /> View site</a>
          <button className={btnGhost} onClick={signOut} data-testid="admin-sign-out"><LogOut className="h-4 w-4" /> Sign out</button>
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
        {tab === "inbox" && <Inbox onCount={setOpenCount} />}
        {tab === "menu" && <MenuEditor />}
        {tab === "news" && <NewsEditor />}
        {tab === "faq" && <FaqEditor />}
        {tab === "orders" && <OrderPagesEditor />}
        {tab === "staff" && user.role === "admin" && <Staff me={user} />}
        {tab === "account" && <Account />}
      </main>
    </div>
  );
}
