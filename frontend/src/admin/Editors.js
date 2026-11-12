// The four content editors: Menu, News, FAQ and Ordering info.
import React, { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import Markdown from "../components/Markdown";
import { api, mediaUrl } from "../lib/api";
import { SEED_NEWS } from "../lib/content";
import { EMERGENCY_WINDOW } from "../lib/site";
import { ImageInput, Labeled, Notice, SaveBar, btnDanger, btnGhost, btnPrimary, inputCls, moved, useDoc } from "./ui";

const iconBtn = "grid h-8 w-8 place-items-center rounded-lg text-stone-500 hover:bg-stone-200 hover:text-stone-900 disabled:opacity-30";
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// ------------------------------------------------------------------ Menu ----
export function MenuEditor() {
  const doc = useDoc("menu");
  const [cat, setCat] = useState(0);
  const [editing, setEditing] = useState(-1);
  if (!doc.data) return <p className="text-stone-500">{doc.message?.text || "Loading…"}</p>;
  const cats = doc.data.categories;
  const current = cats[Math.min(cat, cats.length - 1)];
  const setCats = (fn) => doc.change((d) => ({ ...d, categories: fn(d.categories) }));
  const setItems = (fn) => setCats((cs) => cs.map((c, i) => (i === cat ? { ...c, items: fn(c.items) } : c)));
  const patchItem = (i, patch) => setItems((items) => items.map((it, k) => (k === i ? { ...it, ...patch } : it)));

  const addCategory = () => {
    const name = window.prompt("Name of the new category (for example: Breakfast)");
    if (!name?.trim()) return;
    const taken = new Set(cats.map((c) => c.id));
    let id = slug(name) || "category"; while (taken.has(id)) id += "-2";
    setCats((cs) => [...cs, { id, name: name.trim(), badge: "", items: [] }]); setCat(cats.length); setEditing(-1);
  };
  const removeCategory = () => {
    if (!window.confirm(`Delete the category “${current.name}” and its ${current.items.length} dishes? This takes effect when you save.`)) return;
    setCats((cs) => cs.filter((_, i) => i !== cat)); setCat(0); setEditing(-1);
  };
  const addDish = () => { setItems((items) => [{ name: "New dish", desc: "", diet: "", img: "", hidden: true }, ...items]); setEditing(0); };

  return (
    <div data-testid="menu-editor">
      <SaveBar doc={doc} what="menu" />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {cats.map((c, i) => (
          <button key={c.id} onClick={() => { setCat(i); setEditing(-1); }} className={`rounded-full px-3.5 py-1.5 text-sm font-bold ${i === cat ? "bg-stone-900 text-white" : "bg-white text-stone-600 ring-1 ring-stone-300 hover:bg-stone-50"}`}>
            {c.name} <span className="opacity-60">{c.items.length}</span>
          </button>
        ))}
        <button onClick={addCategory} className={`${btnGhost} !rounded-full !py-1.5`}><Plus className="h-4 w-4" /> Category</button>
      </div>

      {current && (
        <>
          <div className="mb-4 grid gap-3 rounded-2xl border border-stone-200 bg-white p-4 sm:grid-cols-[1fr_1fr_auto]">
            <Labeled label="Category name"><input className={inputCls} value={current.name} onChange={(e) => setCats((cs) => cs.map((c, i) => (i === cat ? { ...c, name: e.target.value } : c)))} /></Labeled>
            <Labeled label="Tagline under the name"><input className={inputCls} value={current.badge} onChange={(e) => setCats((cs) => cs.map((c, i) => (i === cat ? { ...c, badge: e.target.value } : c)))} /></Labeled>
            <div className="flex items-end gap-2">
              <button className={iconBtn} title="Move category earlier" disabled={cat === 0} onClick={() => { setCats((cs) => moved(cs, cat, -1)); setCat(cat - 1); }}><ArrowUp className="h-4 w-4" /></button>
              <button className={iconBtn} title="Move category later" disabled={cat === cats.length - 1} onClick={() => { setCats((cs) => moved(cs, cat, 1)); setCat(cat + 1); }}><ArrowDown className="h-4 w-4" /></button>
              <button className={btnDanger} onClick={removeCategory}><Trash2 className="h-4 w-4" /> Delete</button>
            </div>
          </div>

          <button className={`${btnPrimary} mb-3`} onClick={addDish} data-testid="add-dish"><Plus className="h-4 w-4" /> Add a dish</button>
          <ul className="space-y-2" data-testid="dish-list">
            {current.items.map((it, i) => (
              <li key={i} className={`rounded-2xl border bg-white ${it.hidden ? "border-dashed border-stone-300 opacity-70" : "border-stone-200"}`}>
                <div className="flex items-center gap-3 p-2.5">
                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-stone-100">{it.img && <img src={mediaUrl(it.img)} alt="" loading="lazy" className="h-full w-full object-cover" />}</div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-stone-900">{it.name}{it.hidden && <span className="ml-2 rounded bg-stone-200 px-1.5 py-0.5 text-[10px] font-black uppercase text-stone-600">Hidden</span>}</p>
                    <p className="truncate text-xs text-stone-500">{[it.diet, it.desc].filter(Boolean).join(" · ") || "No tag or description"}</p>
                  </div>
                  <button className={iconBtn} title="Move up" disabled={i === 0} onClick={() => { setItems((x) => moved(x, i, -1)); setEditing(-1); }}><ArrowUp className="h-4 w-4" /></button>
                  <button className={iconBtn} title="Move down" disabled={i === current.items.length - 1} onClick={() => { setItems((x) => moved(x, i, 1)); setEditing(-1); }}><ArrowDown className="h-4 w-4" /></button>
                  <button className={iconBtn} title={it.hidden ? "Show on the website" : "Hide from the website"} onClick={() => patchItem(i, { hidden: !it.hidden })}>{it.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                  <button className={iconBtn} title="Edit" onClick={() => setEditing(editing === i ? -1 : i)} data-testid="edit-dish"><Pencil className="h-4 w-4" /></button>
                  <button className={`${iconBtn} hover:!text-red-600`} title="Delete" onClick={() => { if (window.confirm(`Delete “${it.name}”?`)) { setItems((x) => x.filter((_, k) => k !== i)); setEditing(-1); } }}><Trash2 className="h-4 w-4" /></button>
                </div>
                {editing === i && (
                  <div className="grid gap-4 border-t border-stone-200 p-4 sm:grid-cols-2" data-testid="dish-form">
                    <Labeled label="Dish name"><input className={inputCls} value={it.name} onChange={(e) => patchItem(i, { name: e.target.value })} data-testid="dish-name" /></Labeled>
                    <Labeled label="Tag on the photo" hint="Short, e.g. Vegetarian, Kid Favorite. Leave empty for none."><input className={inputCls} value={it.diet} onChange={(e) => patchItem(i, { diet: e.target.value })} /></Labeled>
                    <Labeled label="Description" className="sm:col-span-2" hint="Only say what you know is true of the dish — parents rely on it."><textarea rows={2} className={inputCls} value={it.desc} onChange={(e) => patchItem(i, { desc: e.target.value })} /></Labeled>
                    <ImageInput value={it.img} onChange={(url) => patchItem(i, { img: url })} />
                    <label className="flex items-center gap-2 self-end text-sm font-semibold text-stone-700"><input type="checkbox" checked={!it.hidden} onChange={(e) => patchItem(i, { hidden: !e.target.checked })} /> Show this dish on the website</label>
                  </div>
                )}
              </li>
            ))}
            {current.items.length === 0 && <li className="rounded-2xl border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500">No dishes in this category yet.</li>}
          </ul>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ News ----
const blankPost = () => ({ title: "", slug: "", excerpt: "", body: "", cover: "", date: new Date().toISOString().slice(0, 10), published: false });

export function NewsEditor() {
  const [state, setState] = useState(null);   // { started, posts }
  const [post, setPost] = useState(null);     // the one being edited
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = useCallback(async () => {
    try { setState(await api("/admin/posts", { auth: true })); }
    catch (e) {
      // No database yet: show the screen as it is before any post has been saved.
      if (e.status === 503) setState({ started: false, posts: [] }); else setMsg({ tone: "error", text: e.message });
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (fn, okText) => {
    setBusy(true); setMsg(null);
    try { await fn(); if (okText) setMsg({ tone: "ok", text: okText }); await load(); return true; }
    catch (e) { setMsg({ tone: "error", text: e.message }); return false; }
    finally { setBusy(false); }
  };
  const save = () => run(async () => {
    const body = { title: post.title, slug: post.slug, excerpt: post.excerpt, body: post.body, cover: post.cover, date: post.date, published: post.published };
    if (post.id) await api(`/admin/posts/${post.id}`, { method: "PUT", auth: true, body });
    else await api("/admin/posts", { method: "POST", auth: true, body });
    setPost(null);
  }, post.published ? "Saved and published." : "Saved as a draft — it isn't on the website yet.");
  const remove = (p) => window.confirm(`Delete “${p.title}”? This cannot be undone.`) && run(() => api(`/admin/posts/${p.id}`, { method: "DELETE", auth: true }), "Deleted.");
  const importOld = () => run(() => api("/admin/posts/import", { method: "POST", auth: true, body: { posts: SEED_NEWS.map(({ slug: s, title, excerpt, body, cover, date, published }) => ({ slug: s, title, excerpt, body, cover, date, published })) } }), "Imported. You can now edit or delete each post.");

  if (!state) return <p className="text-stone-500">{msg?.text || "Loading…"}</p>;

  if (post) {
    return (
      <div data-testid="post-form">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h2 className="flex-1 text-lg font-black text-stone-900">{post.id ? "Edit post" : "New post"}</h2>
          <button className={btnGhost} onClick={() => setPreview((v) => !v)}>{preview ? "Back to editing" : "Preview"}</button>
          <button className={btnGhost} onClick={() => { setPost(null); setMsg(null); }} disabled={busy}>Cancel</button>
          <button className={btnPrimary} onClick={save} disabled={busy || !post.title.trim()} data-testid="post-save">{busy ? "Saving…" : "Save"}</button>
        </div>
        {msg && <div className="mb-4"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
        {preview ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 sm:p-10">
            <h1 className="font-display text-3xl font-black text-stone-900">{post.title || "Untitled"}</h1>
            {post.cover && <img src={mediaUrl(post.cover)} alt="" className="mt-6 max-h-96 w-full rounded-3xl object-cover" />}
            <Markdown>{post.body}</Markdown>
          </div>
        ) : (
          <div className="grid gap-4 rounded-2xl border border-stone-200 bg-white p-5 sm:grid-cols-2">
            <Labeled label="Title" className="sm:col-span-2"><input className={inputCls} value={post.title} onChange={(e) => setPost({ ...post, title: e.target.value })} data-testid="post-title" /></Labeled>
            <Labeled label="Date"><input type="date" className={inputCls} value={post.date} onChange={(e) => setPost({ ...post, date: e.target.value })} /></Labeled>
            <label className="flex items-center gap-2 self-end pb-2 text-sm font-semibold text-stone-700"><input type="checkbox" checked={post.published} onChange={(e) => setPost({ ...post, published: e.target.checked })} data-testid="post-published" /> Published (visible on the website)</label>
            <Labeled label="Summary" className="sm:col-span-2" hint="One or two sentences shown on the news page."><textarea rows={2} className={inputCls} value={post.excerpt} onChange={(e) => setPost({ ...post, excerpt: e.target.value })} /></Labeled>
            <div className="sm:col-span-2"><ImageInput label="Cover photo" value={post.cover} onChange={(url) => setPost({ ...post, cover: url })} /></div>
            <Labeled label="Text" className="sm:col-span-2" hint="Leave a blank line between paragraphs. **bold**, *italic*, ## Heading, - list item, [link text](https://address).">
              <textarea rows={16} className={`${inputCls} font-mono`} value={post.body} onChange={(e) => setPost({ ...post, body: e.target.value })} data-testid="post-body" />
            </Labeled>
          </div>
        )}
      </div>
    );
  }

  return (
    <div data-testid="news-editor">
      <div className="mb-4 flex items-center gap-3">
        <h2 className="flex-1 text-lg font-black text-stone-900">News &amp; announcements</h2>
        <button className={btnPrimary} onClick={() => { setPost(blankPost()); setPreview(false); setMsg(null); }} data-testid="new-post"><Plus className="h-4 w-4" /> New post</button>
      </div>
      {msg && <div className="mb-4"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
      {!state.started && (
        <div className="mb-4"><Notice tone="info">
          The website is showing {SEED_NEWS.length} posts carried over from the old site. They aren't editable until you bring them in here.
          <button className={`${btnGhost} ml-3 !py-1`} onClick={importOld} disabled={busy} data-testid="import-posts">Import them</button>
        </Notice></div>
      )}
      <ul className="space-y-2">
        {state.posts.map((p) => (
          <li key={p.id} className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3">
            <div className="h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-stone-100">{p.cover && <img src={mediaUrl(p.cover)} alt="" className="h-full w-full object-cover" />}</div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold text-stone-900">{p.title}</p>
              <p className="text-xs text-stone-500">{p.date} · <span className={p.published ? "font-bold text-emerald-700" : "font-bold text-amber-700"}>{p.published ? "Published" : "Draft"}</span></p>
            </div>
            <button className={btnGhost} onClick={() => { setPost(p); setPreview(false); setMsg(null); }}><Pencil className="h-4 w-4" /> Edit</button>
            <button className={btnDanger} onClick={() => remove(p)} disabled={busy}><Trash2 className="h-4 w-4" /></button>
          </li>
        ))}
        {state.posts.length === 0 && <li className="rounded-2xl border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500">{state.started ? "No posts. The news page is empty." : "No posts saved here yet."}</li>}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------- FAQ ----
export function FaqEditor() {
  const doc = useDoc("faqs");
  const [aud, setAud] = useState("parent");
  if (!doc.data) return <p className="text-stone-500">{doc.message?.text || "Loading…"}</p>;
  const items = doc.data.items;
  const setItems = (fn) => doc.change((d) => ({ ...d, items: fn(d.items) }));
  const rows = items.map((f, i) => ({ f, i })).filter((r) => r.f.audience === aud);
  // Moving within one audience means swapping with the previous/next row OF THAT
  // audience, wherever it sits in the combined list.
  const swap = (a, b) => setItems((list) => { const next = [...list]; [next[a], next[b]] = [next[b], next[a]]; return next; });

  return (
    <div data-testid="faq-editor">
      <SaveBar doc={doc} what="questions" />
      <div className="mb-4 flex items-center gap-2">
        {[["parent", "For parents"], ["school", "For schools"]].map(([k, l]) => (
          <button key={k} onClick={() => setAud(k)} className={`rounded-full px-3.5 py-1.5 text-sm font-bold ${aud === k ? "bg-stone-900 text-white" : "bg-white text-stone-600 ring-1 ring-stone-300"}`}>{l} <span className="opacity-60">{items.filter((f) => f.audience === k).length}</span></button>
        ))}
        <button className={`${btnPrimary} ml-auto`} onClick={() => setItems((list) => [...list, { audience: aud, q: "New question?", a: "Answer." }])} data-testid="add-faq"><Plus className="h-4 w-4" /> Add a question</button>
      </div>
      <ul className="space-y-3">
        {rows.map((r, n) => (
          <li key={r.i} className="rounded-2xl border border-stone-200 bg-white p-4">
            <div className="flex items-start gap-2">
              <div className="flex-1 space-y-2">
                <input className={`${inputCls} font-bold`} value={r.f.q} aria-label="Question" onChange={(e) => setItems((list) => list.map((f, k) => (k === r.i ? { ...f, q: e.target.value } : f)))} />
                <textarea rows={3} className={inputCls} value={r.f.a} aria-label="Answer" onChange={(e) => setItems((list) => list.map((f, k) => (k === r.i ? { ...f, a: e.target.value } : f)))} />
              </div>
              <div className="flex flex-col">
                <button className={iconBtn} title="Move up" disabled={n === 0} onClick={() => swap(r.i, rows[n - 1].i)}><ArrowUp className="h-4 w-4" /></button>
                <button className={iconBtn} title="Move down" disabled={n === rows.length - 1} onClick={() => swap(r.i, rows[n + 1].i)}><ArrowDown className="h-4 w-4" /></button>
                <button className={`${iconBtn} hover:!text-red-600`} title="Delete" onClick={() => window.confirm("Delete this question?") && setItems((list) => list.filter((_, k) => k !== r.i))}><Trash2 className="h-4 w-4" /></button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ----------------------------------------------------------- Order pages ----
const lines = (text) => text.split("\n").map((s) => s.trim()).filter(Boolean);

export function OrderPagesEditor() {
  const doc = useDoc("order_pages");
  if (!doc.data) return <p className="text-stone-500">{doc.message?.text || "Loading…"}</p>;
  const { emergency: em, family_trays: ft, birthday: bd } = doc.data;
  const set = (section, patch) => doc.change((d) => ({ ...d, [section]: { ...d[section], ...patch } }));
  const num = (v) => (v === "" ? 0 : Number(v));
  const Card = ({ title, on, onToggle, children }) => (
    <section className="rounded-2xl border border-stone-200 bg-white p-5">
      <div className="mb-4 flex items-center gap-3">
        <h2 className="flex-1 text-lg font-black text-stone-900">{title}</h2>
        <label className="flex items-center gap-2 text-sm font-semibold text-stone-700"><input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} /> Show on the website</label>
      </div>
      {children}
    </section>
  );

  return (
    <div className="space-y-5" data-testid="order-pages-editor">
      <Notice tone="info">These are shown on the website for information. Nothing is ordered or paid for here — each one sends parents to the app to order.</Notice>
      <SaveBar doc={doc} what="ordering info" />
      {Card({ title: "Emergency meal (a tab on the Menus page)", on: em.enabled, onToggle: (v) => set("emergency", { enabled: v }), children: (
        <div className="grid gap-4 sm:grid-cols-3">
          <Labeled label="Price per meal ($)"><input type="number" step="0.01" min="0" className={inputCls} value={em.price} onChange={(e) => set("emergency", { price: num(e.target.value) })} data-testid="emergency-price" /></Labeled>
          <Labeled label="This month's vegetarian entrée"><input className={inputCls} value={em.vegetarian_option} onChange={(e) => set("emergency", { vegetarian_option: e.target.value })} /></Labeled>
          <Labeled label="This month's non-vegetarian entrée"><input className={inputCls} value={em.non_vegetarian_option} onChange={(e) => set("emergency", { non_vegetarian_option: e.target.value })} /></Labeled>
          <Labeled label="When it can be ordered" hint="Leave empty to use the usual wording." className="sm:col-span-3"><textarea rows={3} className={inputCls} placeholder={EMERGENCY_WINDOW} value={em.ordering_window || ""} onChange={(e) => set("emergency", { ordering_window: e.target.value })} data-testid="emergency-window-input" /></Labeled>
          <Labeled label="Extra note (optional)" className="sm:col-span-3"><textarea rows={2} className={inputCls} value={em.note} onChange={(e) => set("emergency", { note: e.target.value })} /></Labeled>
        </div>
      ) })}
      {Card({ title: "Family trays", on: ft.enabled, onToggle: (v) => set("family_trays", { enabled: v }), children: (
        <div className="space-y-4">
          <Labeled label="Price per tray ($)" className="max-w-[12rem]"><input type="number" step="0.01" min="0" className={inputCls} value={ft.price} onChange={(e) => set("family_trays", { price: num(e.target.value) })} /></Labeled>
          <div>
            <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-stone-500">This week's menu — one tray option per line</span>
            <div className="grid gap-3 sm:grid-cols-5">
              {ft.days.map((d, i) => (
                <Labeled key={d.day} label={d.day}><textarea rows={4} className={inputCls} value={d.options.join("\n")} onChange={(e) => set("family_trays", { days: ft.days.map((x, k) => (k === i ? { ...x, options: e.target.value.split("\n") } : x)) })} onBlur={(e) => set("family_trays", { days: ft.days.map((x, k) => (k === i ? { ...x, options: lines(e.target.value) } : x)) })} /></Labeled>
              ))}
            </div>
          </div>
          <Labeled label="Extra note on the page (optional)"><textarea rows={2} className={inputCls} value={ft.note} onChange={(e) => set("family_trays", { note: e.target.value })} /></Labeled>
        </div>
      ) })}
      {Card({ title: "Birthday treats", on: bd.enabled, onToggle: (v) => set("birthday", { enabled: v }), children: (
        <div className="space-y-4">
          <Labeled label="Schools that have opted in — one per line"><textarea rows={4} className={inputCls} value={bd.schools.join("\n")} onChange={(e) => set("birthday", { schools: e.target.value.split("\n") })} onBlur={(e) => set("birthday", { schools: lines(e.target.value) })} /></Labeled>
          <div>
            <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-stone-500">Treats</span>
            <div className="space-y-2">
              {bd.products.map((p, i) => {
                const patch = (x) => set("birthday", { products: bd.products.map((q, k) => (k === i ? { ...q, ...x } : q)) });
                return (
                  <div key={i} className="grid items-center gap-2 rounded-xl border border-stone-200 p-2 sm:grid-cols-[2fr_6rem_2fr_2fr_auto_auto]">
                    <input className={inputCls} aria-label="Treat name" value={p.name} onChange={(e) => patch({ name: e.target.value })} />
                    <input className={inputCls} aria-label="Price" type="number" step="0.01" min="0" value={p.price} onChange={(e) => patch({ price: num(e.target.value) })} />
                    <input className={inputCls} aria-label="Flavors, comma separated" placeholder="Flavors, comma separated" value={p.flavors.join(", ")} onChange={(e) => patch({ flavors: e.target.value.split(",").map((s) => s.trimStart()) })} onBlur={(e) => patch({ flavors: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} />
                    <input className={inputCls} aria-label="Note" placeholder="Note, e.g. Gluten free" value={p.note} onChange={(e) => patch({ note: e.target.value })} />
                    <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-stone-700"><input type="checkbox" checked={p.available} onChange={(e) => patch({ available: e.target.checked })} /> Available</label>
                    <button className={`${iconBtn} hover:!text-red-600`} title="Delete" onClick={() => set("birthday", { products: bd.products.filter((_, k) => k !== i) })}><Trash2 className="h-4 w-4" /></button>
                  </div>
                );
              })}
            </div>
            <button className={`${btnGhost} mt-2`} onClick={() => set("birthday", { products: [...bd.products, { name: "New treat", price: 0, note: "", flavors: [], available: false }] })}><Plus className="h-4 w-4" /> Add a treat</button>
          </div>
          <Labeled label="Extra note on the page (optional)"><textarea rows={2} className={inputCls} value={bd.note} onChange={(e) => set("birthday", { note: e.target.value })} /></Labeled>
        </div>
      ) })}
    </div>
  );
}
