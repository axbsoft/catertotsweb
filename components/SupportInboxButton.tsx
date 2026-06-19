import React, { useEffect, useState } from 'react';
import { Role } from '../types';
import { subscribeAllConversations, hasUnreadForStaff } from '../services/chatService';

// Staff/admin header bubble: a live count of conversations with an unread customer
// message. Clicking it jumps to the Support inbox. (Customers get the SupportChat
// bubble instead; the two are mutually exclusive by role.)
const SupportInboxButton: React.FC<{ userRole: Role; onOpen: () => void }> = ({ userRole, onOpen }) => {
  const [count, setCount] = useState(0);
  const enabled = userRole === Role.ADMIN || userRole === Role.SUPER_ADMIN || userRole === Role.STAFF;

  useEffect(() => {
    if (!enabled) return;
    const unsub = subscribeAllConversations(list => setCount(list.filter(hasUnreadForStaff).length));
    return () => unsub();
  }, [enabled]);

  if (!enabled) return null;

  return (
    <button
      onClick={onOpen}
      title="Support inbox"
      aria-label="Support inbox"
      className="relative w-11 h-11 rounded-2xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-700 dark:hover:bg-stone-600 text-stone-600 dark:text-stone-200 flex items-center justify-center transition-colors"
    >
      <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.86 9.86 0 01-4-.84L3 20l1.05-3.15A7.6 7.6 0 013 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
      </svg>
      {count > 0 && (
        <span className="absolute -top-1 -right-1 bg-brand-red text-white text-[9px] font-black min-w-[20px] h-5 px-1 flex items-center justify-center rounded-full border-2 border-white dark:border-stone-800 shadow-sm">{count > 9 ? '9+' : count}</span>
      )}
    </button>
  );
};

export default SupportInboxButton;
