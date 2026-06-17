
import React, { useState, useRef, useEffect } from 'react';
import { Role, ViewMode, AdminTab, User } from '../types';
import logo from '../src/assets/images/cater_tots_exact_logo_1781557893402.jpg';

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

const Layout: React.FC<LayoutProps> = ({ 
  children, 
  userRole, 
  setUserRole, 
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
  onLogout
}) => {
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  // Modal States
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // Edit Profile State
  const [editName, setEditName] = useState(user?.name || '');
  const [editEmail, setEditEmail] = useState(user?.email || '');
  const [editPhone, setEditPhone] = useState(user?.phone || '');
  
  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setIsProfileOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Sync state when user prop changes (e.g. role switch)
  useEffect(() => {
    setEditName(user?.name || '');
    setEditEmail(user?.email || '');
    setEditPhone(user?.phone || '');
  }, [user]);

  // Determine if parent has students (to gate access)
  const hasStudents = user.students && user.students.length > 0;

  // Helper to determine if Order Menu is active (includes planner, customizer, etc)
  const isOrderMenuActive = userRole === Role.PARENT && !['menu-view', 'history', 'checkout', 'membership'].includes(currentView);
  const isSchoolOrderActive = userRole === Role.SCHOOL_ADMIN && !['menu-view', 'history', 'checkout'].includes(currentView);

  // Define Admin Tabs with Role Permissions
  const allAdminTabs: { id: AdminTab; label: string; roles: Role[] }[] = [
    { id: 'dashboard', label: 'Dashboard', roles: [Role.SUPER_ADMIN, Role.ADMIN] },
    { id: 'menu', label: 'Menu', roles: [Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF] },
    { id: 'customers', label: 'Customers', roles: [Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF] },
    { id: 'reports', label: 'Reports', roles: [Role.SUPER_ADMIN, Role.ADMIN] },
  ];

  const getInitials = (name: string) => {
      return name ? name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() : 'U';
  };

  const handleSaveProfile = (e: React.FormEvent) => {
      e.preventDefault();
      onUpdateUser({ name: editName, email: editEmail, phone: editPhone });
      setShowProfileModal(false);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
      e.preventDefault();
      setShowSettingsModal(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-stone-50 text-stone-800 font-sans transition-colors duration-200 dark:bg-stone-900 dark:text-stone-100">
        <header className="relative z-50 px-4 md:px-6 pt-6 pb-2">
          <div className="max-w-7xl mx-auto bg-white/90 dark:bg-stone-800/90 backdrop-blur-md rounded-full shadow-lg shadow-stone-200/50 dark:shadow-none border border-white dark:border-stone-700 h-20 flex items-center justify-between px-6 transition-all">
            
            <div className="flex items-center gap-8">
              <div 
                className={`flex items-center gap-3 group select-none ${userRole === Role.PARENT && !hasStudents ? 'cursor-default' : 'cursor-pointer'}`}
                onClick={userRole === Role.PARENT && !hasStudents ? undefined : onOpenPlanner}
              >
                <img src={logo} alt="Cater Tots Too Logo" className="w-12 h-12 object-contain transform group-hover:scale-105 transition-transform" referrerPolicy="no-referrer" />
                <div className="flex flex-col">
                  <span className="text-xl font-black leading-none text-stone-800 dark:text-white tracking-tight font-display">Cater Tots Too</span>
                  <span className="text-[10px] font-bold tracking-wider text-orange-500 uppercase">Lunch Program</span>
                </div>
              </div>

              <nav className="hidden lg:flex items-center gap-2">
                {userRole === Role.PARENT && hasStudents && (
                  <>
                    <button 
                      onClick={onOpenPlanner}
                      className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${isOrderMenuActive ? 'bg-orange-100 text-orange-700 shadow-inner dark:bg-orange-900/30 dark:text-orange-400' : 'text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-700 dark:hover:text-stone-200'}`}
                    >
                      Order Menu
                    </button>
                    <button 
                      onClick={onOpenHistory}
                      className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${currentView === 'history' ? 'bg-orange-100 text-orange-700 shadow-inner dark:bg-orange-900/30 dark:text-orange-400' : 'text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-700 dark:hover:text-stone-200'}`}
                    >
                      History
                    </button>
                    <button 
                      onClick={onOpenMenu}
                      className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${currentView === 'menu-view' ? 'bg-orange-100 text-orange-700 shadow-inner dark:bg-orange-900/30 dark:text-orange-400' : 'text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-700 dark:hover:text-stone-200'}`}
                    >
                      Full Menu
                    </button>
                  </>
                )}

                {userRole === Role.SCHOOL_ADMIN && (
                   <>
                    <button 
                      onClick={onOpenPlanner}
                      className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${isSchoolOrderActive ? 'bg-orange-100 text-orange-700 shadow-inner dark:bg-orange-900/30 dark:text-orange-400' : 'text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-700 dark:hover:text-stone-200'}`}
                    >
                      New Order
                    </button>
                    <button 
                      onClick={onOpenMenu}
                      className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${currentView === 'menu-view' ? 'bg-orange-100 text-orange-700 shadow-inner dark:bg-orange-900/30 dark:text-orange-400' : 'text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-700 dark:hover:text-stone-200'}`}
                    >
                      Full Menu
                    </button>
                    <button 
                      onClick={onOpenHistory}
                      className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${currentView === 'history' ? 'bg-orange-100 text-orange-700 shadow-inner dark:bg-orange-900/30 dark:text-orange-400' : 'text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-700 dark:hover:text-stone-200'}`}
                    >
                      History
                    </button>
                   </>
                )}
                
                {(userRole === Role.ADMIN || userRole === Role.SUPER_ADMIN || userRole === Role.STAFF) && (
                   <>
                     {allAdminTabs.filter(tab => tab.roles.includes(userRole)).map(tab => (
                       <button
                         key={tab.id}
                         onClick={(e) => {
                             e.preventDefault();
                             if (onSetAdminView) onSetAdminView(tab.id as AdminTab);
                         }}
                         className={`px-4 py-2 rounded-full text-xs font-bold uppercase tracking-wide transition-all ${
                           currentAdminView === tab.id 
                             ? 'bg-orange-500 text-white shadow-md shadow-orange-500/20' 
                             : 'text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-700 dark:hover:text-stone-200'
                         }`}
                       >
                         {tab.label}
                       </button>
                     ))}
                   </>
                )}
              </nav>
            </div>

            <div className="flex items-center gap-3">
               {userRole === Role.PARENT && hasStudents && (
                  <button 
                      onClick={onOpenMembership}
                      className="hidden sm:flex items-center gap-2 bg-gradient-to-br from-yellow-300 via-amber-300 to-yellow-400 text-amber-900 px-5 py-2.5 rounded-full transition-all duration-300 font-black text-[10px] uppercase tracking-widest shadow-lg shadow-yellow-400/40 hover:shadow-yellow-400/60 border-2 border-white group relative overflow-hidden hover:-translate-y-0.5 active:translate-y-0 active:shadow-sm"
                    >
                      <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/50 to-transparent -translate-x-full group-hover:animate-shimmer"></div>
                      <svg className="w-3.5 h-3.5 relative z-10 group-hover:rotate-12 transition-transform duration-300" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                      </svg>
                      <span className="relative z-10">Tots Club</span>
                  </button>
               )}

               {((userRole === Role.PARENT && hasStudents) || userRole === Role.SCHOOL_ADMIN) && (
                  <button 
                    onClick={onOpenCart} 
                    className="relative w-10 h-10 rounded-full bg-orange-100 hover:bg-orange-200 text-orange-600 flex items-center justify-center transition-colors border border-orange-200 shadow-sm dark:bg-orange-900/30 dark:text-orange-400 dark:border-orange-800"
                    title="Your Bag"
                  >
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 11V7a4 4 0 11-8 0v4M5 9h14l1 12H4L5 9z" />
                      </svg>
                      {cartCount > 0 && (
                          <span className="absolute -top-1 -right-1 bg-orange-500 text-white text-[9px] font-black w-4 h-4 flex items-center justify-center rounded-full border-2 border-white shadow-sm">
                          {cartCount}
                          </span>
                      )}
                  </button>
               )}

              <div className="relative" ref={profileRef}>
                  <button 
                    onClick={() => setIsProfileOpen(!isProfileOpen)}
                    className="w-10 h-10 rounded-full bg-stone-100 hover:bg-stone-200 flex items-center justify-center text-stone-600 font-bold text-sm border border-stone-200 transition-colors dark:bg-stone-700 dark:text-stone-200 dark:border-stone-600 dark:hover:bg-stone-600"
                  >
                      {getInitials(user?.name || '')}
                  </button>

                  {isProfileOpen && (
                      <div className="absolute right-0 top-full mt-3 w-72 bg-white dark:bg-stone-800 rounded-3xl shadow-xl shadow-stone-200/50 dark:shadow-black/50 border border-stone-100 dark:border-stone-700 p-2 z-50 animate-in fade-in zoom-in-95 duration-200">
                          <div className="p-4 border-b border-stone-100 dark:border-stone-700 mb-2">
                              <p className="font-black text-stone-800 dark:text-white truncate font-display text-lg">{user?.name || 'User'}</p>
                              <p className="text-xs text-stone-400 truncate font-bold">{user?.email || 'No Email'}</p>
                              <span className="inline-block mt-2 px-2 py-0.5 rounded-md bg-stone-100 text-stone-500 text-[10px] font-black uppercase tracking-widest">{user?.role?.replace('_', ' ') || 'User'}</span>
                          </div>
                          <button 
                            onClick={() => { setIsProfileOpen(false); setShowProfileModal(true); }}
                            className="w-full text-left px-4 py-3 rounded-2xl text-sm font-bold text-stone-600 hover:bg-stone-50 dark:text-stone-300 dark:hover:bg-stone-700 transition-colors"
                          >
                              My Profile
                          </button>
                          <button 
                            onClick={() => { setIsProfileOpen(false); setShowSettingsModal(true); }}
                            className="w-full text-left px-4 py-3 rounded-2xl text-sm font-bold text-stone-600 hover:bg-stone-50 dark:text-stone-300 dark:hover:bg-stone-700 transition-colors"
                          >
                              Settings
                          </button>

                          {user.role === Role.SUPER_ADMIN && onSetAdminView && (
                               <button 
                                 onClick={() => { setIsProfileOpen(false); onSetAdminView('team'); }}
                                 className="w-full text-left px-4 py-3 rounded-2xl text-sm font-bold text-stone-600 hover:bg-stone-50 dark:text-stone-300 dark:hover:bg-stone-700 transition-colors"
                               >
                                   Team Management
                               </button>
                          )}

                          <div className="border-t border-stone-100 dark:border-stone-700 my-2"></div>
                          <button 
                            onClick={() => { setIsProfileOpen(false); if(onLogout) onLogout(); }}
                            className="w-full text-left px-4 py-3 rounded-2xl text-sm font-bold text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors"
                          >
                              Sign Out
                          </button>
                      </div>
                  )}
              </div>
            </div>
          </div>
        </header>

      {/* Profile Modal */}
      {showProfileModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-stone-900/20 backdrop-blur-sm">
            <div className="bg-white w-full max-w-lg rounded-[2rem] p-8 shadow-2xl animate-in zoom-in-95">
                <div className="flex justify-between items-center mb-8">
                    <h2 className="text-3xl font-black text-stone-800 font-display">Edit Profile</h2>
                    <button onClick={() => setShowProfileModal(false)} className="w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center text-stone-400 hover:bg-stone-200">✕</button>
                </div>
                <form onSubmit={handleSaveProfile} className="space-y-4">
                    <input 
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full bg-stone-50 border-none rounded-xl py-3 px-4 font-bold text-stone-800 placeholder:text-stone-400"
                        placeholder="Full Name"
                    />
                    <input 
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        className="w-full bg-stone-50 border-none rounded-xl py-3 px-4 font-bold text-stone-800 placeholder:text-stone-400"
                        placeholder="Email Address"
                        type="email"
                    />
                     <input 
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        className="w-full bg-stone-50 border-none rounded-xl py-3 px-4 font-bold text-stone-800 placeholder:text-stone-400"
                        placeholder="Phone Number"
                        type="tel"
                    />
                    <button type="submit" className="w-full py-4 bg-orange-500 text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-orange-600 transition-colors shadow-lg shadow-orange-500/30">Save Changes</button>
                </form>
            </div>
        </div>
      )}

      {/* Settings Modal */}
      {showSettingsModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-stone-900/20 backdrop-blur-sm">
            <div className="bg-white w-full max-w-lg rounded-[2rem] p-8 shadow-2xl animate-in zoom-in-95">
                 <div className="flex justify-between items-center mb-6">
                    <h2 className="text-2xl font-black text-stone-800 font-display">Settings</h2>
                    <button onClick={() => setShowSettingsModal(false)} className="w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center text-stone-400 hover:bg-stone-200">✕</button>
                </div>
                
                <form onSubmit={handleSaveSettings} className="space-y-6">
                     <div className="flex items-center justify-between p-4 bg-stone-50 rounded-2xl">
                         <span className="font-bold text-stone-600">Dark Mode</span>
                         <button type="button" onClick={onToggleTheme} className={`w-12 h-6 rounded-full p-1 transition-colors ${isDarkMode ? 'bg-orange-500' : 'bg-stone-200'}`}>
                             <div className={`w-4 h-4 bg-white rounded-full shadow-sm transition-transform ${isDarkMode ? 'translate-x-6' : ''}`}></div>
                         </button>
                     </div>

                     <div className="p-4 bg-stone-50 rounded-2xl">
                         <p className="text-xs font-bold text-stone-400 uppercase tracking-widest mb-2">App Info</p>
                         <p className="font-medium text-stone-600 text-sm">Version 1.2.0 (Beta)</p>
                     </div>

                     <button type="submit" className="w-full py-4 bg-orange-500 text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-orange-600 transition-colors shadow-lg shadow-orange-500/30">Save Settings</button>
                </form>
            </div>
          </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 md:px-6 py-8">
         {children}
      </main>

    </div>
  );
};

export default Layout;