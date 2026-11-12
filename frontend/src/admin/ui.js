// Small building blocks shared by the staff screens.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Upload, X } from "lucide-react";
import { api, mediaUrl } from "../lib/api";
import { BUILT_IN } from "../lib/content";

export const inputCls = "w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-brand-green focus:ring-2 focus:ring-brand-green/20";
export const btn = "inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50";
export const btnPrimary = `${btn} bg-brand-green text-white hover:bg-brand-greenDark`;
export const btnGhost = `${btn} border border-stone-300 bg-white text-stone-700 hover:bg-stone-50`;
export const btnDanger = `${btn} border border-red-200 bg-white text-red-600 hover:bg-red-50`;

export function Labeled({ label, hint, children, className = "" }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-stone-500">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

export function Notice({ tone = "info", children }) {
  const tones = { info: "border-sky-200 bg-sky-50 text-sky-900", warn: "border-amber-200 bg-amber-50 text-amber-900", error: "border-red-200 bg-red-50 text-red-800", ok: "border-emerald-200 bg-emerald-50 text-emerald-900" };
  return <div className={`rounded-xl border px-4 py-3 text-sm ${tones[tone]}`} role={tone === "error" ? "alert" : "status"}>{children}</div>;
}

// One of the whole-document sections (menu, FAQs, emergency meal, home notice): load it,
// edit a local copy, save it back. `version` is what the server last gave us; the
// server refuses a save made against an older version, so two people editing at
// once can't silently overwrite each other.
export function useDoc(key) {
  const [data, setData] = useState(null);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null); // { tone, text }

  const load = useCallback(async () => {
    setMessage(null);
    try {
      const r = await api(`/content/${key}`);
      setData(r.data); setVersion(r.version);
    } catch (e) {
      // 404: nothing saved yet. 503: no database yet. Either way, show what the
      // website is showing -- its built-in content.
      if (e.status === 404 || e.status === 503) { setData(JSON.parse(JSON.stringify(BUILT_IN[key]))); setVersion(0); }
      else setMessage({ tone: "error", text: e.message });
    }
    setDirty(false);
  }, [key]);
  useEffect(() => { load(); }, [load]);

  // Warn before closing the tab with unsaved edits.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const change = (updater) => { setData((d) => (typeof updater === "function" ? updater(d) : updater)); setDirty(true); setMessage(null); };
  const save = async () => {
    setSaving(true); setMessage(null);
    try {
      const r = await api(`/admin/content/${key}`, { method: "PUT", auth: true, body: { data, version } });
      setData(r.data); setVersion(r.version); setDirty(false);
      setMessage({ tone: "ok", text: "Saved. The website now shows your changes." });
    } catch (e) {
      setMessage({ tone: "error", text: e.message });
    }
    setSaving(false);
  };
  return { data, version, dirty, saving, message, change, save, reload: load };
}

export function SaveBar({ doc, what }) {
  return (
    <div className="sticky top-[57px] z-20 -mx-4 mb-5 flex flex-wrap items-center gap-3 border-b border-stone-200 bg-stone-100/95 px-4 py-3 backdrop-blur" data-testid="save-bar">
      <div className="min-w-0 flex-1 text-sm">
        {doc.message ? <span className={doc.message.tone === "error" ? "font-semibold text-red-700" : "font-semibold text-emerald-700"} role="status">{doc.message.text}</span>
          : doc.dirty ? <span className="font-semibold text-amber-700">You have unsaved changes.</span>
          : doc.version === 0 ? <span className="text-stone-600">This is the {what} built into the website. Nothing is saved yet — make a change and save to take it over.</span>
          : <span className="text-stone-500">All changes saved.</span>}
      </div>
      {doc.dirty && <button className={btnGhost} onClick={doc.reload} disabled={doc.saving}>Discard</button>}
      <button className={btnPrimary} onClick={doc.save} disabled={!doc.dirty || doc.saving} data-testid="save-button">
        {doc.saving ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving…</> : "Save changes"}
      </button>
    </div>
  );
}

// Shrink a photo in the browser before sending it: phone photos are often 5–10 MB,
// more than the host accepts in one request, and far more than a web page needs.
function shrink(file, maxSide = 1600) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      // PNG keeps transparency (logos, cut-outs); everything else goes as JPEG.
      resolve(canvas.toDataURL(file.type === "image/png" ? "image/png" : "image/jpeg", 0.9));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file isn't an image we can read. Try a JPG or PNG.")); };
    img.src = url;
  });
}

export function ImageInput({ value, onChange, label = "Photo" }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true); setError("");
    try {
      const data_url = await shrink(file);
      const r = await api("/admin/media", { method: "POST", auth: true, body: { data_url, name: file.name } });
      onChange(r.url);
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  return (
    <div>
      <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-stone-500">{label}</span>
      <div className="flex items-center gap-3">
        <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl border border-stone-300 bg-stone-100 text-xs text-stone-400">
          {value ? <img src={mediaUrl(value)} alt="" className="h-full w-full object-cover" /> : "No photo"}
        </div>
        <div className="space-y-1.5">
          <input ref={ref} type="file" accept="image/*" className="hidden" onChange={pick} data-testid="image-file-input" />
          <button type="button" className={btnGhost} onClick={() => ref.current?.click()} disabled={busy}>
            {busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Uploading…</> : <><Upload className="h-4 w-4" /> {value ? "Replace photo" : "Upload photo"}</>}
          </button>
          {value && !busy && <button type="button" className="ml-2 inline-flex items-center gap-1 text-xs font-bold text-stone-500 hover:text-red-600" onClick={() => onChange("")}><X className="h-3.5 w-3.5" /> Remove</button>}
          {error && <p className="text-xs font-semibold text-red-600" role="alert">{error}</p>}
        </div>
      </div>
    </div>
  );
}

// Move item `i` of `list` by `delta` places; returns a new list.
export const moved = (list, i, delta) => {
  const j = i + delta;
  if (j < 0 || j >= list.length) return list;
  const next = [...list]; [next[i], next[j]] = [next[j], next[i]];
  return next;
};
