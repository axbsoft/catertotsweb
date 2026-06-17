
import React, { useState, useRef, useEffect } from 'react';
import { Role, ViewMode, AdminTab, User } from '../types';
import logo from '../src/assets/images/Retina-CATER-TOTS_WITH-MASCOT-white-backgroung-1-scaled.png';

interface LayoutProps {
  children: React.ReactNode;
  userRole: Role;
  setUserRole: (role: Role) => void;
  user: User;
  onUpdateUser: (updates: Partial<User>) => void;
  cartCount: number;
  onOpenPlanner: () => void;
  onOpenMenu: () => void;
  onOpenHistory: () => void;
  onOpenCart?: () => void;
  onOpenMembership?: () => void;
  currentView: ViewMode;
  currentAdminView?: AdminTab;
  onSetAdminView?: (view: AdminTab) => void;
  isDarkMode: boolean;
  onToggleTheme: () => void;
  onLogout?: () => void;
}

type NavItem = { label: string; onClick: () => void; active: boolean };

const Layout: React.FC<LayoutProps> = ({
  children,
  userRole,
  user,
  onUpdateUser,
  cartCount,
  onOpenPlanner,
  onOpenMenu,
  onOpenHistory,
  onOpenCart,
  onOpenMembership,
  currentView,
  currentAdminView,
  onSetAdminView,
  isDarkMode,
  onToggleTheme,
  onLogout,
}) => {
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);

  const copyAccessCode = () => {
    const code = user?.schoolCode || '';
    if (!code) return;
    try { navigator.clipboard.writeText(code); } catch { /* ignore */ }
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 1500);
  };
  const profileRef = useRef<HTMLDivElement>(null);

  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  const [editName, setEditName] = useState(user?.name || '');
  const [editEmail, setEditEmail] = useState(user?.email || '');
  const [editPhone, setEditPhone] = useState(user?.phone || '');

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setIsProfileOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    setEditName(user?.name || '');
    setEditEmail(user?.email || '');
    setEditPhone(user?.phone || '');
  }, [user]);

  const hasStudents = user.students && user.students.length > 0;

  const isOrderMenuActive = userRole === Role.PARENT && !['menu-view', 'history', 'checkout', 'membership'].includes(currentView);
  const isSchoolOrderActive = userRole === Role.SCHOOL_ADMIN && !['menu-view', 'history', 'checkout'].includes(currentView);

  const allAdminTabs: { id: AdminTab; label: string; roles: Role[] }[] = [
    { id: 'dashboard', label: 'Dashboard', roles: [Role.SUPER_ADMIN, Role.ADMIN] },
    { id: 'menu', label: 'Menu', roles: [Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF] },
    { id: 'customers', label: 'Customers', roles: [Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF] },
    { id: 'reports', label: 'Reports', roles: [Role.SUPER_ADMIN, Role.ADMIN] },
    { id: 'marketing', label: 'Marketing', roles: [Role.SUPER_ADMIN, Role.ADMIN] },
  ];

  // Build the nav once, render it for both desktop and mobile.
  let navItems: NavItem[] = [];
  if (userRole === Role.PARENT && hasStudents) {
    navItems = [
      { label: 'Order Menu', onClick: onOpenPlanner, active: isOrderMenuActive },
      { label: 'History', onClick: onOpenHistory, active: currentView === 'history' },
      { label: 'Full Menu', onClick: onOpenMenu, active: currentView === 'menu-view' },
    ];
  } else if (userRole === Role.SCHOOL_ADMIN) {
    navItems = [
      { label: 'Order Menu', onClick: onOpenPlanner, active: isSchoolOrderActive },
      { label: 'History', onClick: onOpenHistory, active: currentView === 'history' },
      { label: 'Full Menu', onClick: onOpenMenu, active: currentView === 'menu-view' },
    ];
  } else if (userRole === Role.ADMIN || userRole === Role.SUPER_ADMIN || userRole === Role.STAFF) {
    navItems = allAdminTabs
      .filter(tab => tab.roles.includes(userRole))
      .map(tab => ({ label: tab.label, onClick: () => onSetAdminView?.(tab.id), active: currentAdminView === tab.id }));
  }

  const getInitials = (name: string) =>
    name ? name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() : 'U';

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateUser({ name: editName, email: editEmail, phone: editPhone });
    setShowProfileModal(false);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    setShowSettingsModal(false);
  };

  const showCart = (userRole === Role.PARENT && hasStudents) || userRole === Role.SCHOOL_ADMIN;
  const canNavigateBrand = !(userRole === Role.PARENT && !hasStudents);

  const navPill = (item: NavItem, full = false) => (
    <button
      key={item.label}
      onClick={() => { item.onClick(); setIsMobileMenuOpen(false); }}
      className={`${full ? 'w-full text-left' : ''} px-4 py-2.5 rounded-2xl text-sm font-extrabold transition-all ${
        item.active
          ? 'bg-brand-green text-white shadow-md shadow-brand-green/25'
          : 'text-stone-500 hover:bg-brand-green/10 hover:text-brand-greenDark dark:text-stone-300 dark:hover:bg-stone-700'
      }`}
    >
      {item.label}
    </button>
  );

  return (
    <div className="min-h-screen flex flex-col text-stone-800 font-sans dark:bg-stone-900 dark:text-stone-100">
      <header className="sticky top-0 z-50 px-3 sm:px-6 pt-4 pb-2">
        <div className="max-w-7xl mx-auto bg-white/90 dark:bg-stone-800/90 backdrop-blur-md rounded-3xl shadow-lg shadow-brand-green/10 dark:shadow-none border border-white dark:border-stone-700 px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-3">

          {/* Brand */}
          <div
            className={`flex items-center gap-2.5 select-none shrink-0 ${canNavigateBrand ? 'cursor-pointer group' : 'cursor-default'}`}
            onClick={canNavigateBrand ? onOpenPlanner : undefined}
          >
            <img src={logo} alt="CaterTots" className="h-10 sm:h-14 w-auto object-contain group-hover:scale-105 transition-transform" referrerPolicy="no-referrer" />
          </div>

          {/* Desktop nav */}
          <nav className="hidden lg:flex items-center gap-1 flex-1 justify-center">
            {navItems.map(item => navPill(item))}
          </nav>

          {/* Right actions */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {userRole === Role.PARENT && hasStudents && (
              <button
                onClick={onOpenMembership}
                className="hidden sm:flex items-center gap-2 bg-brand-green text-white px-4 py-2.5 rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-md shadow-brand-green/30 hover:bg-brand-greenDark hover:-translate-y-0.5 active:translate-y-0 transition-all"
              >
                <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" /></svg>
                Tots Club
              </button>
            )}

            {userRole === Role.SCHOOL_ADMIN && user?.schoolCode && (
              <button
                onClick={copyAccessCode}
                title="Copy your parent access code"
                className="hidden sm:flex items-center gap-2 bg-brand-green text-white px-4 py-2.5 rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-md shadow-brand-green/30 hover:bg-brand-greenDark hover:-translate-y-0.5 active:translate-y-0 transition-all"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                {codeCopied ? 'Copied!' : `Code: ${user.schoolCode}`}
              </button>
            )}

            {showCart && (
              <button
                onClick={onOpenCart}
                className="relative w-11 h-11 rounded-2xl bg-brand-lime/20 hover:bg-brand-lime/30 text-brand-greenDark flex items-center justify-center transition-colors"
                title="Your Bag"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 11V7a4 4 0 11-8 0v4M5 9h14l1 12H4L5 9z" /></svg>
                {cartCount > 0 && (
                  <span className="absolute -top-1 -right-1 bg-brand-red text-white text-[9px] font-black w-5 h-5 flex items-center justify-center rounded-full border-2 border-white shadow-sm">{cartCount}</span>
                )}
              </button>
            )}

            {/* Profile */}
            <div className="relative" ref={profileRef}>
              <button
                onClick={() => setIsProfileOpen(!isProfileOpen)}
                className="w-11 h-11 rounded-2xl bg-brand-green text-white flex items-center justify-center font-black text-sm shadow-md shadow-brand-green/25 hover:bg-brand-greenDark transition-colors"
              >
                {getInitials(user?.name || '')}
              </button>

              {isProfileOpen && (
                <div className="absolute right-0 top-full mt-3 w-72 bg-white dark:bg-stone-800 rounded-3xl shadow-xl border border-stone-100 dark:border-stone-700 p-2 z-50 animate-in fade-in zoom-in-95 duration-200">
                  <div className="p-4 border-b border-stone-100 dark:border-stone-700 mb-2">
                    <p className="font-black text-stone-800 dark:text-white truncate font-display text-lg">{user?.name || 'User'}</p>
                    <p className="text-xs text-stone-400 truncate font-bold">{user?.email || 'No Email'}</p>
                    <span className="inline-block mt-2 px-2 py-0.5 rounded-md bg-brand-lime/20 text-brand-greenDark text-[10px] font-black uppercase tracking-widest">{user?.role?.replace('_', ' ') || 'User'}</span>
                  </div>
                  <button onClick={() => { setIsProfileOpen(false); setShowProfileModal(true); }} className="w-full text-left px-4 py-3 rounded-2xl text-sm font-bold text-stone-600 hover:bg-stone-50 dark:text-stone-300 dark:hover:bg-stone-700 transition-colors">My Profile</button>
                  <button onClick={() => { setIsProfileOpen(false); setShowSettingsModal(true); }} className="w-full text-left px-4 py-3 rounded-2xl text-sm font-bold text-stone-600 hover:bg-stone-50 dark:text-stone-300 dark:hover:bg-stone-700 transition-colors">Settings</button>
                  <div className="border-t border-stone-100 dark:border-stone-700 my-2"></div>
                  <button onClick={() => { setIsProfileOpen(false); if (onLogout) onLogout(); }} className="w-full text-left px-4 py-3 rounded-2xl text-sm font-bold text-brand-red hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors">Sign Out</button>
                </div>
              )}
            </div>

            {/* Mobile hamburger */}
            {navItems.length > 0 && (
              <button
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                className="lg:hidden w-11 h-11 rounded-2xl bg-stone-100 hover:bg-stone-200 text-stone-700 flex items-center justify-center transition-colors dark:bg-stone-700 dark:text-stone-200"
                aria-label="Menu"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  {isMobileMenuOpen
                    ? <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    : <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />}
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Mobile menu panel */}
        {isMobileMenuOpen && navItems.length > 0 && (
          <div className="lg:hidden max-w-7xl mx-auto mt-2 bg-white dark:bg-stone-800 rounded-3xl shadow-lg border border-stone-100 dark:border-stone-700 p-3 flex flex-col gap-1 animate-in fade-in slide-in-from-top-2 duration-200">
            {navItems.map(item => navPill(item, true))}
            {userRole === Role.PARENT && hasStudents && (
              <button
                onClick={() => { onOpenMembership?.(); setIsMobileMenuOpen(false); }}
                className="w-full text-left px-4 py-2.5 rounded-2xl text-sm font-extrabold text-white bg-brand-green flex items-center gap-2"
              >
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" /></svg>
                Tots Club
              </button>
            )}
            {userRole === Role.SCHOOL_ADMIN && user?.schoolCode && (
              <button
                onClick={copyAccessCode}
                className="w-full text-left px-4 py-2.5 rounded-2xl text-sm font-extrabold text-white bg-brand-green flex items-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                {codeCopied ? 'Copied!' : `Access Code: ${user.schoolCode}`}
              </button>
            )}
          </div>
        )}
      </header>

      {/* Profile Modal */}
      {showProfileModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-stone-900/30 backdrop-blur-sm">
          <div className="bg-white w-full max-w-lg rounded-[2rem] p-6 sm:p-8 shadow-2xl animate-in zoom-in-95">
            <div className="flex justify-between items-center mb-8">
              <h2 className="text-2xl sm:text-3xl font-black text-stone-800 font-display">Edit Profile</h2>
              <button onClick={() => setShowProfileModal(false)} className="w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center text-stone-400 hover:bg-stone-200">✕</button>
            </div>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <input value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full bg-stone-50 border-none rounded-xl py-3.5 px-4 font-bold text-stone-800 placeholder:text-stone-400 focus:ring-2 focus:ring-brand-green outline-none" placeholder="Full Name" />
              <input value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full bg-stone-50 border-none rounded-xl py-3.5 px-4 font-bold text-stone-800 placeholder:text-stone-400 focus:ring-2 focus:ring-brand-green outline-none" placeholder="Email Address" type="email" />
              <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="w-full bg-stone-50 border-none rounded-xl py-3.5 px-4 font-bold text-stone-800 placeholder:text-stone-400 focus:ring-2 focus:ring-brand-green outline-none" placeholder="Phone Number" type="tel" />
              <button type="submit" className="w-full py-4 bg-brand-green text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors shadow-lg shadow-brand-green/30">Save Changes</button>
            </form>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-stone-900/30 backdrop-blur-sm">
          <div className="bg-white w-full max-w-lg rounded-[2rem] p-6 sm:p-8 shadow-2xl animate-in zoom-in-95">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-black text-stone-800 font-display">Settings</h2>
              <button onClick={() => setShowSettingsModal(false)} className="w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center text-stone-400 hover:bg-stone-200">✕</button>
            </div>
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="flex items-center justify-between p-4 bg-stone-50 rounded-2xl">
                <span className="font-bold text-stone-600">Dark Mode</span>
                <button type="button" onClick={onToggleTheme} className={`w-12 h-6 rounded-full p-1 transition-colors ${isDarkMode ? 'bg-brand-green' : 'bg-stone-200'}`}>
                  <div className={`w-4 h-4 bg-white rounded-full shadow-sm transition-transform ${isDarkMode ? 'translate-x-6' : ''}`}></div>
                </button>
              </div>
              <div className="p-4 bg-stone-50 rounded-2xl">
                <p className="text-xs font-bold text-stone-400 uppercase tracking-widest mb-2">App Info</p>
                <p className="font-medium text-stone-600 text-sm">CaterTots • Version 2.0</p>
              </div>
              <button type="submit" className="w-full py-4 bg-brand-green text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors shadow-lg shadow-brand-green/30">Save Settings</button>
            </form>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 sm:py-8">
        {children}
      </main>

      {/* Footer */}
      <footer className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-8 text-center">
        <img src={logo} alt="CaterTots" className="h-9 w-auto object-contain mx-auto mb-2" referrerPolicy="no-referrer" />
        <p className="text-xs text-stone-400 font-bold">Healthy school lunches, sorted. 🍎</p>
      </footer>
    </div>
  );
};

export default Layout;
