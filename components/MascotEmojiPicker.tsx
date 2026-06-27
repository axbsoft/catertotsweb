// Popover grid of CaterTots mascot emoji for the chat composer. onPick gets the emoji id;
// the caller inserts a :ct-<id>: token into the message text.
import React from 'react';
import { MASCOT_STICKERS } from '../lib/mascotStickers';

export const MascotEmojiPicker: React.FC<{ onPick: (id: string) => void; onClose: () => void }> = ({ onPick, onClose }) => (
  <>
    {/* click-away */}
    <div className="fixed inset-0 z-40" onClick={onClose} />
    <div className="absolute bottom-full mb-2 left-0 z-50 bg-white dark:bg-stone-700 rounded-2xl shadow-2xl border border-stone-100 dark:border-stone-600 p-2 w-[260px]">
      <p className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1.5 pt-1 pb-2">CaterTots emoji</p>
      <div className="grid grid-cols-5 gap-1 max-h-56 overflow-y-auto">
        {MASCOT_STICKERS.map(s => (
          <button key={s.id} type="button" title={s.label} onClick={() => onPick(s.id)}
            className="p-1 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-600 transition-colors">
            <img src={s.src} alt={s.label} className="w-9 h-9 object-contain" />
          </button>
        ))}
      </div>
    </div>
  </>
);

export default MascotEmojiPicker;
