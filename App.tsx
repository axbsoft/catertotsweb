
import React, { useState, useEffect, lazy, Suspense } from 'react';
import { User, Role, OrderDetail, BulkOrder, MenuItem, ViewMode, AdminTab, MealRating, Coupon, Announcement, AppNotification } from './types';
import { MENU_ITEMS, MENU_SCHEDULE, MOCK_USERS_SEED, MOCK_ORDERS_SEED, formatDateKey } from './constants';
import Layout from './components/Layout';
import Mascot from './components/Mascot';
import InstallPrompt from './components/InstallPrompt';
import GiftRevealPage from './components/GiftReveal';
import KitchenDisplay from './components/KitchenDisplay';
import TimeKiosk from './components/TimeKiosk';
import ForSchools from './components/ForSchools';
import { PrivacyPolicy, Terms } from './components/Legal';
import { autoEnablePush } from './services/pushService';
import AuthPage from './components/AuthPage';
// Role portals are code-split — a parent never downloads the admin panel (or recharts),
// and vice-versa. Each loads on demand behind the Suspense boundary below.
const AdminPanel = lazy(() => import('./components/AdminPanel').then(m => ({ default: m.AdminPanel })));
const ParentPortal = lazy(() => import('./components/ParentPortal'));
const SchoolPortal = lazy(() => import('./components/SchoolPortal'));
const DriverPortal = lazy(() => import('./components/DriverPortal'));
import { auth, db } from './lib/firebase';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc, getDoc, setDoc, collection, getDocs, writeBatch, deleteDoc, onSnapshot, updateDoc, query, where, limit } from 'firebase/firestore';
import { orderService } from './services/orderService';
import { marketingService } from './services/marketingService';
import { captureReferralFromUrl, getPendingReferrer, clearPendingReferrer, redeemReferral } from './services/referralService';
import { subscribeNotifications, markNotificationRead, markAllNotificationsRead } from './services/notificationService';

const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  // Branded success modal shown after a successful checkout/redirect (replaces alert()).
  const [successModal, setSuccessModal] = useState<string | null>(null);
  const [impersonatingAdmin, setImpersonatingAdmin] = useState<User | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  // Live in-app notification feed (the 🔔 bell) for the current user.
  useEffect(() => {
      if (!user?.id) { setNotifications([]); return; }
      const unsub = subscribeNotifications(user.id, setNotifications);
      return () => unsub();
  }, [user?.id]);

  // Show the unread count as a red badge on the installed app icon (PWA Badging API;
  // supported on installed PWAs incl. iOS 16.4+). No-op where unsupported.
  useEffect(() => {
      const nav = navigator as any;
      if (!('setAppBadge' in nav)) return;
      const unread = notifications.filter(n => !n.read).length;
      if (unread > 0) nav.setAppBadge(unread).catch(() => {});
      else nav.clearAppBadge?.().catch(() => {});
  }, [notifications]);

  // Stash any ?ref=<referrerId> from an invite link before the visitor signs up.
  useEffect(() => { captureReferralFromUrl(); }, []);

  // Open the Help & tutorials page when something (e.g. the chat header) asks for it.
  useEffect(() => {
    const openHelp = () => { if (user?.role === Role.PARENT || user?.role === Role.SCHOOL_ADMIN) setCurrentView('help'); };
    window.addEventListener('catertots:open-help', openHelp);
    return () => window.removeEventListener('catertots:open-help', openHelp);
  }, [user?.role]);

  // A label QR (?feedback=<orderId>) deep-links here to rate that meal. Stash the id
  // so it survives sign-in, then ParentPortal opens the rating once they're in.
  const [feedbackOrderId, setFeedbackOrderId] = useState<string | null>(null);
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const fb = sp.get('f') || sp.get('feedback');
    if (fb) { setFeedbackOrderId(fb); window.history.replaceState({}, document.title, window.location.pathname); }
  }, []);

  // App Data State
  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [bulkOrders, setBulkOrders] = useState<BulkOrder[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [menuSchedule, setMenuSchedule] = useState<Record<string, string[]>>({});
  // Days marked as "day off / holiday" (no service): date string (YYYY-MM-DD) → label.
  // Stored alongside the menu in daily_menus so it needs no extra collection/rules.
  const [holidays, setHolidays] = useState<Record<string, string>>({});
  // Admin/staff stream only recent orders live (date >= ordersSince) so the listener
  // doesn't load the whole collection. Reports widen this window on demand when an
  // older date range is picked (onNeedOrdersSince below). Default: last 120 days.
  const [ordersSince, setOrdersSince] = useState<string>(() => {
      const d = new Date(); d.setDate(d.getDate() - 120); return d.toISOString().slice(0, 10);
  });
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  
  // UI State
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [currentView, setCurrentView] = useState<ViewMode>('planner');
  // Bumped when the user taps the logo / Order Menu, so the parent portal returns to the
  // calendar home (closing any open day) even when already on the planner view.
  const [plannerHomeSignal, setPlannerHomeSignal] = useState(0);
  const [schoolSettingsSignal, setSchoolSettingsSignal] = useState(0);
  const [adminView, setAdminView] = useState<AdminTab>('dashboard');
  // Kitchen staff are limited to the operational tabs — keep them off admin-only tabs
  // (dashboard/reports/customers/marketing) even on first load (adminView defaults to
  // 'dashboard'). Allowed: kitchen, menu, my-time.
  useEffect(() => {
      if (user?.role === Role.STAFF && !['kitchen', 'mytime', 'guide'].includes(adminView)) {
          setAdminView('kitchen');
      }
  }, [user?.role, adminView]);

  // --- 1. AUTHENTICATION ---
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        if (impersonatingAdmin) return;

        const docRef = doc(db, 'users', firebaseUser.uid);
        const docSnap = await getDoc(docRef);
        
        if (docSnap.exists()) {
           // IMPORTANT: spread the stored data FIRST, then force `id` to the real
           // Firebase Auth UID. This guarantees user.id always matches request.auth.uid,
           // which the Firestore security rules check on every order read/write.
           setUser({ ...docSnap.data(), id: firebaseUser.uid } as User);
        } else {
           // Referral: just RECORD who invited them. No credit moves yet — the
           // reward is paid out server-side once they become a paying customer.
           const referrer = getPendingReferrer();
           const referredBy = referrer && referrer !== firebaseUser.uid ? referrer : undefined;
           clearPendingReferrer();

           const newUser: User = {
               id: firebaseUser.uid,
               email: firebaseUser.email || '',
               name: firebaseUser.displayName || 'New User',
               role: Role.PARENT,
               students: [],
               creditBalance: 0,
               ...(referredBy ? { referredBy } : {}),
           };
           try {
               await setDoc(doc(db, 'users', firebaseUser.uid), {
                   id: firebaseUser.uid,
                   email: firebaseUser.email || '',
                   name: firebaseUser.displayName || 'New User',
                   role: 'PARENT',
                   students: [],
                   creditBalance: 0,
                   createdAt: new Date().toISOString(),
                   ...(referredBy ? { referredBy } : {}),
               });
           } catch (e) {
               console.error("Proactive user creation in Firestore failed:", e);
           }
           setUser(newUser);
        }
      } else {
        // Signed out: drop the previous account's data so it can't briefly render
        // for the next account before its own listeners populate.
        setUser(null);
        setImpersonatingAdmin(null);
        setOrders([]);
        setBulkOrders([]);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [impersonatingAdmin]);

  // --- 1b. LIVE USER DOC ---
  // Keep the signed-in user's own data fresh in real time, so admin-side changes
  // (gift memberships, credit adjustments, referral rewards) show up immediately
  // without a reload. Skipped while an admin is impersonating someone.
  useEffect(() => {
      if (impersonatingAdmin || !user?.id) return;
      const uid = user.id;
      const unsub = onSnapshot(doc(db, 'users', uid), (snap) => {
          if (snap.exists()) setUser({ ...snap.data(), id: uid } as User);
      });
      return () => unsub();
  }, [user?.id, impersonatingAdmin]);

  // Automatically turn notifications on for a signed-in user (and keep the rotating
  // token fresh). It's a no-op if they've turned push off, the browser blocked it, or
  // we've already auto-prompted on this device — see autoEnablePush.
  useEffect(() => {
      if (!user?.id) return;
      autoEnablePush().then(ok => {
          // Record the opt-in on the profile so the "Turn on notifications" prompt
          // stops nagging across devices once they're enabled anywhere.
          if (ok && !user.pushEnabled) setDoc(doc(db, 'users', user.id), { pushEnabled: true }, { merge: true });
      });
  }, [user?.id]);

  // --- 2. DATA SUBSCRIPTIONS ---
  useEffect(() => {
      if (!user) return;
      const unsubscribe = onSnapshot(collection(db, "menu_items"), async (snapshot) => {
          if (snapshot.empty && (user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN || user.role === Role.STAFF)) {
              const batch = writeBatch(db);
              MENU_ITEMS.forEach(item => batch.set(doc(db, "menu_items", item.id), item));
              await batch.commit();
          } else {
              // Hide items the Sheets sync marked Active=FALSE (soft delete). This single
              // filter point keeps retired items out of every parent-facing surface; the
              // server (admin SDK) still reads the raw doc so historical orders price fine.
              setMenuItems(snapshot.docs.map(d => d.data() as MenuItem).filter(i => i.active !== false));
          }
      });
      return () => unsubscribe();
  }, [user]);

  // One-time seed of demo orders (admins only) — kept out of the live listener so a
  // bounded/empty recent window can never re-seed mock data over real orders.
  useEffect(() => {
      if (!user || (user.role !== Role.ADMIN && user.role !== Role.SUPER_ADMIN && user.role !== Role.STAFF)) return;
      (async () => {
          try {
              const probe = await getDocs(query(collection(db, "orders"), limit(1)));
              if (probe.empty) {
                  const batch = writeBatch(db);
                  MOCK_ORDERS_SEED.forEach(o => batch.set(doc(db, "orders", o.id), o));
                  await batch.commit();
              }
          } catch (e) { console.warn("orders seed check failed", e); }
      })();
  }, [user]);

  useEffect(() => {
      if (!user) return;
      let q;
      if (user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN || user.role === Role.STAFF) {
          // Recent orders only — widened on demand by reports (ordersSince).
          q = query(collection(db, "orders"), where("date", ">=", ordersSince));
      } else if (user.role === Role.PARENT) {
          q = query(collection(db, "orders"), where("userId", "==", user.id));
      } else {
          // School admins use bulk_orders, not parent orders — don't stream them.
          setOrders([]);
          return;
      }

      const unsubscribe = onSnapshot(q, (snapshot) => {
          setOrders(snapshot.docs.map(d => d.data() as OrderDetail));
      });
      return () => unsubscribe();
  }, [user, ordersSince]);

  useEffect(() => {
      if (!user) return;
      if (user.role !== Role.ADMIN && user.role !== Role.SUPER_ADMIN && user.role !== Role.STAFF) return;
      const seedUsersIfNeeded = async () => {
          const snapshot = await getDocs(query(collection(db, "users"), limit(2)));
          if (snapshot.size <= 1) {
              const batch = writeBatch(db);
              MOCK_USERS_SEED.forEach(u => batch.set(doc(db, "users", u.id), u));
              await batch.commit();
          }
      };
      seedUsersIfNeeded();
  }, [user]);

  useEffect(() => {
      if (!user) return;
      if (user.role !== Role.ADMIN && user.role !== Role.SUPER_ADMIN && user.role !== Role.STAFF && user.role !== Role.SCHOOL_ADMIN) return;
      
      let q;
      if (user.role === Role.SCHOOL_ADMIN) {
          q = query(collection(db, "bulk_orders"), where("schoolId", "==", user.schoolId || user.id));
      } else {
          q = collection(db, "bulk_orders");
      }

      const unsubscribe = onSnapshot(q, (snapshot) => {
          setBulkOrders(snapshot.docs.map(d => d.data() as BulkOrder));
      });
      return () => unsubscribe();
  }, [user]);



  useEffect(() => {
      if (!user) return;
      const unsubscribe = onSnapshot(collection(db, "daily_menus"), async (snapshot) => {
          if (snapshot.empty && (user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN || user.role === Role.STAFF)) {
              const batch = writeBatch(db);
              Object.entries(MENU_SCHEDULE).forEach(([date, items]) => {
                  batch.set(doc(db, "daily_menus", date), { items });
              });
              await batch.commit();
          } else {
              const newSchedule: Record<string, string[]> = {};
              const newHolidays: Record<string, string> = {};
              snapshot.forEach(doc => {
                  const data = doc.data();
                  newSchedule[doc.id] = data.items || [];
                  if (data.holiday) newHolidays[doc.id] = data.holidayLabel || 'Day Off';
              });
              setMenuSchedule(newSchedule);
              setHolidays(newHolidays);
          }
      });
      return () => unsubscribe();
  }, [user]);

  // Announcements (marketing banners/popups) — everyone who is signed in reads
  // these so they can show in the parent and school portals.
  useEffect(() => {
      if (!user) return;
      const unsubscribe = onSnapshot(collection(db, "announcements"), (snapshot) => {
          setAnnouncements(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Announcement)));
      }, () => setAnnouncements([]));
      return () => unsubscribe();
  }, [user]);

  // Coupons — only staff need the full list (for the Marketing tab). Parents
  // validate a single typed code via a direct getDoc, so they don't subscribe here.
  useEffect(() => {
      if (!user) return;
      if (user.role !== Role.ADMIN && user.role !== Role.SUPER_ADMIN && user.role !== Role.STAFF) return;
      const unsubscribe = onSnapshot(collection(db, "coupons"), (snapshot) => {
          setCoupons(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Coupon)));
      }, () => setCoupons([]));
      return () => unsubscribe();
  }, [user]);

  // --- 3. STRIPE SUCCESS REDIRECT PROCESSING ---
  useEffect(() => {
      if (!user || user.role !== Role.PARENT || orders.length === 0) return;

      const params = new URLSearchParams(window.location.search);
      const redirectStatus = params.get('redirect_status');

      if (redirectStatus === 'succeeded') {
          const sessionId = params.get('session_id');
          const pending = orders.filter(o => o.studentId && user.students?.some(s => s.id === o.studentId) && o.status === 'pending');
          // Nothing to do if there's no session and no pending orders.
          if (!sessionId && pending.length === 0) {
              window.history.replaceState({}, document.title, window.location.pathname);
              return;
          }
          const confirmAll = async () => {
              try {
                  // Prefer the secure server confirm (verifies real payment). It also
                  // applies a staged paid-meal upgrade when the session carries one.
                  let handled = false;
                  let pendingPayment = false;
                  if (sessionId) {
                      const r = await orderService.confirmPaidSession(sessionId);
                      handled = r.ok;
                      pendingPayment = !!r.pending;
                  }
                  // Only use the legacy client confirm when the server is unconfigured — never
                  // when the payment is still settling (pendingPayment), or we'd confirm unpaid.
                  if (!handled && !pendingPayment && pending.length > 0) {
                      await orderService.confirmOrders(pending.map(o => o.id), user);
                  }
                  // Safely clear the Stripe session parameters from URL
                  window.history.replaceState({}, document.title, window.location.pathname);
                  if (pendingPayment) {
                      setCurrentView('history');
                      setSuccessModal("Payment received! Your order will be confirmed automatically once the bank transfer clears (usually 1–3 business days).");
                  } else if (pending.length > 0) {
                      setCurrentView('history');
                      setSuccessModal("All set! Your lunch orders are confirmed and being scheduled. 🎉");
                  } else {
                      setCurrentView('planner');
                      setSuccessModal("All set! Your meal change has been updated.");
                  }
              } catch (e) {
                  console.error("Failed to process Stripe redirect:", e);
              }
          };
          confirmAll();
      }
  }, [user, orders]);

  // --- 3b. STRIPE SUCCESS REDIRECT FOR SCHOOL BULK ORDERS ---
  useEffect(() => {
      if (!user || user.role !== Role.SCHOOL_ADMIN || bulkOrders.length === 0) return;

      const params = new URLSearchParams(window.location.search);
      if (params.get('redirect_status') === 'succeeded') {
          const pending = bulkOrders.filter(o => o.schoolId === (user.schoolId || user.id) && o.status === 'pending');
          if (pending.length > 0) {
              const sessionId = params.get('session_id');
              const confirmAll = async () => {
                  try {
                      // Prefer the secure server confirm (verifies real payment); fall back to
                      // the client-side confirm only if the server isn't configured yet.
                      let handled = false;
                      let pendingPayment = false;
                      if (sessionId) {
                          const r = await orderService.confirmPaidSession(sessionId);
                          handled = r.ok;
                          pendingPayment = !!r.pending;
                      }
                      // Bank (ACH) payments settle in a few days — leave the orders pending and
                      // let the webhook confirm them on clearing. Never client-confirm unpaid.
                      if (!handled && !pendingPayment) {
                          await orderService.confirmBulkOrders(pending.map(o => o.id), user);
                      }
                      window.history.replaceState({}, document.title, window.location.pathname);
                      setCurrentView('history');
                      setSuccessModal(pendingPayment
                          ? "Bank payment received! Your orders will be confirmed automatically once the transfer clears (usually 1–3 business days)."
                          : "All set! Your bulk orders are confirmed. 🎉");
                  } catch (e) {
                      console.error("Failed to confirm bulk orders after redirect:", e);
                  }
              };
              confirmAll();
          } else {
              window.history.replaceState({}, document.title, window.location.pathname);
          }
      }
  }, [user, bulkOrders]);

  // --- 3c. STRIPE SUBSCRIPTION SUCCESS RETURN ---
  useEffect(() => {
      if (!user || user.role !== Role.PARENT) return;

      const params = new URLSearchParams(window.location.search);
      if (params.get('subscription') === 'success') {
          const plan = params.get('plan') as 'monthly' | 'semester' | 'annual' | null;
          const studentId = params.get('student');

          if (plan && studentId && user.students?.some(s => s.id === studentId)) {
              const renews = new Date();
              if (plan === 'annual') renews.setFullYear(renews.getFullYear() + 1);
              else if (plan === 'semester') renews.setMonth(renews.getMonth() + 5);
              else renews.setMonth(renews.getMonth() + 1);

              const updatedStudents = user.students.map(s =>
                  s.id === studentId
                      ? { ...s, subscription: { status: 'active', plan, renewsAt: renews.toISOString() } }
                      : s
              );
              handleUpdateUser({ students: updatedStudents });
              // Subscribing is a real paid signal — pay out any pending referral.
              redeemReferral().catch(() => {});
          }

          window.history.replaceState({}, document.title, window.location.pathname);
          setCurrentView('planner');
          alert('Welcome to the Cater Tots Club! Your lunch subscription is now active.');
      }
  }, [user]);


  // --- HANDLERS ---

  const handleLogout = () => {
      // Reset dismissed marketing banners so they show again on the next login.
      try { localStorage.removeItem('ct_dismissed_announcements'); } catch { /* ignore */ }
      signOut(auth);
  };

  // Firestore rejects `undefined` field values and throws synchronously, which previously
  // surfaced as "Error saving student" whenever a student had an unset optional field
  // (e.g. no taste profile → palette: undefined). Strip undefined deeply before writing;
  // with merge:true those keys are simply left untouched.
  const deepStripUndefined = (val: any): any => {
      if (Array.isArray(val)) return val.map(deepStripUndefined);
      if (val && typeof val === 'object') {
          const out: any = {};
          for (const [k, v] of Object.entries(val)) {
              if (v === undefined) continue;
              out[k] = deepStripUndefined(v);
          }
          return out;
      }
      return val;
  };

  const handleUpdateUser = (updates: Partial<User>) => {
      if (user) {
          const updated = { ...user, ...updates };
          setUser(updated);
          setDoc(doc(db, 'users', user.id), deepStripUndefined(updates), { merge: true }).catch(err => {
              console.error('Failed to persist user update:', err);
          });
      }
  };

  const handleAddOrder = async (order: OrderDetail) => {
      const orderWithUser = { ...order, userId: user?.id || order.userId };
      const originalOrders = [...orders];

      // Optimistic UI Update
      setOrders(prev => {
          const existingIndex = prev.findIndex(o => o.id === order.id);
          if (existingIndex > -1) {
              const newOrders = [...prev];
              newOrders[existingIndex] = orderWithUser;
              return newOrders;
          }
          return [...prev, orderWithUser];
      });

      try {
          await orderService.submitOrder(orderWithUser, user);
      } catch (error: any) {
          console.error("Failed to submit order:", error);
          setOrders(originalOrders);
          alert("Error saving order: " + (error instanceof Error ? error.message : String(error)));
      }
  };

  const handleAddMultipleOrders = async (newOrders: OrderDetail[]) => {
      const ordersWithUser = newOrders.map(o => ({ ...o, userId: user?.id || o.userId }));
      const originalOrders = [...orders];

      // Optimistic UI write
      setOrders(prev => {
          const next = [...prev];
          ordersWithUser.forEach(item => {
              const idx = next.findIndex(o => o.id === item.id);
              if (idx > -1) next[idx] = item;
              else next.push(item);
          });
          return next;
      });

      try {
          await orderService.submitMultipleOrders(ordersWithUser, user);
      } catch (error: any) {
          console.error("Failed to submit multiple orders:", error);
          setOrders(originalOrders);
          alert("Error saving orders: " + (error instanceof Error ? error.message : String(error)));
      }
  };

  // Like-for-like edit to an already-paid meal: updates contents but keeps it paid
  // at the same price (the security rules enforce price-unchanged). A normal submit
  // would reset it to "pending", so paid edits route through here instead.
  // Any edit to a paid (confirmed) meal — same-price swap, cheaper swap, or accepting
  // a menu-change replacement — is applied SERVER-side (it reprices from the live menu
  // and refunds any savings). A pricier swap returns { requiresPayment } so the portal
  // sends the parent to Stripe for the difference. The browser never rewrites a paid
  // order directly.
  const handleEditPaidOrder = async (order: OrderDetail, opts?: { menuChange?: boolean }) => {
      const res = await orderService.editPaidOrder(order, opts);
      if (res.ok) {
          // Trust the server's applied price (a menu-change swap is capped at what was paid).
          const appliedTotal = typeof res.totalPrice === 'number' ? res.totalPrice : order.totalPrice;
          setOrders(prev => prev.map(o => o.id === order.id ? { ...o, ...order, totalPrice: appliedTotal } : o));
          if (res.refund && res.refund > 0) {
              handleUpdateUser({ creditBalance: (user?.creditBalance || 0) + res.refund });
          }
      }
      return res;
  };

  const handleCancelOrder = async (id: string, fullCredit?: boolean, silent?: boolean) => {
      const orderToCancel = orders.find(o => o.id === id);

      if (orderToCancel && user) {
          // A day should only ever hold one active meal per student, but accidental duplicates
          // (e.g. a double-tapped save) can leave a second document behind that reappears on
          // reload. Cancel EVERY active order for this student+date so the day truly clears.
          const duplicates = orders.filter(o =>
              o.id !== id &&
              o.studentId === orderToCancel.studentId &&
              o.date === orderToCancel.date &&
              o.status !== 'cancelled'
          );
          const affectedIds = [id, ...duplicates.map(o => o.id)];

          // Optimistic UI update
          setOrders(prev => prev.map(o => affectedIds.includes(o.id) ? { ...o, status: 'cancelled' } : o));

          try {
              // Call secure service which handles status update AND refund. Pass the order the
              // user was shown so the credit issued matches the credit previewed in the dialog.
              const refundAmount = await orderService.cancelOrder(id, user, orderToCancel, fullCredit);

              // Silently clear any duplicate documents for the same day (no extra credit).
              for (const dup of duplicates) {
                  try {
                      await updateDoc(doc(db, 'orders', dup.id), { status: 'cancelled', refundAmount: 0 });
                  } catch (e) {
                      console.warn("Could not clear duplicate order", dup.id, e);
                  }
              }

              if (silent) {
                  // Auto-removal (e.g. an expired in-bag item) — no popups, but still credit
                  // a confirmed meal if one somehow qualified.
                  if (orderToCancel.status === 'confirmed' && refundAmount > 0) {
                      handleUpdateUser({ creditBalance: (user.creditBalance || 0) + refundAmount });
                  }
              } else if (orderToCancel.status !== 'confirmed') {
                  // Unpaid (in-bag) item — just removed, no credit involved.
                  alert("Removed from your bag.");
              } else if (refundAmount > 0) {
                  // Credit issued — update local balance optimistically (listener confirms).
                  handleUpdateUser({ creditBalance: (user.creditBalance || 0) + refundAmount });
                  alert(`Order cancelled. $${refundAmount.toFixed(2)} has been credited to your wallet.`);
              } else {
                  alert("Order cancelled. No credit is issued for same-day cancellations.");
              }

          } catch (error: any) {
              console.error("Error cancelling order:", error);
              // Revert optimistic update
              setOrders(prev => prev.map(o => affectedIds.includes(o.id) ? (orders.find(x => x.id === o.id) || o) : o));
              if (!silent) alert("Failed to cancel order: " + (error instanceof Error ? error.message : String(error)));
          }
      }
  };

  const handleConfirmOrders = async (creditUsed?: number) => {
      if (!user) return;
      
      const pendingIds = orders
        .filter(o => o.studentId && user.students?.some(s => s.id === o.studentId) && o.status === 'pending')
        .map(o => o.id);

      if (pendingIds.length === 0) return;

      try {
          // Prefer the secure server credit-confirm (it deducts the wallet server-side).
          // Fall back to the direct client path if the server isn't configured yet.
          const handled = await orderService.confirmWithCredit(pendingIds);
          if (!handled) {
              await orderService.confirmOrders(pendingIds, user, creditUsed);
              if (creditUsed && creditUsed > 0) {
                  const newBalance = Math.max(0, (user.creditBalance || 0) - creditUsed);
                  handleUpdateUser({ creditBalance: newBalance });
              }
          }
          setCurrentView('history');
      } catch (e: any) {
          console.error("Confirm failed", e);
          alert("Failed to confirm orders: " + (e instanceof Error ? e.message : String(e)));
      }
  };

  const handleRateOrder = async (id: string, ratings: Record<string, MealRating>) => {
      // Save the granular ratings
      await updateDoc(doc(db, 'orders', id), { itemRatings: ratings });
  };

  // A tappable notification (e.g. a menu-change alert) deep-links into the app. For a
  // parent we switch to the relevant portal view — the menu-change Keep/Cancel banner
  // lives on the planner, so they land right where they can act.
  const handleNotificationNavigate = (n: AppNotification) => {
      if (!n.link) return;
      // Staff/admin: deep-link to an admin tab (e.g. a new support message → Support).
      if (user?.role === Role.ADMIN || user?.role === Role.SUPER_ADMIN || user?.role === Role.STAFF) {
          const tabs = ['dashboard', 'menu', 'customers', 'reports', 'marketing', 'support'];
          if (tabs.includes(n.link)) setAdminView(n.link as AdminTab);
          return;
      }
      // Parents/schools.
      if (n.link === 'support-chat') { window.dispatchEvent(new CustomEvent('catertots:open-support-chat')); return; }
      // "Prepared for you" deep-link: prepared:<date>:<studentId> → open that student's
      // curated day so the restricted build-a-lunch (add-to-bag) page shows.
      if (n.link.startsWith('prepared:')) {
          const [, date, studentId] = n.link.split(':');
          setCurrentView('planner');
          setTimeout(() => window.dispatchEvent(new CustomEvent('catertots:open-prepared-day', { detail: { date, studentId } })), 0);
          return;
      }
      const allowed = ['planner', 'history', 'membership', 'menu-view', 'nutrition'];
      setCurrentView((allowed.includes(n.link) ? n.link : 'planner') as ViewMode);
  };

  const handleAddBulkOrder = async (order: BulkOrder) => {
      try {
          setBulkOrders(prev => {
              const existingIndex = prev.findIndex(o => o.id === order.id);
              if (existingIndex > -1) {
                  const newOrders = [...prev];
                  newOrders[existingIndex] = order;
                  return newOrders;
              }
              return [...prev, order];
          });
          await orderService.submitBulkOrder(order, user);
      } catch (error) {
          console.error("Failed to submit bulk order", error);
      }
  };

  const handleRemoveBulkOrder = async (id: string) => {
      const order = bulkOrders.find(o => o.id === id);
      if (!order) return;
      // A CONFIRMED/paid order can't be deleted (rules) — soft-cancel + refund via the server.
      if (order.status && order.status !== 'pending') {
          const res = await orderService.cancelBulkOrder(id);
          if (!res.ok) { alert(res.error || 'Could not cancel this delivery. Please contact CaterTots.'); return; }
          setBulkOrders(prev => prev.map(o => o.id === id ? { ...o, status: 'cancelled' } : o));
          if (res.refund && res.refund > 0) alert(`Delivery cancelled. $${res.refund.toFixed(2)} was added to your school wallet credit.`);
          return;
      }
      // A PENDING (in-cart, unpaid) order is just removed.
      setBulkOrders(prev => prev.filter(o => o.id !== id));
      try {
          await deleteDoc(doc(db, 'bulk_orders', id));
      } catch (e) {
          console.error(e);
          setBulkOrders(prev => prev.some(o => o.id === id) ? prev : [...prev, order]); // revert
          alert('Could not remove that order.');
      }
  };

  // School feedback: save the day's meal rating onto the bulk order.
  const handleRateBulkOrder = async (orderId: string, ratings: Record<string, MealRating>) => {
      setBulkOrders(prev => prev.map(o => o.id === orderId ? { ...o, itemRatings: ratings } : o));
      try {
          await updateDoc(doc(db, 'bulk_orders', orderId), { itemRatings: ratings });
      } catch (e) { console.error("Failed to save school feedback", e); }
  };
  
  const handleConfirmBulkOrders = async (creditUsed?: number) => {
      if (!user) return;
      const pendingIds = bulkOrders.filter(o => o.schoolId === (user.schoolId || user.id) && o.status === 'pending').map(o => o.id);

      try {
          // Prefer the secure server credit-confirm (deducts the wallet server-side);
          // fall back to the direct path if the server isn't configured yet.
          const handled = await orderService.confirmWithCredit(pendingIds, 'bulk_orders');
          if (!handled) {
              await orderService.confirmBulkOrders(pendingIds, user);
              if (creditUsed && creditUsed > 0) {
                  const newBalance = Math.max(0, (user.creditBalance || 0) - creditUsed);
                  handleUpdateUser({ creditBalance: newBalance });
              }
          }
          setCurrentView('history');
      } catch (e) {
          alert("Failed to confirm bulk orders.");
      }
  };

  const handleConfirmBulkOrdersByCheck = async (poNumber?: string): Promise<{ ok: boolean; error?: string }> => {
      if (!user) return { ok: false };
      const pendingIds = bulkOrders.filter(o => o.schoolId === (user.schoolId || user.id) && o.status === 'pending').map(o => o.id);
      if (pendingIds.length === 0) return { ok: false, error: 'No pending orders to place.' };
      const res = await orderService.confirmByCheck(pendingIds, poNumber);
      if (res.ok) setCurrentView('history');
      return res;
  };

  // Strip undefined (setDoc throws on it) — optional editor fields like portion,
  // kitchenNotes, parLevel, packStyle are undefined when unset.
  const handleUpdateMenuItem = async (item: MenuItem) => {
      await setDoc(doc(db, 'menu_items', item.id), deepStripUndefined(item), { merge: true });
  };

  const handleAddMenuItem = async (item: MenuItem) => {
      await setDoc(doc(db, 'menu_items', item.id), deepStripUndefined(item));
  };

  const handleDeleteMenuItem = async (id: string) => {
      await deleteDoc(doc(db, 'menu_items', id));
  };

  const handleUpdateSchedule = async (date: string, items: string[]) => {
      // Merge so it never clobbers a day-off flag stored on the same doc.
      await setDoc(doc(db, 'daily_menus', date), { items }, { merge: true });
  };

  // Mark/clear a day as a day off (holiday). Stored on the global daily_menus doc for
  // that date so parents and schools both see it. Pass null to clear.
  const handleSetHoliday = async (date: string, label: string | null) => {
      await setDoc(
          doc(db, 'daily_menus', date),
          label ? { holiday: true, holidayLabel: label } : { holiday: false, holidayLabel: null },
          { merge: true }
      );
  };

  // --- MARKETING (coupons + announcements) ---
  const handleSaveCoupon = async (coupon: Coupon) => {
      try { await marketingService.saveCoupon(coupon); }
      catch (e: any) { alert("Failed to save coupon: " + (e?.message || e)); }
  };
  const handleDeleteCoupon = async (id: string) => {
      try { await marketingService.deleteCoupon(id); }
      catch (e: any) { alert("Failed to delete coupon: " + (e?.message || e)); }
  };
  const handleSaveAnnouncement = async (a: Announcement) => {
      try { await marketingService.saveAnnouncement(a); }
      catch (e: any) { alert("Failed to save announcement: " + (e?.message || e)); }
  };
  const handleDeleteAnnouncement = async (id: string) => {
      try { await marketingService.deleteAnnouncement(id); }
      catch (e: any) { alert("Failed to delete announcement: " + (e?.message || e)); }
  };



  const handleImpersonate = async (userId: string) => {
      try {
          const docRef = doc(db, 'users', userId);
          const docSnap = await getDoc(docRef);
          if (docSnap.exists()) {
              const impersonatedUser = { id: userId, ...docSnap.data() } as User;
              if (!impersonatingAdmin && user) setImpersonatingAdmin(user);
              setUser(impersonatedUser);
              if (impersonatedUser.role === Role.PARENT || impersonatedUser.role === Role.SCHOOL_ADMIN) {
                  setCurrentView('planner');
              } else {
                  setAdminView('dashboard');
              }
          } else {
              alert("User not found.");
          }
      } catch (error) {
          console.error("Impersonation failed:", error);
          alert("Failed to impersonate user.");
      }
  };

  const handleStopImpersonating = () => {
      if (impersonatingAdmin) {
          setUser(impersonatingAdmin);
          setImpersonatingAdmin(null);
          setAdminView('customers');
      }
  };

  // Public gift-card success/reveal page — works logged-out (the buyer may be a guest
  // who purchased on the marketing site).
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/gift')) return <GiftRevealPage />;
  // PIN-gated kitchen production board (wall tablet/TV) — works logged-out.
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/kitchen')) return <KitchenDisplay />;
  // Front-desk time-clock kiosk (shared tablet) — works logged-out.
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/timeclock')) return <TimeKiosk />;
  // Public "digital sales room" for schools — marketing page, works logged-out.
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/for-schools')) return <ForSchools />;
  // Public legal pages — works logged-out (linked from the footer + emails).
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/privacy')) return <PrivacyPolicy />;
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/terms')) return <Terms />;

  if (loading) return (
    <div className="h-screen flex flex-col items-center justify-center bg-stone-50 gap-3">
      <Mascot pose="loading" size={130} bob alt="" />
      <p className="text-stone-400 font-bold animate-pulse">Cooking things up…</p>
    </div>
  );
  if (!user) return <AuthPage onLogin={() => {}} />;

  const cartCount = user.role === Role.SCHOOL_ADMIN 
    ? bulkOrders.filter(o => o.schoolId === (user.schoolId || user.id) && o.status === 'pending').length
    : orders.filter(o => o.studentId && user.students?.some(s => s.id === o.studentId) && o.status === 'pending').length;

  return (
      <>
        {impersonatingAdmin && (
            <div className="bg-indigo-600 text-white px-6 py-3 flex justify-between items-center relative z-[100] shadow-xl animate-in slide-in-from-top-full duration-300">
                <div className="flex items-center gap-3">
                    <div className="w-2.5 h-2.5 rounded-full bg-white animate-pulse shadow-[0_0_10px_rgba(255,255,255,0.8)]"></div>
                    <p className="text-sm font-medium">Viewing as <span className="font-bold text-white ml-1">{user?.name || 'User'}</span> <span className="text-indigo-200 text-xs uppercase tracking-wider ml-2">({user?.role})</span></p>
                </div>
                <button 
                    onClick={handleStopImpersonating}
                    className="bg-white text-indigo-700 px-5 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-indigo-50 transition-all shadow-lg active:scale-95 flex items-center gap-2"
                >
                    <span>Exit View</span>
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
            </div>
        )}
        <InstallPrompt />
        {successModal && (
          <div className="fixed inset-0 z-[3000] bg-black/50 flex items-center justify-center p-4 animate-in fade-in" onClick={() => setSuccessModal(null)}>
            <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-sm p-8 text-center animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
              <Mascot pose="success" size={150} bob className="mx-auto mb-3" alt="" />
              <h2 className="text-2xl font-black text-stone-800 font-display mb-2">Woohoo!</h2>
              <p className="text-stone-500 font-medium text-sm leading-relaxed mb-6">{successModal}</p>
              <button onClick={() => setSuccessModal(null)} className="px-8 py-3 bg-brand-green hover:bg-brand-greenDark text-white font-black rounded-2xl uppercase text-xs tracking-widest transition-colors">Done</button>
            </div>
          </div>
        )}
        <Layout
            key={user.id}
            userRole={user.role}
            user={user}
            onUpdateUser={handleUpdateUser}
            cartCount={cartCount}
            onOpenPlanner={() => { setCurrentView('planner'); setPlannerHomeSignal(n => n + 1); }}
            onOpenMenu={() => setCurrentView('menu-view')}
            onOpenHistory={() => setCurrentView('history')}
            onOpenNutrition={() => setCurrentView('nutrition')}
            onOpenCart={() => setCurrentView('checkout')}
            onOpenMembership={() => setCurrentView('membership')}
            onOpenHelp={() => setCurrentView('help')}
            currentView={currentView}
            currentAdminView={adminView}
            onSetAdminView={setAdminView}
            isDarkMode={isDarkMode}
            onToggleTheme={() => setIsDarkMode(!isDarkMode)}
            onLogout={handleLogout}
            onOpenSchoolSettings={() => setSchoolSettingsSignal(n => n + 1)}
            notifications={notifications}
            onMarkNotificationRead={markNotificationRead}
            onMarkAllNotificationsRead={() => markAllNotificationsRead(notifications.filter(n => !n.read).map(n => n.id))}
            onNotificationNavigate={handleNotificationNavigate}
        >
            {user.role === Role.PARENT && user.requestedRole === 'SCHOOL_ADMIN' && (
                <div className="max-w-lg mx-auto mt-10 bg-white rounded-[2rem] border border-stone-100 shadow-xl p-8 sm:p-10 text-center animate-in fade-in slide-in-from-bottom-4">
                    <div className="w-16 h-16 rounded-2xl bg-indigo-100 flex items-center justify-center text-3xl mx-auto mb-5">🏫</div>
                    <h2 className="text-2xl font-black text-stone-800 font-display mb-2">Your school account is under review</h2>
                    <p className="text-stone-500 font-medium text-sm leading-relaxed mb-6">
                        Thanks for signing up{user.schoolName ? `, ${user.schoolName}` : ''}! Our team is reviewing your details and setting up your menu and parent access code. We’ll email <b className="text-stone-700">{user.email}</b> as soon as your school portal is live.
                    </p>
                    <button onClick={handleLogout} className="px-6 py-3 bg-stone-900 text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-black transition-colors">Sign out</button>
                </div>
            )}

            <Suspense fallback={<div className="py-24 text-center text-stone-400 font-bold animate-in fade-in">Loading…</div>}>
            {user.role === Role.PARENT && user.requestedRole !== 'SCHOOL_ADMIN' && (
                <ParentPortal
                    user={user}
                    orders={orders}
                    onAddOrder={handleAddOrder}
                    onAddMultipleOrders={handleAddMultipleOrders}
                    onEditPaidOrder={handleEditPaidOrder}
                    onCancelOrder={handleCancelOrder}
                    onConfirmOrders={handleConfirmOrders}
                    onRateOrder={handleRateOrder}
                    viewMode={currentView}
                    setViewMode={setCurrentView}
                    homeSignal={plannerHomeSignal}
                    menuItems={menuItems}
                    menuSchedule={menuSchedule}
                    holidays={holidays}
                    onUpdateUser={handleUpdateUser}
                    announcements={announcements}
                    feedbackOrderId={feedbackOrderId}
                    onFeedbackHandled={() => setFeedbackOrderId(null)}
                />
            )}

            {user.role === Role.SCHOOL_ADMIN && (
                <SchoolPortal
                    user={user}
                    schoolSettingsSignal={schoolSettingsSignal}
                    bulkOrders={bulkOrders}
                    onAddBulkOrder={handleAddBulkOrder}
                    onRemoveBulkOrder={handleRemoveBulkOrder}
                    onRateBulkOrder={handleRateBulkOrder}
                    onConfirmBulkOrders={handleConfirmBulkOrders}
                    onPayByCheck={handleConfirmBulkOrdersByCheck}
                    viewMode={currentView}
                    setViewMode={setCurrentView}
                    menuItems={menuItems}
                    menuSchedule={menuSchedule}
                    holidays={holidays}
                    onUpdateUser={handleUpdateUser}
                    announcements={announcements}
                />
            )}

            {user.role === Role.DRIVER && (
                <DriverPortal user={user} />
            )}

            {(user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN || user.role === Role.STAFF) && (
                <AdminPanel
                    currentUser={user}
                    orders={orders}
                    bulkOrders={bulkOrders}
                    menuItems={menuItems}
                    menuSchedule={menuSchedule}
                    holidays={holidays}
                    onSetHoliday={handleSetHoliday}
                    onUpdateMenuItem={handleUpdateMenuItem}
                    onAddMenuItem={handleAddMenuItem}
                    onDeleteMenuItem={handleDeleteMenuItem}
                    onUpdateSchedule={handleUpdateSchedule}
                    activeTab={adminView}
                    onImpersonate={handleImpersonate}
                    onNeedOrdersSince={(d) => setOrdersSince(prev => (d && d < prev ? d : prev))}
                    onSetActiveTab={setAdminView}
                    coupons={coupons}
                    announcements={announcements}
                    onSaveCoupon={handleSaveCoupon}
                    onDeleteCoupon={handleDeleteCoupon}
                    onSaveAnnouncement={handleSaveAnnouncement}
                    onDeleteAnnouncement={handleDeleteAnnouncement}
                />
            )}
            </Suspense>
        </Layout>
      </>
  );
};

export default App;
