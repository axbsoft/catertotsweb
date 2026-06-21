import React, { useEffect, useState } from 'react';

// A small sun/moon button that flips the app between light and dark. Dark mode is the
// `dark` class on <html> (Tailwind's class strategy); the actual dark styling lives as a
// global remap in index.css. The choice is saved to localStorage and applied before paint
// by an inline script in index.html (so there's no light flash on reload).
const DarkModeToggle: React.FC<{ variant?: 'icon' | 'menu' }> = ({ variant = 'icon' }) => {
  const [dark, setDark] = useState<boolean>(() => {
    try { return document.documentElement.classList.contains('dark'); } catch { return false; }
  });

  useEffect(() => {
    const el = document.documentElement;
    if (dark) el.classList.add('dark'); else el.classList.remove('dark');
    try { localStorage.setItem('ct-theme', dark ? 'dark' : 'light'); } catch { /* ignore */ }
  }, [dark]);

  // Menu-row variant — lives in the account dropdown (keeps the top bar uncluttered).
  if (variant === 'menu') {
    return (
      <button
        onClick={() => setDark(d => !d)}
        className="w-full flex items-center justify-between px-4 py-3 rounded-2xl text-sm font-bold text-stone-600 hover:bg-stone-50 dark:text-stone-300 dark:hover:bg-stone-700 transition-colors"
      >
        <span className="flex items-center gap-2.5">
          {dark ? (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" /></svg>
          ) : (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
          )}
          Dark mode
        </span>
        <span className={`w-10 h-6 rounded-full p-0.5 flex items-center transition-colors ${dark ? 'bg-brand-green justify-end' : 'bg-stone-200 dark:bg-stone-600 justify-start'}`}>
          <span className="w-5 h-5 rounded-full bg-white shadow"></span>
        </span>
      </button>
    );
  }

  return (
    <button
      onClick={() => setDark(d => !d)}
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-label="Toggle dark mode"
      className="w-11 h-11 rounded-2xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-700 dark:hover:bg-stone-600 text-stone-600 dark:text-stone-200 flex items-center justify-center transition-colors"
    >
      {dark ? (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
      ) : (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" /></svg>
      )}
    </button>
  );
};

export default DarkModeToggle;
