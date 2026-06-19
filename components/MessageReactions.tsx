import React, { useState } from 'react';
import { QUICK_REACTIONS } from '../services/chatService';

// Emoji reactions for a single chat message. Shows existing reaction chips (with
// counts, highlighted if I reacted) and a hover "react" button that opens a quick
// emoji picker. Used by both the customer chat and the staff inbox.
const MessageReactions: React.FC<{
  reactions?: Record<string, string[]>;
  myId: string;
  align: 'left' | 'right';
  onToggle: (emoji: string, has: boolean) => void;
}> = ({ reactions, myId, align, onToggle }) => {
  const [picker, setPicker] = useState(false);
  const entries = (Object.entries(reactions || {}) as [string, string[]][]).filter(([, uids]) => (uids || []).length > 0);
  if (entries.length === 0 && !picker) {
    // Just the hover trigger (no chips yet).
    return (
      <div className={`relative flex ${align === 'right' ? 'justify-end' : 'justify-start'}`}>
        <button onClick={() => setPicker(true)} aria-label="React" className="opacity-0 group-hover:opacity-100 w-6 h-6 rounded-full text-stone-300 hover:text-stone-500 hover:bg-stone-100 flex items-center justify-center transition">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
        </button>
      </div>
    );
  }
  return (
    <div className={`relative flex items-center gap-1 flex-wrap ${align === 'right' ? 'justify-end' : 'justify-start'}`}>
      {entries.map(([emoji, uids]) => {
        const has = uids.includes(myId);
        return (
          <button key={emoji} onClick={() => onToggle(emoji, has)} className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold border transition-colors ${has ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-white border-stone-200 text-stone-500 hover:bg-stone-50'}`}>
            {emoji} {uids.length}
          </button>
        );
      })}
      <button onClick={() => setPicker(p => !p)} aria-label="React" className="opacity-0 group-hover:opacity-100 w-6 h-6 rounded-full text-stone-300 hover:text-stone-500 hover:bg-stone-100 flex items-center justify-center transition">
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
      </button>
      {picker && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setPicker(false)} />
          <div className={`absolute bottom-full mb-1 ${align === 'right' ? 'right-0' : 'left-0'} bg-white rounded-full shadow-lg border border-stone-100 px-1.5 py-1 flex gap-0.5 z-40 animate-in fade-in zoom-in-95`}>
            {QUICK_REACTIONS.map(e => (
              <button key={e} onClick={() => { onToggle(e, (reactions?.[e] || []).includes(myId)); setPicker(false); }} className="w-7 h-7 rounded-full hover:bg-stone-100 text-base flex items-center justify-center">{e}</button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default MessageReactions;
