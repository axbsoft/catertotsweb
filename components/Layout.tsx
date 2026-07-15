
import React, { useState, useRef, useEffect } from 'react';
import { Role, ViewMode, AdminTab, User, AppNotification } from '../types';
import { auth } from '../lib/firebase';
import { sendPasswordResetEmail, updateEmail } from 'firebase/auth';
import { stripeService } from '../services/stripeService';
import { uploadAvatar } from '../services/chatService';
import SupportChat from './SupportChat';
import { LOYALTY_REWARDS } from '../shared/loyaltyCatalog';
import SupportInboxButton from './SupportInboxButton';
import PushOptIn from './PushOptIn';
import PushSettings from './PushSettings';
import DarkModeToggle from './DarkModeToggle';
import SystemStatusLink from './SystemStatusLink';
// Trimmed logo (transparent margin removed). In dark mode we swap to a version with the
// white "sticker" knocked out so it sits cleanly on the dark header — no white box.
import logo from '../src/assets/images/logo-trim.png';
import logoKnockout from '../src/assets/images/logo-knockout.png';

interface LayoutProps {
  children: React.ReactNode;
  userRole: Role;
  user: User;
  onUpdateUser: (updates: Partial<User>) => void;
  cartCount: number;
  onOpenPlanner: () => void;
  onOpenMenu: () => void;
  onOpenHistory: () => void;
  onOpenNutrition?: () => void;
  onOpenCart?: () => void;
  onOpenMembership?: () => void;
  onOpenHelp?: () => void;
  currentView: ViewMode;
  currentAdminView?: AdminTab;
  onSetAdminView?: (view: AdminTab) => void;
  isDarkMode: boolean;
  onToggleTheme: () => void;
  onLogout?: () => void;
  onOpenSchoolSettings?: () => void;
  notifications?: AppNotification[];
  onMarkNotificationRead?: (id: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onNotificationNavigate?: (n: AppNotification) => void;
}

type NavItem = { label: string; onClick: () => void; active: boolean; icon?: React.ReactNode; report?: boolean };

// Opt-in toggle for the new (V2) parent ordering experience. Stored in localStorage
// and broadcast via a window event so the planner (ParentPortal) reacts instantly.
const PlannerBetaToggle: React.FC = () => {
  const [on, setOn] = useState<boolean>(() => { try { return localStorage.getItem('ct_planner_v2') === '1'; } catch { return false; } });
  useEffect(() => {
    const h = () => { try { setOn(localStorage.getItem('ct_planner_v2') === '1'); } catch { /* ignore */ } };
    window.addEventListener('ct:planner-v2', h as EventListener);
    return () => window.removeEventListener('ct:planner-v2', h as EventListener);
  }, []);
  const flip = () => {
    const next = !on; setOn(next);
    try { localStorage.setItem('ct_planner_v2', next ? '1' : '0'); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('ct:planner-v2', { detail: next }));
  };
  return (
    <button onClick={flip} className="w-full flex items-center justify-between px-4 py-3 rounded-2xl text-sm font-bold text-stone-600 hover:bg-stone-50 dark:text-stone-300 dark:hover:bg-stone-700 transition-colors">
      <span className="flex items-center gap-2.5">
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" /></svg>
        New ordering <span className="text-[9px] font-black uppercase bg-violet-100 text-violet-600 px-1.5 py-0.5 rounded">Beta</span>
      </span>
      <span className={`w-10 h-6 rounded-full p-0.5 flex items-center transition-colors ${on ? 'bg-brand-green justify-end' : 'bg-stone-200 dark:bg-stone-600 justify-start'}`}>
        <span className="w-5 h-5 rounded-full bg-white shadow"></span>
      </span>
    </button>
  );
};

const Layout: React.FC<LayoutProps> = ({
  children,
  userRole,
  user,
  onUpdateUser,
  cartCount,
  onOpenPlanner,
  onOpenMenu,
  onOpenHistory,
  onOpenNutrition,
  onOpenCart,
  onOpenMembership,
  onOpenHelp,
  currentView,
  currentAdminView,
  onSetAdminView,
  isDarkMode,
  onToggleTheme,
  onLogout,
  onOpenSchoolSettings,
  notifications = [],
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onNotificationNavigate,
}) => {
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  // Collapsible admin sidebar (icon-only rail when collapsed). Remembered per browser;
  // first-time Kitchen staff (few items) start collapsed.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      const saved = localStorage.getItem('ct_admin_sidebar');
      if (saved) return saved === 'collapsed';
    } catch { /* ignore */ }
    return userRole === Role.STAFF;
  });
  const toggleSidebar = () => setSidebarCollapsed(c => {
    const next = !c;
    try { localStorage.setItem('ct_admin_sidebar', next ? 'collapsed' : 'open'); } catch { /* ignore */ }
    return next;
  });
  const [codeCopied, setCodeCopied] = useState(false);
  const [isBellOpen, setIsBellOpen] = useState(false);
  const [isRewardsOpen, setIsRewardsOpen] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const avatarFileRef = useRef<HTMLInputElement>(null);
  const bellRef = useRef<HTMLDivElement>(null);
  const rewardsRef = useRef<HTMLDivElement>(null);

  const onPickAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('image/') || avatarUploading) return;
    setAvatarUploading(true);
    try { const url = await uploadAvatar(user.id, file); onUpdateUser({ photoURL: url }); }
    catch (err) { console.warn('avatar upload failed', err); alert('Could not upload that photo. Please try again.'); }
    finally { setAvatarUploading(false); }
  };
  const unreadCount = notifications.filter(n => !n.read).length;

  // Rewards / wallet quick-view (parents).
  const rewardsPoints = user.points || 0;
  const walletCredit = user.creditBalance || 0;
  const CHEAPEST_REWARD = Math.min(...LOYALTY_REWARDS.map(r => r.cost));
  const canRedeem = rewardsPoints >= CHEAPEST_REWARD;

  // Close the notification dropdown on outside click.
  useEffect(() => {
    if (!isBellOpen) return;
    const onDown = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) setIsBellOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [isBellOpen]);

  // Close the rewards popover on outside click.
  useEffect(() => {
    if (!isRewardsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (rewardsRef.current && !rewardsRef.current.contains(e.target as Node)) setIsRewardsOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [isRewardsOpen]);

  const timeAgo = (iso?: string): string => {
    if (!iso) return '';
    const diff = Date.now() - new Date(iso).getTime();
    const m = Math.floor(diff / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    const d = Math.floor(h / 24);
    return d === 1 ? 'yesterday' : `${d}d ago`;
  };

  const copyAccessCode = () => {
    const code = user?.schoolCode || '';
    if (!code) return;
    try { navigator.clipboard.writeText(code); } catch { /* ignore */ }
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 1500);
  };
  const profileRef = useRef<HTMLDivElement>(null);

  // One combined Account modal (Profile · Privacy · Invite · Billing).
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [accountTab, setAccountTab] = useState<'profile' | 'privacy' | 'invite' | 'billing'>('profile');

  const [editName, setEditName] = useState(user?.name || '');
  const [editEmail, setEditEmail] = useState(user?.email || '');
  const [editPhone, setEditPhone] = useState(user?.phone || '');
  const [editAddress, setEditAddress] = useState(user?.address || '');
  const [editCity, setEditCity] = useState(user?.city || '');
  const [editState, setEditState] = useState(user?.state || '');
  const [editZip, setEditZip] = useState(user?.zip || '');

  // Privacy
  const [newLoginEmail, setNewLoginEmail] = useState(user?.email || '');
  const [privacyMsg, setPrivacyMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  // Invite
  const [inviteCopied, setInviteCopied] = useState(false);
  // Billing
  const [billingLoading, setBillingLoading] = useState(false);

  const referralCode = `CT-${(user?.id || 'guest').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase()}`;
  // The link carries the full user id (to credit the right referrer) plus the
  // inviter's first name, so the signup page can greet the friend by name.
  const referralLink = `${typeof window !== 'undefined' ? window.location.origin : ''}/?ref=${user?.id || ''}&from=${encodeURIComponent((user?.name || '').split(' ')[0] || '')}`;

  const openAccount = (tab: 'profile' | 'privacy' | 'invite' | 'billing' = 'profile') => {
    setPrivacyMsg(null);
    setNewLoginEmail(user?.email || '');
    setAccountTab(tab);
    setShowAccountModal(true);
  };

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
    setEditAddress(user?.address || '');
    setEditCity(user?.city || '');
    setEditState(user?.state || '');
    setEditZip(user?.zip || '');
  }, [user]);

  const hasStudents = user.students && user.students.length > 0;

  const isOrderMenuActive = userRole === Role.PARENT && !['menu-view', 'history', 'checkout', 'membership', 'nutrition'].includes(currentView);
  const isSchoolOrderActive = userRole === Role.SCHOOL_ADMIN && !['menu-view', 'history', 'checkout'].includes(currentView);

  const icon = (path: React.ReactNode) => (
    <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">{path}</svg>
  );
  const allAdminTabs: { id: AdminTab; label: string; roles: Role[]; icon: React.ReactNode; group: string }[] = [
    { id: 'dashboard', label: 'Dashboard', roles: [Role.SUPER_ADMIN, Role.ADMIN], group: '', icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M4 5a1 1 0 011-1h5v7H4V5zm0 9h6v6H5a1 1 0 01-1-1v-5zm10 6v-7h6v6a1 1 0 01-1 1h-5zm0-16h5a1 1 0 011 1v5h-6V4z" />) },
    { id: 'kitchen', label: 'Kitchen', roles: [Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF], group: 'Operations', icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M9 3v6m0-6a3 3 0 00-3 3v3a3 3 0 003 3m0-9v18m6-18v6m0-6a3 3 0 013 3v3a3 3 0 01-3 3m0-9v18" />) },
    { id: 'menu', label: 'Menu', roles: [Role.SUPER_ADMIN, Role.ADMIN], group: 'Operations', icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />) },
    { id: 'drivers', label: 'Drivers', roles: [Role.SUPER_ADMIN, Role.ADMIN], group: 'Operations', icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M2 6.75h9.5v8.25H2zM11.5 9.75h3.75l2.75 2.75V15H11.5zM7.25 16.5a1.75 1.75 0 11-3.5 0 1.75 1.75 0 013.5 0zM18.25 16.5a1.75 1.75 0 11-3.5 0 1.75 1.75 0 013.5 0z" />) },
    { id: 'mytime', label: 'My Time', roles: [Role.STAFF], group: 'Operations', icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />) },
    { id: 'marketing', label: 'Marketing', roles: [Role.SUPER_ADMIN, Role.ADMIN], group: 'Business', icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />) },
    { id: 'leads', label: 'Leads', roles: [Role.SUPER_ADMIN, Role.ADMIN], group: 'Business', icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z M19.5 9.75c0 7.5-7.5 11.25-7.5 11.25S4.5 17.25 4.5 9.75a7.5 7.5 0 1115 0z" />) },
    { id: 'customers', label: 'Customers', roles: [Role.SUPER_ADMIN, Role.ADMIN], group: 'Business', icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a4 4 0 00-3-3.87M9 20H4v-2a4 4 0 013-3.87m6-2.13a4 4 0 10-4-4 4 4 0 004 4zm6 0a3 3 0 10-2.83-4" />) },
    { id: 'administration', label: 'Team', roles: [Role.SUPER_ADMIN, Role.ADMIN], group: 'Business', icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />) },
    // Support has no nav tab — the message bubble's count opens it.
    { id: 'reports', label: 'Reports', roles: [Role.SUPER_ADMIN, Role.ADMIN], group: 'Business', icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />) },
    { id: 'admin', label: 'Accounting', roles: [Role.SUPER_ADMIN, Role.ADMIN], group: 'Business', icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M20 7h-9m9 0a2 2 0 012 2v9a2 2 0 01-2 2h-9m9-13V5a2 2 0 00-2-2h-5a2 2 0 00-2 2v2m9 0H9m0 0v13m0-13H4a2 2 0 00-2 2v9a2 2 0 002 2h5" />) },
    { id: 'integrations', label: 'Integrations', roles: [Role.SUPER_ADMIN], group: 'Settings', icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />) },
  ];

  // Build the nav once, render it for both desktop and mobile.
  let navItems: NavItem[] = [];
  if (userRole === Role.PARENT && hasStudents) {
    navItems = [
      { label: 'Order Menu', onClick: onOpenPlanner, active: isOrderMenuActive },
      { label: 'History', onClick: onOpenHistory, active: currentView === 'history' },
      { label: 'Full Menu', onClick: onOpenMenu, active: currentView === 'menu-view' },
      {
        label: 'Report',
        onClick: () => onOpenNutrition?.(),
        active: currentView === 'nutrition',
        report: true,
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 3v18h18" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M7 14l3-3 3 3 4-5" />
          </svg>
        ),
      },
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
    // Live kitchen display board (PIN-gated, opens in its own tab).
    navItems.push({ label: 'Kitchen Display', onClick: () => window.open('/kitchen', '_blank'), active: false });
  }

  // Internal (team) roles get the left sidebar; customers keep the top bar.
  const isInternal = userRole === Role.ADMIN || userRole === Role.SUPER_ADMIN || userRole === Role.STAFF;
  type AdminNavItem = { id: string; label: string; icon: React.ReactNode; onClick: () => void; active: boolean; external?: boolean; group: string };
  const toNav = (tab: typeof allAdminTabs[number]): AdminNavItem => ({ id: tab.id, label: tab.label, icon: tab.icon, group: tab.group, onClick: () => { onSetAdminView?.(tab.id); setIsMobileMenuOpen(false); }, active: currentAdminView === tab.id });
  const adminNav: AdminNavItem[] = isInternal
    ? [
        // Everything except Drivers, which we place right under Kitchen Display below.
        ...allAdminTabs.filter(tab => tab.roles.includes(userRole) && tab.id !== 'drivers').map(toNav),
        {
          id: 'kitchen-display',
          label: 'Kitchen Display',
          group: 'Operations',
          icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M9 17.25v1.007a3 3 0 01-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0115 18.257V17.25m6-12V15a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 15V5.25m18 0A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25m18 0V12a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 12V5.25" />),
          onClick: () => { window.open('/kitchen', '_blank'); setIsMobileMenuOpen(false); },
          active: false,
          external: true,
        },
        // Drivers sits under Kitchen Display.
        ...allAdminTabs.filter(tab => tab.id === 'drivers' && tab.roles.includes(userRole)).map(toNav),
      ]
    : [];
  // Views reachable outside the sidebar (e.g. the guide opens from the account menu,
  // support from the inbox button) still get a proper top-bar title.
  const offNavLabels: Record<string, string> = { guide: 'Staff guide', support: 'Support' };
  const activeAdminLabel = adminNav.find(i => i.active)?.label || offNavLabels[currentAdminView as string] || 'Dashboard';
  // Preserve declaration order, but cluster items under their group header.
  const adminNavGroups: { group: string; items: AdminNavItem[] }[] = [];
  adminNav.forEach(item => {
    let g = adminNavGroups.find(x => x.group === item.group);
    if (!g) { g = { group: item.group, items: [] }; adminNavGroups.push(g); }
    g.items.push(item);
  });

  const getInitials = (name: string) =>
    name ? name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() : 'U';

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateUser({ name: editName, email: editEmail, phone: editPhone, address: editAddress, city: editCity, state: editState.toUpperCase(), zip: editZip });
    setShowAccountModal(false);
  };

  const handleSendPasswordReset = async () => {
    setPrivacyMsg(null);
    if (!user?.email) { setPrivacyMsg({ kind: 'err', text: 'No email on file for this account.' }); return; }
    try {
      await sendPasswordResetEmail(auth, user.email);
      setPrivacyMsg({ kind: 'ok', text: `Password reset link sent to ${user.email}.` });
    } catch (err: any) {
      setPrivacyMsg({ kind: 'err', text: err?.message || 'Could not send reset email.' });
    }
  };

  const handleUpdateLoginEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setPrivacyMsg(null);
    const next = newLoginEmail.trim();
    if (!next || next === user?.email) { setPrivacyMsg({ kind: 'err', text: 'Enter a different email address.' }); return; }
    try {
      if (auth.currentUser) await updateEmail(auth.currentUser, next);
      onUpdateUser({ email: next });
      setEditEmail(next);
      setPrivacyMsg({ kind: 'ok', text: 'Email updated.' });
    } catch (err: any) {
      // Firebase often requires a recent login to change the sign-in email.
      setPrivacyMsg({ kind: 'err', text: err?.code === 'auth/requires-recent-login'
        ? 'For security, please sign out and back in, then change your email.'
        : (err?.message || 'Could not update email.') });
    }
  };

  const handleCopyInvite = () => {
    try { navigator.clipboard.writeText(referralLink); } catch { /* ignore */ }
    setInviteCopied(true);
    setTimeout(() => setInviteCopied(false), 1600);
  };

  const handleOpenBilling = async () => {
    setBillingLoading(true);
    const result = await stripeService.createPortalSession({ email: user?.email || '', returnUrl: `${window.location.origin}/` });
    if (result.url) { window.location.href = result.url; }
    else { setBillingLoading(false); alert(result.error || 'Could not open the billing portal.'); }
  };

  const showCart = (userRole === Role.PARENT && hasStudents) || userRole === Role.SCHOOL_ADMIN;
  const canNavigateBrand = !(userRole === Role.PARENT && !hasStudents);

  const navPill = (item: NavItem, full = false) => (
    <button
      key={item.label}
      onClick={() => { item.onClick(); setIsMobileMenuOpen(false); }}
      className={`${full ? 'w-full text-left justify-start' : ''} inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl text-sm font-extrabold transition-all ${
        item.report
          ? (item.active
              ? 'bg-gradient-to-r from-brand-greenDark to-brand-green text-white shadow-md shadow-brand-green/25'
              : 'text-brand-greenDark bg-emerald-50 ring-1 ring-emerald-100 hover:bg-emerald-100 dark:text-emerald-300 dark:bg-emerald-900/20 dark:ring-emerald-900/30')
          : (item.active
              ? 'bg-brand-green text-white shadow-md shadow-brand-green/25'
              : 'text-stone-500 hover:bg-brand-green/10 hover:text-brand-greenDark dark:text-stone-300 dark:hover:bg-stone-700')
      }`}
    >
      {item.icon && <span className="shrink-0">{item.icon}</span>}
      {item.label}
    </button>
  );

  // Rewards + wallet quick-view (parents) — sits next to the chat bubble.
  const rewardsEl = (
    <div className="relative" ref={rewardsRef}>
      <button
        onClick={() => setIsRewardsOpen(o => !o)}
        className="relative w-11 h-11 rounded-2xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-700 dark:hover:bg-stone-600 text-stone-600 dark:text-stone-200 flex items-center justify-center transition-colors"
        title="CaterTots Rewards & wallet"
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11.48 3.5a.562.562 0 011.04 0l2.06 4.18 4.61.67c.5.07.7.69.34 1.04l-3.34 3.25.79 4.59c.09.5-.44.88-.88.64L12 15.9l-4.12 2.16c-.45.24-.97-.14-.88-.64l.79-4.59-3.34-3.25c-.36-.35-.16-.97.34-1.04l4.61-.67L11.48 3.5z" /></svg>
        {canRedeem && <span className="absolute -top-1 -right-1 w-3 h-3 bg-brand-green rounded-full border-2 border-white shadow-sm" />}
      </button>

      {isRewardsOpen && (
        <div className="fixed left-1/2 -translate-x-1/2 top-20 w-[calc(100vw-1.5rem)] max-w-xs sm:absolute sm:left-auto sm:right-0 sm:translate-x-0 sm:top-full sm:mt-3 sm:w-72 bg-white dark:bg-stone-800 rounded-3xl shadow-xl border border-stone-100 dark:border-stone-700 z-50 animate-in fade-in zoom-in-95 duration-200 overflow-hidden">
          <div className="px-5 py-4 bg-gradient-to-r from-brand-greenDark to-brand-green text-white">
            <p className="font-black font-display leading-tight">CaterTots Rewards 🌟</p>
          </div>
          <div className="p-5 space-y-3">
            <div className="flex items-end justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-stone-400">Points</p>
                <p className="text-2xl font-black text-stone-800 dark:text-white leading-none mt-1">{rewardsPoints.toLocaleString()} <span className="text-sm font-bold text-stone-400">pts</span></p>
              </div>
              <p className="text-sm font-bold text-stone-400">≈ ${(rewardsPoints / 100).toFixed(2)}</p>
            </div>
            <div className="flex items-end justify-between border-t border-stone-100 dark:border-stone-700 pt-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-stone-400">Wallet credit 💳</p>
                <p className="text-2xl font-black text-brand-green leading-none mt-1">${walletCredit.toFixed(2)}</p>
              </div>
              <p className="text-[10px] font-bold text-stone-400 text-right max-w-[110px]">Applies automatically at checkout</p>
            </div>
            <button
              onClick={() => { setIsRewardsOpen(false); window.dispatchEvent(new CustomEvent('catertots:open-rewards')); }}
              className="w-full mt-1 px-4 py-2.5 rounded-2xl bg-brand-green hover:bg-brand-greenDark text-white font-black uppercase text-[11px] tracking-widest transition-colors"
            >
              {canRedeem ? '🎁 Spend points' : 'See rewards'}
            </button>
            {!canRedeem && <p className="text-[10px] font-bold text-stone-400 text-center">Earn 10 pts on every lunch.</p>}
          </div>
        </div>
      )}
    </div>
  );

  // Notification bell (shared by the customer top bar and the internal top bar).
  const bellEl = (
    <div className="relative" ref={bellRef}>
      <button
        onClick={() => setIsBellOpen(o => !o)}
        className="relative w-11 h-11 rounded-2xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-700 dark:hover:bg-stone-600 text-stone-600 dark:text-stone-200 flex items-center justify-center transition-colors"
        title="Notifications"
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" /></svg>
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 bg-brand-red text-white text-[9px] font-black min-w-[20px] h-5 px-1 flex items-center justify-center rounded-full border-2 border-white shadow-sm">{unreadCount > 9 ? '9+' : unreadCount}</span>
        )}
      </button>

      {isBellOpen && (
        <div className="fixed left-1/2 -translate-x-1/2 top-20 w-[calc(100vw-1.5rem)] max-w-sm sm:absolute sm:left-auto sm:right-0 sm:translate-x-0 sm:top-full sm:mt-3 sm:w-80 bg-white dark:bg-stone-800 rounded-3xl shadow-xl border border-stone-100 dark:border-stone-700 z-50 animate-in fade-in zoom-in-95 duration-200 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100 dark:border-stone-700">
            <p className="font-black text-stone-800 dark:text-white font-display">Notifications</p>
            <div className="flex items-center gap-3">
              {unreadCount > 0 && (
                <button onClick={() => onMarkAllNotificationsRead?.()} className="text-[10px] font-black uppercase tracking-wide text-orange-500 hover:text-orange-600 transition-colors">Mark all read</button>
              )}
              <button onClick={() => setIsBellOpen(false)} aria-label="Close notifications" className="w-7 h-7 -mr-1.5 rounded-full flex items-center justify-center text-stone-400 hover:text-stone-700 hover:bg-stone-100 dark:hover:bg-stone-700 dark:hover:text-white transition-colors">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
          </div>
          <PushOptIn pushEnabled={user.pushEnabled} onEnabled={() => onUpdateUser({ pushEnabled: true })} />
          <div className="max-h-96 overflow-y-auto custom-scrollbar">
            {notifications.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <div className="text-3xl mb-2">🔔</div>
                <p className="text-sm font-bold text-stone-400">You're all caught up</p>
              </div>
            ) : (
              notifications.map(n => (
                <button
                  key={n.id}
                  onClick={() => {
                    if (!n.read) onMarkNotificationRead?.(n.id);
                    if (n.link) { onNotificationNavigate?.(n); setIsBellOpen(false); }
                  }}
                  className={`w-full text-left flex gap-3 px-5 py-3.5 border-b border-stone-50 dark:border-stone-700/50 transition-colors ${n.read ? 'hover:bg-stone-50 dark:hover:bg-stone-700/40' : 'bg-orange-50/60 dark:bg-orange-950/10 hover:bg-orange-50'} ${n.link ? 'cursor-pointer' : ''}`}
                >
                  <span className="text-xl shrink-0 leading-none mt-0.5">{n.icon || '📣'}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-2">
                      <p className={`text-sm leading-tight flex-1 ${n.read ? 'font-bold text-stone-600 dark:text-stone-300' : 'font-black text-stone-800 dark:text-white'}`}>{n.title}</p>
                      {!n.read && <span className="w-2 h-2 rounded-full bg-brand-red shrink-0 mt-1.5" />}
                    </div>
                    <p className="text-xs text-stone-400 leading-snug mt-0.5">{n.message}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <p className="text-[10px] font-bold text-stone-300 dark:text-stone-500 uppercase tracking-wide">{timeAgo(n.createdAt)}</p>
                      {n.link && <span className="text-[10px] font-black uppercase tracking-wide text-orange-500 flex items-center gap-0.5">Tap to open<svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg></span>}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );

  // Profile button + dropdown (shared by both top bars).
  const profileEl = (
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
            <span className="inline-block mt-2 px-2 py-0.5 rounded-md bg-brand-lime/20 text-brand-greenDark text-[10px] font-black uppercase tracking-widest">{({ SUPER_ADMIN: 'Super Admin', ADMIN: 'Staff', STAFF: 'Kitchen', DRIVER: 'Driver', SCHOOL_ADMIN: 'School', PARENT: 'Parent' } as Record<string, string>)[user?.role || ''] || 'User'}</span>
          </div>
          <button onClick={() => { setIsProfileOpen(false); openAccount('profile'); }} className="w-full text-left px-4 py-3 rounded-2xl text-sm font-bold text-stone-600 hover:bg-stone-50 dark:text-stone-300 dark:hover:bg-stone-700 transition-colors flex items-center gap-2.5">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
            Account &amp; Settings
          </button>
          {userRole === Role.SCHOOL_ADMIN && (
            <button onClick={() => { setIsProfileOpen(false); onOpenSchoolSettings?.(); }} className="w-full text-left px-4 py-3 rounded-2xl text-sm font-bold text-stone-600 hover:bg-stone-50 dark:text-stone-300 dark:hover:bg-stone-700 transition-colors flex items-center gap-2.5">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0H5m14 0h2M5 21H3m4-12h2m-2 4h2m-2 4h2m4-8h2m-2 4h2m-2 4h2" /></svg>
              School Settings
            </button>
          )}
          {onOpenHelp && (userRole === Role.PARENT || userRole === Role.SCHOOL_ADMIN) && (
            <button onClick={() => { setIsProfileOpen(false); onOpenHelp(); }} className="w-full text-left px-4 py-3 rounded-2xl text-sm font-bold text-stone-600 hover:bg-stone-50 dark:text-stone-300 dark:hover:bg-stone-700 transition-colors flex items-center gap-2.5">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
              Help &amp; tutorials
            </button>
          )}
          {/* Internal team: open the Staff Guide (same 'guide' tab as the sidebar). */}
          {isInternal && (
            <button onClick={() => { setIsProfileOpen(false); onSetAdminView?.('guide'); }} className="w-full text-left px-4 py-3 rounded-2xl text-sm font-bold text-stone-600 hover:bg-stone-50 dark:text-stone-300 dark:hover:bg-stone-700 transition-colors flex items-center gap-2.5">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
              Help &amp; tutorials
            </button>
          )}
          <DarkModeToggle variant="menu" />
          {userRole === Role.PARENT && <PlannerBetaToggle />}
          <div className="border-t border-stone-100 dark:border-stone-700 my-2"></div>
          <button onClick={() => { setIsProfileOpen(false); if (onLogout) onLogout(); }} className="w-full text-left px-4 py-3 rounded-2xl text-sm font-bold text-brand-red hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors">Sign Out</button>
        </div>
      )}
    </div>
  );

  // Account & Settings modal (Profile · Privacy · Invite · Billing) — shared by both shells.
  const accountModalEl = showAccountModal && (() => {
    const isParent = userRole === Role.PARENT;
    const tabs: { id: typeof accountTab; label: string }[] = [
      { id: 'profile', label: 'Profile' },
      { id: 'privacy', label: 'Privacy' },
      ...(isParent ? [{ id: 'invite' as const, label: 'Invite' }, { id: 'billing' as const, label: 'Billing' }] : []),
    ];
    return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-sm" onClick={() => setShowAccountModal(false)}>
      <div className="bg-white w-full max-w-lg rounded-[2rem] shadow-2xl animate-in zoom-in-95 flex flex-col max-h-[90vh] overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex justify-between items-center px-6 sm:px-8 pt-6 pb-4">
          <h2 className="text-2xl sm:text-3xl font-black text-stone-800 font-display">Account</h2>
          <button onClick={() => setShowAccountModal(false)} className="w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center text-stone-400 hover:bg-stone-200">✕</button>
        </div>
        {/* Tabs */}
        <div className="px-6 sm:px-8">
          <div className="flex gap-1 bg-stone-100 rounded-2xl p-1">
            {tabs.map(t => (
              <button key={t.id} onClick={() => { setAccountTab(t.id); setPrivacyMsg(null); }}
                className={`flex-1 px-3 py-2 rounded-xl text-xs font-black uppercase tracking-wide transition-all ${accountTab === t.id ? 'bg-white text-stone-800 shadow-sm' : 'text-stone-400 hover:text-stone-600'}`}>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="px-6 sm:px-8 py-6 overflow-y-auto">
          {/* PROFILE */}
          {accountTab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              {/* Profile photo — used as the avatar in support chat */}
              <div className="flex items-center gap-4">
                <div className="relative shrink-0">
                  {user.photoURL
                    ? <img src={user.photoURL} alt="" className="w-16 h-16 rounded-full object-cover border-2 border-stone-100" />
                    : <div className="w-16 h-16 rounded-full bg-brand-green text-white text-xl font-black flex items-center justify-center">{(user.name || '?').charAt(0)}</div>}
                  {avatarUploading && <div className="absolute inset-0 rounded-full bg-black/40 flex items-center justify-center"><svg className="w-6 h-6 text-white animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-20" cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" /><path className="opacity-90" d="M21 12a9 9 0 00-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg></div>}
                </div>
                <div>
                  <input ref={avatarFileRef} type="file" accept="image/*" className="hidden" onChange={onPickAvatar} />
                  <button type="button" onClick={() => avatarFileRef.current?.click()} disabled={avatarUploading} className="px-4 py-2 bg-stone-100 text-stone-700 font-black rounded-xl uppercase text-[11px] tracking-widest hover:bg-stone-200 transition-colors disabled:opacity-40">{user.photoURL ? 'Change photo' : 'Upload photo'}</button>
                  <p className="text-[11px] text-stone-400 font-medium mt-1.5">Shown as your avatar in support chat.</p>
                </div>
              </div>
              <div>
                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Full Name</label>
                <input value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full bg-stone-50 border-none rounded-xl py-3.5 px-4 font-bold text-stone-800 placeholder:text-stone-400 focus:ring-2 focus:ring-brand-green outline-none" placeholder="Full Name" />
              </div>
              <div>
                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Email</label>
                <input value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full bg-stone-50 border-none rounded-xl py-3.5 px-4 font-bold text-stone-800 placeholder:text-stone-400 focus:ring-2 focus:ring-brand-green outline-none" placeholder="Email Address" type="email" />
              </div>
              <div>
                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Phone</label>
                <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="w-full bg-stone-50 border-none rounded-xl py-3.5 px-4 font-bold text-stone-800 placeholder:text-stone-400 focus:ring-2 focus:ring-brand-green outline-none" placeholder="Phone Number" type="tel" />
              </div>
              <div>
                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Address</label>
                <input value={editAddress} onChange={(e) => setEditAddress(e.target.value)} className="w-full bg-stone-50 border-none rounded-xl py-3.5 px-4 font-bold text-stone-800 placeholder:text-stone-400 focus:ring-2 focus:ring-brand-green outline-none" placeholder="Street address" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input value={editCity} onChange={(e) => setEditCity(e.target.value)} className="col-span-1 bg-stone-50 border-none rounded-xl py-3.5 px-4 font-bold text-stone-800 placeholder:text-stone-400 focus:ring-2 focus:ring-brand-green outline-none" placeholder="City" />
                <input value={editState} onChange={(e) => setEditState(e.target.value.replace(/[^a-zA-Z]/g, '').slice(0, 2).toUpperCase())} maxLength={2} className="col-span-1 bg-stone-50 border-none rounded-xl py-3.5 px-4 font-bold text-stone-800 placeholder:text-stone-400 uppercase focus:ring-2 focus:ring-brand-green outline-none" placeholder="ST" />
                <input value={editZip} onChange={(e) => setEditZip(e.target.value.replace(/\D/g, '').slice(0, 5))} inputMode="numeric" className="col-span-1 bg-stone-50 border-none rounded-xl py-3.5 px-4 font-bold text-stone-800 placeholder:text-stone-400 focus:ring-2 focus:ring-brand-green outline-none" placeholder="ZIP" />
              </div>
              <button type="submit" className="w-full py-4 bg-brand-green text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors shadow-lg shadow-brand-green/30">Save Changes</button>
            </form>
          )}

          {/* PRIVACY */}
          {accountTab === 'privacy' && (
            <div className="space-y-5">
              {privacyMsg && (
                <div className={`p-3 rounded-xl text-sm font-bold ${privacyMsg.kind === 'ok' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'}`}>{privacyMsg.text}</div>
              )}
              <PushSettings />
              {userRole === Role.PARENT && (
                <div className="p-4 bg-stone-50 rounded-2xl">
                  <p className="font-black text-stone-800 text-sm mb-1">Reminders &amp; emails</p>
                  <p className="text-xs text-stone-500 font-medium mb-3">Choose which nudges you want — so you never miss an order, without the noise.</p>
                  <div className="space-y-3">
                    {[
                      { k: 'orderReminder', label: 'Order reminders', desc: "When you haven't ordered for the upcoming week" },
                      { k: 'lastLunchReminder', label: 'Last-lunch reminders', desc: 'The evening before a day your child still has no order' },
                      { k: 'marketing', label: 'Menu updates & offers', desc: 'New entrées, promotions, and occasional check-ins' },
                    ].map(p => {
                      const on = (user.commPrefs as any)?.[p.k] !== false;
                      return (
                        <div key={p.k} className="flex items-center justify-between gap-3">
                          <div className="min-w-0"><p className="font-bold text-stone-700 text-sm">{p.label}</p><p className="text-[11px] text-stone-400 font-medium">{p.desc}</p></div>
                          <button onClick={() => onUpdateUser({ commPrefs: { ...(user.commPrefs || {}), [p.k]: !on } })} aria-label={`Toggle ${p.label}`} className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${on ? 'bg-brand-green' : 'bg-stone-200'}`}>
                            <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <p className="font-black text-stone-800 text-sm mt-5 mb-1">Lunch emails</p>
                  <p className="text-xs text-stone-500 font-medium mb-3">Heads-up emails about meals already ordered — no nagging, just so you know what's for lunch.</p>
                  <div className="space-y-3">
                    {[
                      { k: 'weeklySummary', label: 'Weekly summary', desc: "Every Friday — next week's lunches at a glance" },
                      { k: 'dailyEvening', label: 'Evening heads-up', desc: "The night before, naming tomorrow's lunch" },
                      { k: 'dailyMorning', label: 'Morning heads-up', desc: "Each morning, naming today's lunch" },
                    ].map(p => {
                      const on = (user.commPrefs as any)?.[p.k] !== false;
                      return (
                        <div key={p.k} className="flex items-center justify-between gap-3">
                          <div className="min-w-0"><p className="font-bold text-stone-700 text-sm">{p.label}</p><p className="text-[11px] text-stone-400 font-medium">{p.desc}</p></div>
                          <button onClick={() => onUpdateUser({ commPrefs: { ...(user.commPrefs || {}), [p.k]: !on } })} aria-label={`Toggle ${p.label}`} className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${on ? 'bg-brand-green' : 'bg-stone-200'}`}>
                            <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="p-4 bg-stone-50 rounded-2xl">
                <p className="font-black text-stone-800 text-sm mb-1">Password</p>
                <p className="text-xs text-stone-500 font-medium mb-3">We'll email you a secure link to set a new password.</p>
                <button onClick={handleSendPasswordReset} className="px-4 py-2.5 bg-stone-900 text-white font-black rounded-xl uppercase text-[11px] tracking-widest hover:bg-black transition-colors">Send password reset link</button>
              </div>
              <form onSubmit={handleUpdateLoginEmail} className="p-4 bg-stone-50 rounded-2xl space-y-3">
                <div>
                  <p className="font-black text-stone-800 text-sm mb-1">Sign-in email</p>
                  <p className="text-xs text-stone-500 font-medium mb-2">The email you use to log in.</p>
                  <input value={newLoginEmail} onChange={(e) => setNewLoginEmail(e.target.value)} type="email" className="w-full bg-white border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-brand-green outline-none" placeholder="new@email.com" />
                </div>
                <button type="submit" className="px-4 py-2.5 bg-brand-green text-white font-black rounded-xl uppercase text-[11px] tracking-widest hover:bg-brand-greenDark transition-colors">Update email</button>
              </form>
            </div>
          )}

          {/* INVITE */}
          {accountTab === 'invite' && (
            <div className="space-y-5">
              <div className="bg-gradient-to-br from-brand-greenDark to-brand-green rounded-2xl p-6 text-white text-center">
                <div className="text-4xl mb-2">🎁</div>
                <h3 className="text-xl font-black font-display leading-tight">Give $5, get $10</h3>
                <p className="text-white/85 text-sm font-medium mt-1">Share your link. Your friend gets <b>$5 in lunch credit</b> once they place their first order — and you get <b>$10 for every friend who starts ordering</b>.</p>
              </div>
              <div>
                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Your invite link</label>
                <div className="flex gap-2">
                  <input readOnly value={referralLink} className="flex-1 min-w-0 bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-700 text-sm outline-none" />
                  <button onClick={handleCopyInvite} className="shrink-0 px-4 py-3 bg-stone-900 text-white font-black rounded-xl uppercase text-[11px] tracking-widest hover:bg-black transition-colors">{inviteCopied ? 'Copied!' : 'Copy'}</button>
                </div>
                <p className="text-[11px] text-stone-400 font-bold mt-2 ml-1">Referral code: <span className="text-stone-600">{referralCode}</span></p>
              </div>
            </div>
          )}

          {/* BILLING */}
          {accountTab === 'billing' && (
            <div className="space-y-4">
              <div className="p-4 bg-stone-50 rounded-2xl">
                <p className="font-black text-stone-800 text-sm mb-1">Tots Club membership</p>
                <p className="text-xs text-stone-500 font-medium mb-3">View plans or check your membership status.</p>
                <button onClick={() => { setShowAccountModal(false); onOpenMembership?.(); }} className="px-4 py-2.5 bg-brand-red text-white font-black rounded-xl uppercase text-[11px] tracking-widest hover:bg-red-600 transition-colors">View membership</button>
              </div>
              <div className="p-4 bg-stone-50 rounded-2xl">
                <p className="font-black text-stone-800 text-sm mb-1">Payment & invoices</p>
                <p className="text-xs text-stone-500 font-medium mb-3">Update your card, view invoices, or cancel — securely via Stripe.</p>
                <button onClick={handleOpenBilling} disabled={billingLoading} className="px-4 py-2.5 bg-stone-900 text-white font-black rounded-xl uppercase text-[11px] tracking-widest hover:bg-black transition-colors disabled:opacity-50">{billingLoading ? 'Opening…' : 'Manage billing (Stripe)'}</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
    );
  })();

  // ----- Internal (team) shell: collapsible left sidebar + slim top bar -----
  if (isInternal) {
    const railW = sidebarCollapsed ? 'lg:w-20' : 'lg:w-64';
    const navBtn = (item: AdminNavItem) => (
      <button
        key={item.id}
        onClick={item.onClick}
        title={sidebarCollapsed ? item.label : undefined}
        className={`group relative w-full flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-extrabold transition-all ${sidebarCollapsed ? 'lg:justify-center' : ''} ${
          item.active
            ? 'bg-brand-green text-white shadow-md shadow-brand-green/25'
            : 'text-stone-500 hover:bg-brand-green/10 hover:text-brand-greenDark dark:text-stone-300 dark:hover:bg-stone-700'
        }`}
      >
        <span className="shrink-0">{item.icon}</span>
        <span className={sidebarCollapsed ? 'lg:hidden' : ''}>{item.label}</span>
        {item.external && <span className={`ml-auto text-stone-300 ${sidebarCollapsed ? 'lg:hidden' : ''}`}><svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg></span>}
        {/* Tooltip when collapsed */}
        {sidebarCollapsed && (
          <span className="pointer-events-none absolute left-full ml-3 z-50 hidden lg:group-hover:block whitespace-nowrap rounded-lg bg-stone-900 text-white text-xs font-bold px-2.5 py-1.5 shadow-lg">{item.label}</span>
        )}
      </button>
    );

    const sidebarInner = (
      <>
        <div className={`flex items-center h-16 sm:h-20 px-4 ${sidebarCollapsed ? 'lg:justify-center lg:px-0' : ''}`}>
          <img src={logo} alt="CaterTots" className="h-9 w-auto object-contain dark:hidden" referrerPolicy="no-referrer" />
          <img src={logoKnockout} alt="CaterTots" className="hidden dark:block h-9 w-auto object-contain" referrerPolicy="no-referrer" />
        </div>
        <nav className="flex-1 overflow-y-auto custom-scrollbar px-3 py-2 flex flex-col gap-1">
          {adminNavGroups.map((g, gi) => (
            <div key={g.group || 'top'} className={gi > 0 ? 'mt-2' : ''}>
              {g.group && (
                sidebarCollapsed
                  ? <div className="hidden lg:block mx-3 my-2 border-t border-stone-100 dark:border-stone-700" />
                  : <p className="px-3 pt-2 pb-1 text-[10px] font-black uppercase tracking-widest text-stone-300 dark:text-stone-500">{g.group}</p>
              )}
              <div className="flex flex-col gap-1">{g.items.map(navBtn)}</div>
            </div>
          ))}
        </nav>
        <div className="p-3 border-t border-stone-100 dark:border-stone-700 mt-1">
          <button
            onClick={toggleSidebar}
            className="hidden lg:flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-extrabold text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
            title={sidebarCollapsed ? 'Expand' : 'Collapse'}
          >
            <span className="shrink-0">
              <svg className={`w-5 h-5 transition-transform ${sidebarCollapsed ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 19l-7-7 7-7m8 14l-7-7 7-7" /></svg>
            </span>
            <span className={sidebarCollapsed ? 'lg:hidden' : ''}>Collapse</span>
          </button>
        </div>
      </>
    );

    return (
      <div className="min-h-screen flex text-stone-800 font-sans dark:bg-stone-900 dark:text-stone-100">
        {/* Desktop sidebar */}
        <aside className={`hidden lg:flex flex-col fixed inset-y-0 left-0 z-40 bg-white dark:bg-stone-800 border-r border-stone-100 dark:border-stone-700 transition-[width] duration-200 ${railW}`}>
          {sidebarInner}
        </aside>

        {/* Mobile drawer */}
        {isMobileMenuOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <div className="absolute inset-0 bg-stone-900/40 backdrop-blur-sm" onClick={() => setIsMobileMenuOpen(false)} />
            <aside className="relative w-64 max-w-[80%] bg-white dark:bg-stone-800 border-r border-stone-100 dark:border-stone-700 flex flex-col animate-in slide-in-from-left duration-200">
              {sidebarInner}
            </aside>
          </div>
        )}

        {/* Content column */}
        <div className={`flex-1 min-w-0 flex flex-col transition-[padding] duration-200 ${sidebarCollapsed ? 'lg:pl-20' : 'lg:pl-64'}`}>
          {/* Slim top bar */}
          <header className="sticky top-0 z-30 bg-white/90 dark:bg-stone-800/90 backdrop-blur-md border-b border-stone-100 dark:border-stone-700 px-3 sm:px-6 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setIsMobileMenuOpen(true)}
                className="lg:hidden w-10 h-10 rounded-2xl bg-stone-100 hover:bg-stone-200 text-stone-700 flex items-center justify-center transition-colors dark:bg-stone-700 dark:text-stone-200 shrink-0"
                aria-label="Open menu"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" /></svg>
              </button>
              <h1 className="text-lg sm:text-xl font-black text-stone-800 dark:text-white font-display truncate">{activeAdminLabel}</h1>
            </div>
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <SupportChat user={user} userRole={userRole} />
              {userRole !== Role.STAFF && <SupportInboxButton userRole={userRole} onOpen={() => onSetAdminView?.('support')} />}
              {bellEl}
              {profileEl}
            </div>
          </header>

          <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 sm:py-8">
            {children}
          </main>

          <footer className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-8 text-center">
            <p className="text-xs text-stone-400 font-bold">Healthy school lunches, sorted. 🍎</p>
            <p className="text-[11px] text-stone-400 font-bold mt-1.5"><a href="/privacy" className="hover:text-brand-green">Privacy</a> · <a href="/terms" className="hover:text-brand-green">Terms</a></p>
            <SystemStatusLink />
          </footer>
        </div>

        {accountModalEl}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col text-stone-800 font-sans dark:bg-stone-900 dark:text-stone-100">
      <header className="sticky top-0 z-50 px-3 sm:px-6 pt-4 pb-2">
        <div className="max-w-7xl mx-auto bg-white/90 dark:bg-stone-800/90 backdrop-blur-md rounded-3xl shadow-lg shadow-brand-green/10 dark:shadow-none border border-white dark:border-stone-700 px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-3">

          {/* Brand */}
          <div
            className={`flex items-center gap-2.5 select-none shrink-0 ${canNavigateBrand ? 'cursor-pointer group' : 'cursor-default'}`}
            onClick={canNavigateBrand ? onOpenPlanner : undefined}
          >
            {/* Dark mode frames the logo in a small white chip so the colourful art pops. */}
            <img src={logo} alt="CaterTots" className="h-10 sm:h-12 w-auto object-contain group-hover:scale-105 transition-transform dark:hidden" referrerPolicy="no-referrer" />
            <img src={logoKnockout} alt="CaterTots" className="hidden dark:block h-10 sm:h-12 w-auto object-contain group-hover:scale-105 transition-transform" referrerPolicy="no-referrer" />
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
                title="Tots Club membership"
                aria-label="Tots Club membership"
                className="hidden sm:flex sm:w-auto h-11 sm:px-4 rounded-2xl bg-brand-red text-white items-center justify-center gap-1.5 shadow-md shadow-brand-red/30 hover:bg-red-600 hover:-translate-y-0.5 active:translate-y-0 transition-all shrink-0"
              >
                <svg className="w-5 h-5 shrink-0" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" /></svg>
                <span className="hidden sm:inline text-[11px] font-black uppercase tracking-widest whitespace-nowrap">Tots Club</span>
              </button>
            )}

            {userRole === Role.SCHOOL_ADMIN && user?.schoolCode && (
              <button
                onClick={copyAccessCode}
                title="Copy your parent access code"
                className="hidden sm:flex items-center gap-2 bg-brand-red text-white px-4 py-2.5 rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-md shadow-brand-red/30 hover:bg-red-600 hover:-translate-y-0.5 active:translate-y-0 transition-all"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                {codeCopied ? 'Copied!' : `Code: ${user.schoolCode}`}
              </button>
            )}

            {/* Live-support chat: customers get the chat bubble; admins get the inbox bubble.
                Kitchen staff handle no customer support, so they get neither. */}
            <SupportChat user={user} userRole={userRole} />
            {userRole === Role.PARENT && rewardsEl}
            {(userRole as Role) !== Role.STAFF && <SupportInboxButton userRole={userRole} onOpen={() => onSetAdminView?.('support')} />}

            {bellEl}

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

            {profileEl}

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
                className="w-full text-left px-3 py-2.5 mt-1 rounded-2xl bg-gradient-to-r from-brand-red to-red-500 text-white flex items-center gap-3 shadow-md shadow-brand-red/20"
              >
                <span className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" /></svg>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-black leading-tight">Join Tots Club</span>
                  <span className="block text-[11px] font-bold text-white/80 leading-tight">Cover every lunch — one simple price</span>
                </span>
                <svg className="w-4 h-4 shrink-0 text-white/70" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
              </button>
            )}
            {userRole === Role.SCHOOL_ADMIN && user?.schoolCode && (
              <button
                onClick={copyAccessCode}
                className="w-full text-left px-4 py-2.5 rounded-2xl text-sm font-extrabold text-white bg-brand-red flex items-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                {codeCopied ? 'Copied!' : `Access Code: ${user.schoolCode}`}
              </button>
            )}
          </div>
        )}
      </header>

      {accountModalEl}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 sm:py-8">
        {children}
      </main>

      {/* Footer */}
      <footer className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-8 text-center">
        <img src={logo} alt="CaterTots" className="h-9 w-auto object-contain mx-auto mb-2 dark:hidden" referrerPolicy="no-referrer" />
        <img src={logoKnockout} alt="CaterTots" className="hidden dark:block h-9 w-auto object-contain mx-auto mb-2" referrerPolicy="no-referrer" />
        <p className="text-xs text-stone-400 font-bold">Healthy school lunches, sorted. 🍎</p>
        <p className="text-[11px] text-stone-400 font-bold mt-1.5"><a href="/privacy" className="hover:text-brand-green">Privacy</a> · <a href="/terms" className="hover:text-brand-green">Terms</a></p>
        <SystemStatusLink />
      </footer>
    </div>
  );
};

export default Layout;
