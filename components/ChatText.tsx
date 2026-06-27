// Renders chat message text with inline CaterTots mascot emoji. Emoji are stored in the
// message as :ct-<id>: tokens (e.g. ":ct-happy:") so they're plain, searchable text that
// renders the same for staff and customers. A message that is ONLY one emoji renders big.
import React from 'react';
import { stickerById } from '../lib/mascotStickers';

const TOKEN = /:ct-([a-z]+):/g;

export const ChatText: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  if (!text) return null;

  // Whole message is a single emoji → render large, like other chat apps.
  const solo = text.trim().match(/^:ct-([a-z]+):$/);
  if (solo) {
    const s = stickerById(solo[1]);
    if (s) return <img src={s.src} alt={solo[1]} style={{ width: 80, height: 80, objectFit: 'contain' }} />;
  }

  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const s = stickerById(m[1]);
    parts.push(s
      ? <img key={m.index} src={s.src} alt={m[1]} style={{ display: 'inline-block', width: 32, height: 32, objectFit: 'contain', verticalAlign: '-10px' }} />
      : m[0]);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));

  return <span className={className}>{parts}</span>;
};

export default ChatText;
