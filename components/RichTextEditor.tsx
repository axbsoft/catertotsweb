// Lightweight rich-text editor for the admin email blast composer. Built on
// TipTap (no canvas, no licensing) and deliberately scoped to email-safe blocks:
// bold/italic, H2/H3, bullet & numbered lists, a divider, links, an image, a CTA
// button, and {firstName} personalization tokens.
//
// onChange emits EMAIL-READY HTML — every block carries inline styles so it
// renders consistently across mail clients. The string drops straight into the
// CaterTots email shell (emailLayout's bodyHtml) on the server. An empty document
// emits '' so the existing "Enter a message." validation keeps working.
import React, { useCallback, useState, useRef } from 'react';
import { useEditor, EditorContent, Node, mergeAttributes } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import Image from '@tiptap/extension-image';
import { auth } from '../lib/firebase';

// --- CTA button: an atomic, inline-styled <a> that survives serialization. -----
const CtaButton = Node.create({
  name: 'ctaButton',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return {
      label: { default: 'Visit CaterTots' },
      href: { default: 'https://catertots.com' },
    };
  },
  parseHTML() { return [{ tag: 'a[data-cta]' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['a', mergeAttributes(
      {
        'data-cta': '',
        href: HTMLAttributes.href,
        style: 'display:inline-block;background:#2F8F4F;color:#fff;text-decoration:none;font-weight:800;font-size:13px;letter-spacing:.05em;text-transform:uppercase;padding:13px 22px;border-radius:14px;margin:6px 0',
      },
    ), HTMLAttributes.label];
  },
});

// --- Serialize TipTap output to email-safe HTML by inlining block styles. ------
// TipTap emits clean, attribute-less tags, so targeted replacement is reliable.
function toEmailHtml(html: string): string {
  return html
    .replace(/<h2>/g, '<h2 style="margin:20px 0 8px;font-size:20px;font-weight:900;color:#292524;letter-spacing:-.01em;line-height:1.3">')
    .replace(/<h3>/g, '<h3 style="margin:18px 0 6px;font-size:16px;font-weight:800;color:#292524;line-height:1.35">')
    .replace(/<p>/g, '<p style="margin:0 0 12px;font-size:15px;color:#57534e;line-height:1.55">')
    .replace(/<ul>/g, '<ul style="margin:0 0 12px;padding-left:22px;font-size:15px;color:#57534e;line-height:1.55">')
    .replace(/<ol>/g, '<ol style="margin:0 0 12px;padding-left:22px;font-size:15px;color:#57534e;line-height:1.55">')
    .replace(/<li>/g, '<li style="margin:0 0 4px">')
    .replace(/<hr>/g, '<hr style="border:none;border-top:1px solid #e7e5e4;margin:20px 0">')
    .replace(/<a /g, '<a style="color:#2F8F4F;text-decoration:underline" ');
}

interface Props {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  // Optional AI assist: when provided, an "AI" button appears in the toolbar. It runs
  // against the editor's CURRENT content and replaces it with the result. 'draft' uses
  // the typed brief; the other modes rewrite what's already in the editor.
  aiRun?: (mode: 'draft' | 'improve' | 'shorten' | 'friendlier' | 'grammar', opts: { current: string; brief: string }) => Promise<{ subject?: string; body: string }>;
  onAiSubject?: (subject: string) => void; // lets a generated draft also set the subject
  onTemplates?: () => void; // when provided, a "Templates" button appears next to AI
}

const iconBtn = 'w-8 h-8 rounded-lg flex items-center justify-center text-sm font-black text-stone-500 hover:bg-stone-100 transition-colors';
const activeBtn = 'w-8 h-8 rounded-lg flex items-center justify-center text-sm font-black bg-brand-green/10 text-brand-green';

const Btn: React.FC<{ active?: boolean; onClick: () => void; title: string; children: React.ReactNode }> = ({ active, onClick, title, children }) => (
  // aria-label mirrors title so icon-only buttons (whose SVGs are aria-hidden) still
  // have a guaranteed accessible name for screen readers.
  <button type="button" title={title} aria-label={title} onMouseDown={e => e.preventDefault()} onClick={onClick} className={active ? activeBtn : iconBtn}>{children}</button>
);

// Inline toolbar icons — stroke uses currentColor so active/inactive coloring just works.
const LinkIcon = (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </svg>
);
const ImageIcon = (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="9" cy="9" r="1.6" />
    <path d="m21 15-3.6-3.6a2 2 0 0 0-2.8 0L5 21" />
  </svg>
);
const ButtonIcon = (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2.5" y="8" width="19" height="8" rx="4" />
    <path d="M8 12h8" />
  </svg>
);

const RichTextEditor: React.FC<Props> = ({ value, onChange, placeholder, aiRun, onAiSubject, onTemplates }) => {
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiBrief, setAiBrief] = useState('');
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiErr, setAiErr] = useState<string | null>(null);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        blockquote: false,
        code: false,
        codeBlock: false,
        strike: false,
      }),
      Link.configure({ openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer' } }),
      Placeholder.configure({ placeholder: placeholder || 'Write your message…' }),
      Image.configure({ HTMLAttributes: { style: 'max-width:100%;height:auto;border-radius:12px;display:block;margin:14px 0' } }),
      CtaButton,
    ],
    content: value || '',
    editorProps: {
      attributes: {
        class: 'ct-rte prose-sm max-w-none min-h-[200px] px-4 py-3 outline-none text-stone-800 leading-relaxed',
      },
    },
    onUpdate: ({ editor }) => {
      // Empty doc → '' so blank submissions are still caught by validation.
      onChange(editor.getText().trim() ? toEmailHtml(editor.getHTML()) : '');
    },
  });

  const setLink = useCallback(() => {
    if (!editor) return;
    const prev = editor.getAttributes('link').href as string | undefined;
    const url = window.prompt('Link URL', prev || 'https://');
    if (url === null) return;
    if (url === '') { editor.chain().focus().extendMarkRange('link').unsetLink().run(); return; }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  }, [editor]);

  const addButton = useCallback(() => {
    if (!editor) return;
    const label = window.prompt('Button text', 'Visit CaterTots');
    if (label === null) return;
    const href = window.prompt('Button link', 'https://catertots.com');
    if (href === null) return;
    editor.chain().focus().insertContent({ type: 'ctaButton', attrs: { label: label || 'Click here', href: href || '#' } }).run();
  }, [editor]);

  const insertToken = useCallback((token: string) => {
    editor?.chain().focus().insertContent(token).run();
  }, [editor]);

  // Image → upload to Firebase Storage (public URL) so mail clients can fetch it.
  // base64-inline images get stripped by most inboxes, so we never embed them.
  const onPickImage = useCallback(async (file: File) => {
    if (!editor || !file) return;
    if (!file.type.startsWith('image/')) { setUploadErr('That file isn’t an image.'); return; }
    if (file.size > 8 * 1024 * 1024) { setUploadErr('Image too large (max 8MB).'); return; }
    setUploadErr(null);
    setUploading(true);
    try {
      const dataUrl: string = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(new Error('read failed'));
        r.readAsDataURL(file);
      });
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/upload/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ folder: 'email_images', dataUrl }),
      });
      const d = await res.json();
      if (!res.ok || !d.url) { setUploadErr(d?.error || 'Upload failed.'); return; }
      editor.chain().focus().setImage({ src: d.url, alt: file.name }).run();
    } catch {
      setUploadErr('Upload failed.');
    } finally {
      setUploading(false);
    }
  }, [editor]);

  // AI assist runs against the editor's CURRENT content (so it edits what's written),
  // then replaces the content with the result.
  const doAi = useCallback(async (mode: 'draft' | 'improve' | 'shorten' | 'friendlier' | 'grammar') => {
    if (!aiRun || !editor) return;
    if (mode === 'draft' && !aiBrief.trim()) { setAiErr('Tell the AI what to write.'); return; }
    const current = editor.getText().trim() ? toEmailHtml(editor.getHTML()) : '';
    if (mode !== 'draft' && !current) { setAiErr('Write a message first, then use AI to polish it.'); return; }
    setAiBusy(mode); setAiErr(null);
    try {
      const res = await aiRun(mode, { current, brief: aiBrief });
      if (res?.body) {
        editor.commands.setContent(res.body);
        onChange(editor.getText().trim() ? toEmailHtml(editor.getHTML()) : '');
      }
      if (res?.subject && onAiSubject) onAiSubject(res.subject);
      setAiOpen(false); setAiBrief('');
    } catch (e: any) { setAiErr(e?.message || 'AI request failed.'); }
    finally { setAiBusy(null); }
  }, [aiRun, editor, aiBrief, onChange, onAiSubject]);

  if (!editor) return null;
  // Is there something written for the "edit my email" actions to work on?
  const aiHasContent = !!editor.getText().trim();

  return (
    <div className="border border-stone-200 rounded-xl bg-white focus-within:ring-2 focus-within:ring-brand-green">
      <div className="flex items-center flex-wrap gap-0.5 px-2 py-1.5 border-b border-stone-100 bg-stone-50 rounded-t-xl">
        <Btn active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()} title="Bold">B</Btn>
        <Btn active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()} title="Italic"><span className="italic font-serif">i</span></Btn>
        <span className="w-px h-5 bg-stone-200 mx-1" />
        <Btn active={editor.isActive('heading', { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} title="Heading">H<sub className="text-[9px]">1</sub></Btn>
        <Btn active={editor.isActive('heading', { level: 3 })} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} title="Subheading">H<sub className="text-[9px]">2</sub></Btn>
        <span className="w-px h-5 bg-stone-200 mx-1" />
        <Btn active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()} title="Bulleted list">•</Btn>
        <Btn active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()} title="Numbered list"><span className="text-[11px]">1.</span></Btn>
        <Btn onClick={() => editor.chain().focus().setHorizontalRule().run()} title="Divider"><span className="text-stone-400">—</span></Btn>
        <span className="w-px h-5 bg-stone-200 mx-1" />
        <Btn active={editor.isActive('link')} onClick={setLink} title="Link">{LinkIcon}</Btn>
        <Btn onClick={() => !uploading && fileInputRef.current?.click()} title="Insert image">
          {uploading ? <span className="inline-block w-3.5 h-3.5 border-2 border-stone-300 border-t-brand-green rounded-full animate-spin" /> : ImageIcon}
        </Btn>
        <Btn onClick={addButton} title="CTA button">{ButtonIcon}</Btn>
        <span className="w-px h-5 bg-stone-200 mx-1" />
        <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => insertToken('{firstName}')} title="Insert recipient's first name" className="px-2 h-8 rounded-lg text-[11px] font-black uppercase tracking-wide text-stone-500 hover:bg-stone-100 transition-colors">+ First name</button>
        <div className="ml-auto flex items-center gap-1">
        {onTemplates && (
          <button type="button" onMouseDown={e => e.preventDefault()} onClick={onTemplates} title="Email templates" className="flex items-center gap-1 px-2.5 h-8 rounded-lg text-[11px] font-black uppercase tracking-wide text-stone-500 hover:bg-stone-100 transition-colors">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" /></svg>
            <span className="hidden sm:inline">Templates</span>
          </button>
        )}
        {aiRun && (
          <div className="relative">
            <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => { setAiOpen(o => !o); setAiErr(null); }} title="AI assist" className={`flex items-center gap-1 px-2.5 h-8 rounded-lg text-[11px] font-black uppercase tracking-wide transition-colors ${aiOpen ? 'bg-brand-green text-white' : 'text-brand-green hover:bg-emerald-50'}`}>
              <span>✨</span> AI
            </button>
            {aiOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setAiOpen(false)} />
                <div className="absolute right-0 top-full mt-2 w-72 max-w-[88vw] bg-white rounded-2xl shadow-xl border border-stone-100 z-30 p-3 space-y-2.5 text-left animate-in fade-in zoom-in-95 origin-top-right">
                  {/* Edit what's already in the editor — these read the email body and rewrite it, ignoring the box below. */}
                  <div>
                    <span className="block text-[11px] font-black uppercase tracking-widest text-stone-400 mb-1.5">Edit your email</span>
                    {aiHasContent ? (
                      <div className="grid grid-cols-2 gap-1.5">
                        {([['shorten', 'Shorten'], ['improve', 'Improve'], ['friendlier', 'Friendlier'], ['grammar', 'Fix grammar']] as const).map(([m, label]) => (
                          <button key={m} type="button" onClick={() => doAi(m)} disabled={!!aiBusy} className="py-2 bg-stone-50 hover:bg-emerald-50 border border-stone-100 hover:border-emerald-200 rounded-lg text-[11px] font-black text-stone-600 transition-colors disabled:opacity-40">{aiBusy === m ? '…' : label}</button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] font-medium text-stone-400 bg-stone-50 rounded-xl px-3 py-2 leading-snug">Write a message first — then <b className="font-black text-stone-500">Shorten</b>, <b className="font-black text-stone-500">Improve</b>, <b className="font-black text-stone-500">Friendlier</b> and <b className="font-black text-stone-500">Fix grammar</b> will rewrite what's in the editor.</p>
                    )}
                  </div>
                  {/* Generate a brand-new email from a one-line brief. */}
                  <div className="pt-2.5 border-t border-stone-100 space-y-2">
                    <span className="block text-[11px] font-black uppercase tracking-widest text-stone-400">Or write a new one</span>
                    <textarea value={aiBrief} onChange={e => setAiBrief(e.target.value)} rows={2} placeholder="What should it say? e.g. 'no lunch this Friday, back Monday'" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 text-sm font-medium text-stone-800 resize-none outline-none focus:ring-2 focus:ring-brand-green" />
                    <button type="button" onClick={() => doAi('draft')} disabled={!!aiBusy} className="w-full py-2.5 bg-brand-green text-white rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-brand-greenDark transition-colors disabled:opacity-40">{aiBusy === 'draft' ? 'Writing…' : '✨ Write draft'}</button>
                  </div>
                  {aiErr && <p className="text-[11px] font-bold text-brand-red">{aiErr}</p>}
                </div>
              </>
            )}
          </div>
        )}
        </div>
      </div>
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onPickImage(f); e.target.value = ''; }} />
      <EditorContent editor={editor} />
      {uploadErr && <p className="px-4 py-2 text-[12px] font-bold text-brand-red border-t border-stone-100">{uploadErr}</p>}
    </div>
  );
};

export default RichTextEditor;
