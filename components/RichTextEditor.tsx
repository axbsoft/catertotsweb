// Lightweight rich-text editor for the admin email blast composer. Built on
// TipTap (no canvas, no licensing) and deliberately scoped to email-safe blocks:
// bold/italic, H2/H3, bullet & numbered lists, a divider, links, a CTA button,
// and {firstName} personalization tokens.
//
// onChange emits EMAIL-READY HTML — every block carries inline styles so it
// renders consistently across mail clients. The string drops straight into the
// CaterTots email shell (emailLayout's bodyHtml) on the server. An empty document
// emits '' so the existing "Enter a message." validation keeps working.
import React, { useCallback } from 'react';
import { useEditor, EditorContent, Editor, Node, mergeAttributes } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';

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
}

const iconBtn = 'w-8 h-8 rounded-lg flex items-center justify-center text-sm font-black text-stone-500 hover:bg-stone-100 transition-colors';
const activeBtn = 'w-8 h-8 rounded-lg flex items-center justify-center text-sm font-black bg-brand-green/10 text-brand-green';

const Btn: React.FC<{ active?: boolean; onClick: () => void; title: string; children: React.ReactNode }> = ({ active, onClick, title, children }) => (
  <button type="button" title={title} onMouseDown={e => e.preventDefault()} onClick={onClick} className={active ? activeBtn : iconBtn}>{children}</button>
);

const RichTextEditor: React.FC<Props> = ({ value, onChange, placeholder }) => {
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

  if (!editor) return null;

  return (
    <div className="border border-stone-200 rounded-xl bg-white overflow-hidden focus-within:ring-2 focus-within:ring-brand-green">
      <div className="flex items-center flex-wrap gap-0.5 px-2 py-1.5 border-b border-stone-100 bg-stone-50">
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
        <Btn active={editor.isActive('link')} onClick={setLink} title="Link"><span className="text-[13px]">🔗</span></Btn>
        <Btn onClick={addButton} title="CTA button"><span className="text-[12px]">▭</span></Btn>
        <span className="w-px h-5 bg-stone-200 mx-1" />
        <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => insertToken('{firstName}')} title="Insert recipient's first name" className="px-2 h-8 rounded-lg text-[11px] font-black uppercase tracking-wide text-stone-500 hover:bg-stone-100 transition-colors">+ First name</button>
      </div>
      <EditorContent editor={editor} />
    </div>
  );
};

export default RichTextEditor;
