
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { BulkOrder, BulkOrderItem, MenuItem, ViewMode, PortionSize, User, Announcement, Coupon, MealRating } from '../types';
import { SCHOOLS, formatDateKey, MENU_ITEMS as STATIC_MENU_ITEMS, isSchoolOnBreak, portionPrice, foldStandardsIntoMenu, priceBulkLines, CARD_SURCHARGE_PCT, REMIT_TO } from '../constants';
import { stripeService } from '../services/stripeService';
import { marketingService, evaluateCoupon } from '../services/marketingService';
import { validateSchoolCode, ensureSchoolDirectory } from '../services/schoolService';
import Announcements from './Announcements';
import SchoolTeam from './SchoolTeam';
import SchoolAgreementModal, { printAgreement } from './SchoolAgreement';
import { AddressAutocompleteInput } from './AddressAutocompleteInput';
import HelpCenter from './HelpCenter';
import { SchoolAgreement } from '../types';
import { auth } from '../lib/firebase';
import usdaOrganicSeal from '../src/assets/images/Organic_Certification[1].webp';

interface SchoolPortalProps {
  user: User;
  schoolSettingsSignal?: number;
  bulkOrders: BulkOrder[];
  onAddBulkOrder: (order: BulkOrder) => void;
  onRemoveBulkOrder: (orderId: string) => void;
  onRateBulkOrder?: (orderId: string, ratings: Record<string, MealRating>) => void;
  onConfirmBulkOrders: (creditUsed?: number) => void;
  onPayByCheck?: (poNumber?: string) => Promise<{ ok: boolean; error?: string }>; // pay-by-check (invoice) confirm
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  menuItems: MenuItem[];
  menuSchedule: Record<string, string[]>;
  holidays?: Record<string, string>;
  onUpdateUser: (updates: Partial<User>) => void;
  announcements?: Announcement[];
}

// Small item box used in the bulk-fill grid. Pure (depends only on its props), so
// it lives at module scope to keep a stable identity and avoid remounting on every
// SchoolPortal render.
const MenuItemBox: React.FC<{ item?: MenuItem, subtext?: string, isEmpty?: boolean }> = ({ item, subtext, isEmpty = false }) => (
    <div className={`flex items-center gap-3 p-2 rounded-xl border min-w-[180px] h-full ${isEmpty ? 'border-dashed border-stone-200 bg-stone-50/50' : 'bg-white border-stone-200 shadow-sm'}`}>
        {isEmpty ? (
            <div className="w-10 h-10 rounded-lg bg-stone-100 flex items-center justify-center text-lg">🍽️</div>
        ) : (
            <img src={item?.image} className="w-10 h-10 rounded-lg object-cover bg-stone-100" />
        )}
        <div className="flex-1 min-w-0">
            <div className={`font-bold text-xs truncate ${isEmpty ? 'text-stone-400' : 'text-stone-800'}`}>{item?.name || 'Standard Sides'}</div>
            <div className={`text-[10px] font-bold truncate ${isEmpty ? 'text-stone-300' : 'text-stone-500'}`}>{subtext || (isEmpty ? 'Fruit & Veggie' : item?.category)}</div>
        </div>
    </div>
);

const SchoolPortal: React.FC<SchoolPortalProps> = ({
  user,
  schoolSettingsSignal,
  bulkOrders,
  onAddBulkOrder,
  onRemoveBulkOrder,
  onRateBulkOrder,
  onConfirmBulkOrders,
  onPayByCheck,
  viewMode,
  setViewMode,
  menuItems,
  menuSchedule,
  holidays = {},
  onUpdateUser,
  announcements = []
}) => {
  // Fold the school's own certification (e.g. Organic) into its menu once, so every price,
  // total, picker and image across the bulk builder/checkout reflects it automatically.
  const ITEMS = useMemo(
      () => foldStandardsIntoMenu(menuItems.length > 0 ? menuItems : STATIC_MENU_ITEMS, user.dietaryCertifications || []),
      [menuItems, user.dietaryCertifications]
  );
  const getItem = (id: string) => ITEMS.find(i => i.id === id);
  // A contracted flat per-meal rate (e.g. low-income/family-style school). When set, bulk
  // orders bill this per standard meal instead of per item — see priceBulkLines.
  const flatMealPrice = Number(user.flatMealPrice) > 0 ? Number(user.flatMealPrice) : 0;

  // Calendar State — start on the current month.
  const [currentMonth, setCurrentMonth] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [calendarView, setCalendarView] = useState<'month' | 'week' | 'list'>('month');

  // Coupon / promo code state for the checkout bag.
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [couponError, setCouponError] = useState('');
  const [couponChecking, setCouponChecking] = useState(false);

  const couponDiscountFor = (subtotal: number): number => {
      if (!appliedCoupon) return 0;
      const res = evaluateCoupon(appliedCoupon, { subtotal, audience: 'school' });
      return res.ok ? res.discount : 0;
  };

  const handleApplyCoupon = async (subtotal: number) => {
      setCouponError('');
      const code = couponInput.trim();
      if (!code) return;
      setCouponChecking(true);
      try {
          const res = await marketingService.validateCoupon(code, { subtotal, audience: 'school' });
          if (res.ok && res.coupon) { setAppliedCoupon(res.coupon); setCouponError(''); }
          else { setAppliedCoupon(null); setCouponError(res.reason || "That code isn't valid."); }
      } catch {
          setAppliedCoupon(null); setCouponError('Could not check that code. Please try again.');
      } finally {
          setCouponChecking(false);
      }
  };

  const handleRemoveCoupon = () => { setAppliedCoupon(null); setCouponInput(''); setCouponError(''); };

  // Menu View State
  const [viewItemDetails, setViewItemDetails] = useState<MenuItem | null>(null);

  // History View State
  const [expandedMonths, setExpandedMonths] = useState<Set<string>>(new Set());
  // Which history order row is expanded to show its itemized breakdown.
  const [expandedHistoryOrderId, setExpandedHistoryOrderId] = useState<string | null>(null);

  // School Profile Edit State
  const [showSchoolModal, setShowSchoolModal] = useState(false);
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [editSchoolName, setEditSchoolName] = useState('');
  const [editSchoolAddress, setEditSchoolAddress] = useState('');
  // Exact drop-off coordinates from the Places pick on the address field (null until picked).
  const [editSchoolLat, setEditSchoolLat] = useState<number | null>(null);
  const [editSchoolLng, setEditSchoolLng] = useState<number | null>(null);
  const [editSchoolPhone, setEditSchoolPhone] = useState('');
  const [editSchoolCode, setEditSchoolCode] = useState('');
  const [editYearStart, setEditYearStart] = useState('');
  const [editYearEnd, setEditYearEnd] = useState('');
  // Live availability of the parent access code (must be unique across schools).
  const [codeStatus, setCodeStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');

  // First-run onboarding (until the school year is set, we can't tell when they're on break).
  const needsOnboarding = !user.schoolYearStart;
  const [onbName, setOnbName] = useState(user.schoolName || '');
  const [onbAddress, setOnbAddress] = useState(user.schoolAddress || '');
  const [onbLat, setOnbLat] = useState<number | null>(user.schoolLat ?? null);
  const [onbLng, setOnbLng] = useState<number | null>(user.schoolLng ?? null);
  const [onbPhone, setOnbPhone] = useState(user.schoolPhone || '');
  const [onbContactName, setOnbContactName] = useState(user.name || '');
  const [onbContactPhone, setOnbContactPhone] = useState(user.phone || '');
  const [onbYearStart, setOnbYearStart] = useState('');
  const [onbYearEnd, setOnbYearEnd] = useState('');
  const [onbError, setOnbError] = useState('');

  // Day Detail State
  const [dayCart, setDayCart] = useState<Record<string, { regular: number, junior: number, super: number }>>({});
  const [dayNotes, setDayNotes] = useState('');
  const [serviceStyle, setServiceStyle] = useState<'boxed' | 'family'>('boxed');

  // Quick Fill State
  // Bulk Fill counts, keyed by date → entreeId → { regular, junior } so a single day
  // can carry quantities for each entrée choice (e.g. 100 Jr of A + 200 Reg of B).
  const [quickFillCounts, setQuickFillCounts] = useState<Record<string, Record<string, { regular: number, junior: number, super: number }>>>({});
  const [globalQuickFill, setGlobalQuickFill] = useState({ regular: '', junior: '', super: '' });
  const [globalServiceStyle, setGlobalServiceStyle] = useState<'boxed' | 'family'>('boxed');
  
  // Row Refs for Quick Fill Scrolling (Matching Parent Portal structure)
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});

  // Checkout State
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [useCredits, setUseCredits] = useState(true);
  const [checkPo, setCheckPo] = useState(''); // optional PO number for pay-by-check invoices
  // How this school pays bulk orders (set by CaterTots admin). 'bank'/'card' are fixed;
  // 'both' (or unset) lets them choose at checkout. Card payments add a processing fee.
  const billingMethod = user.billingMethod || 'both';
  const canPayBank = billingMethod === 'bank' || billingMethod === 'both';
  const canPayCard = billingMethod === 'card' || billingMethod === 'both';
  const canPayCheck = !!user.allowCheck; // invoice / Net-30, set by CaterTots admin
  // Block new pay-by-check orders while a prior invoice is past due (server enforces too).
  const overdueInvoice = bulkOrders.find(o => o.status === 'confirmed' && o.paymentStatus === 'invoiced' && o.dueDate && new Date(o.dueDate) < new Date());

  // Filtered Item Lists
  const allSides = useMemo(() => ITEMS.filter(i => i.category === 'side' || i.category === 'snack'), [ITEMS]);
  const allDrinks = useMemo(() => ITEMS.filter(i => i.category === 'drink'), [ITEMS]);

  // Determine the active school details
  const assignedSchool = useMemo(() => {
     const match = SCHOOLS.find(s => s.name === user.schoolName);
     
     const defaultName = user.schoolName || 'My School';
     const defaultCode = user.schoolCode || (match ? match.code : defaultName.split(' ')[0].toUpperCase() + '2024');
     const defaultAddress = user.schoolAddress || (match ? match.address : 'Registered School Address');
     const defaultPhone = user.schoolPhone || (match ? match.phone : '') || '(555) 123-4567';

     return {
         id: user.schoolId || user.id,
         name: defaultName,
         code: defaultCode, 
         address: defaultAddress, 
         phone: defaultPhone,
         minOrderRequirement: match ? match.minOrderRequirement : 0 
    };
  }, [user]);

  const activeSchoolId = assignedSchool.id;

  // Open the school Edit Profile modal when triggered from the account dropdown. The
  // modal lives in the planner render, so return there first — otherwise on the
  // checkout/history/menu views (which early-return) the click would do nothing.
  useEffect(() => {
      if (schoolSettingsSignal) { setViewMode('planner'); setShowSchoolModal(true); }
  }, [schoolSettingsSignal]);

  // --- Service agreement (e-sign) ---
  const [agreement, setAgreement] = useState<SchoolAgreement | null>(null);
  const [agreementHistory, setAgreementHistory] = useState<SchoolAgreement[]>([]);
  const [showAgreement, setShowAgreement] = useState(false);
  const [signingAgreement, setSigningAgreement] = useState(false);
  const loadAgreement = async () => {
      try {
          const token = await auth.currentUser?.getIdToken();
          const r = await fetch('/api/school/agreement', { headers: token ? { Authorization: `Bearer ${token}` } : {} });
          const d = await r.json();
          setAgreement(d?.agreement || null);
          setAgreementHistory(Array.isArray(d?.history) ? d.history : []);
      } catch { /* ignore */ }
  };
  useEffect(() => { loadAgreement(); }, [user?.id]);

  // Keep this school's PUBLIC directory entry in sync (name/code/certs/year) so parents
  // can find & verify it at signup without reading the full admin profile. Self-heals
  // existing schools on login and updates whenever these fields change.
  useEffect(() => {
    if (!user.schoolName) return;
    ensureSchoolDirectory({
      id: user.schoolId || user.id,
      schoolName: user.schoolName,
      schoolCode: user.schoolCode,
      dietaryCertifications: user.dietaryCertifications,
      schoolYearStart: user.schoolYearStart,
      schoolYearEnd: user.schoolYearEnd,
    });
  }, [user.id, user.schoolId, user.schoolName, user.schoolCode, user.schoolYearStart, user.schoolYearEnd, JSON.stringify(user.dietaryCertifications || [])]);
  const signAgreement = async (signerName: string, signerTitle: string) => {
      setSigningAgreement(true);
      try {
          const token = await auth.currentUser?.getIdToken();
          const r = await fetch('/api/school/agreement', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ action: 'sign', signerName, signerTitle }) });
          const d = await r.json().catch(() => ({}));
          if (r.ok && d.ok) { await loadAgreement(); setShowAgreement(false); }
          else alert(d.error || 'Could not sign the agreement.');
      } catch { alert('Could not sign the agreement.'); }
      finally { setSigningAgreement(false); }
  };
  const agreementPending = !!agreement && agreement.status !== 'signed';

  // Sync edit state with assigned school
  useEffect(() => {
      if (showSchoolModal) {
          setEditSchoolName(assignedSchool.name);
          setEditSchoolAddress(assignedSchool.address);
          setEditSchoolLat(user.schoolLat ?? null);
          setEditSchoolLng(user.schoolLng ?? null);
          setEditSchoolPhone(assignedSchool.phone || '');
          setEditSchoolCode(assignedSchool.code);
          setEditYearStart(user.schoolYearStart ? user.schoolYearStart.slice(0, 10) : '');
          setEditYearEnd(user.schoolYearEnd ? user.schoolYearEnd.slice(0, 10) : '');
      }
  }, [showSchoolModal, assignedSchool]);

  // Sync Day Cart when selecting a day
  useEffect(() => {
    if (selectedDay) {
        const dateStr = formatDateKey(selectedDay);
        const existing = bulkOrders.find(o => o.date === dateStr && o.status !== 'cancelled');
        
        if (existing) {
            const newCart: Record<string, { regular: number, junior: number, super: number }> = {};
            existing.items.forEach(item => {
                if (!newCart[item.itemId]) newCart[item.itemId] = { regular: 0, junior: 0, super: 0 };
                if (item.portionSize === 'Junior') newCart[item.itemId].junior = item.quantity;
                else if (item.portionSize === 'Super') newCart[item.itemId].super = item.quantity;
                else newCart[item.itemId].regular = item.quantity;
            });
            setDayCart(newCart);
            setDayNotes(existing.notes || '');
            setServiceStyle(existing.serviceStyle || 'boxed');
        } else {
            setDayCart({});
            setDayNotes('');
            setServiceStyle('boxed');
        }
    }
  }, [selectedDay, bulkOrders]);

  // Reset Quick Fill when entering view
  useEffect(() => {
      if (viewMode === 'quick-fill') {
          setQuickFillCounts({});
          setGlobalQuickFill({ regular: '', junior: '', super: '' });
          // We can keep default service style as boxed, or reset it.
          setGlobalServiceStyle('boxed');
          
          // Pre-populate with existing orders if any — split back out per entrée.
          const initialCounts: Record<string, Record<string, { regular: number, junior: number, super: number }>> = {};
          daysInMonth.forEach(day => {
              const dateStr = formatDateKey(day);
              const existing = bulkOrders.find(o => o.date === dateStr && o.status !== 'cancelled');
              if (existing) {
                  const perEntree: Record<string, { regular: number, junior: number, super: number }> = {};
                  existing.items.forEach(i => {
                      const mi = ITEMS.find(x => x.id === i.itemId);
                      if (!mi || mi.category !== 'entree') return; // only entrées carry counts
                      if (!perEntree[i.itemId]) perEntree[i.itemId] = { regular: 0, junior: 0, super: 0 };
                      if (i.portionSize === 'Junior') perEntree[i.itemId].junior += i.quantity;
                      else if (i.portionSize === 'Super') perEntree[i.itemId].super += i.quantity;
                      else perEntree[i.itemId].regular += i.quantity;
                  });
                  if (Object.keys(perEntree).length > 0) initialCounts[dateStr] = perEntree;
              }
          });
          setQuickFillCounts(initialCounts);
      }
  }, [viewMode]);

  // Expand most recent month in history by default
  useEffect(() => {
      if (viewMode === 'history' && bulkOrders.length > 0) {
          const sorted = [...bulkOrders].sort((a,b) => b.date.localeCompare(a.date));
          if (sorted.length > 0) {
              const d = new Date(sorted[0].date);
              const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
              setExpandedMonths(new Set([key]));
          }
      }
  }, [viewMode, bulkOrders]);

  // Live-check parent access code availability as the school edits it.
  useEffect(() => {
      if (!showSchoolModal) { setCodeStatus('idle'); return; }
      const code = editSchoolCode.trim().toUpperCase();
      if (!code || code === (user.schoolCode || '').toUpperCase()) { setCodeStatus('idle'); return; }
      let cancelled = false;
      setCodeStatus('checking');
      const t = setTimeout(async () => {
          const r = await validateSchoolCode(code);
          if (cancelled) return;
          setCodeStatus(r.valid && r.schoolId && r.schoolId !== user.id ? 'taken' : 'available');
      }, 350);
      return () => { cancelled = true; clearTimeout(t); };
  }, [editSchoolCode, showSchoolModal, user.id, user.schoolCode]);

  const toggleMonthExpansion = (monthKey: string) => {
      const newSet = new Set(expandedMonths);
      if (newSet.has(monthKey)) newSet.delete(monthKey);
      else newSet.add(monthKey);
      setExpandedMonths(newSet);
  };

  const handleSaveOnboarding = (e: React.FormEvent) => {
      e.preventDefault();
      setOnbError('');
      if (!onbName.trim()) { setOnbError('Please enter your school name.'); return; }
      if (!onbYearStart || !onbYearEnd) { setOnbError('Please set when your school year starts and ends.'); return; }
      if (onbYearEnd <= onbYearStart) { setOnbError('The end date must be after the start date.'); return; }
      onUpdateUser({
          schoolName: onbName.trim(),
          schoolAddress: onbAddress.trim(),
          ...(onbLat != null && onbLng != null ? { schoolLat: onbLat, schoolLng: onbLng } : {}),
          schoolPhone: onbPhone.trim(),
          name: onbContactName.trim() || user.name,
          phone: onbContactPhone,
          schoolYearStart: new Date(onbYearStart + 'T00:00:00').toISOString(),
          schoolYearEnd: new Date(onbYearEnd + 'T23:59:59').toISOString(),
      });
  };

  const handleSaveSchoolProfile = async (e: React.FormEvent) => {
      e.preventDefault();
      const code = editSchoolCode.trim().toUpperCase();
      if (!code) { alert('The parent access code cannot be empty.'); return; }
      // Enforce code uniqueness across schools (skip the check if it's unchanged).
      if (code !== (user.schoolCode || '').toUpperCase()) {
          setCodeStatus('checking');
          const r = await validateSchoolCode(code);
          if (r.valid && r.schoolId && r.schoolId !== user.id) {
              setCodeStatus('taken');
              alert(`The code "${code}" is already used by another school. Please choose a different one.`);
              return;
          }
          setCodeStatus('available');
      }
      onUpdateUser({
          schoolName: editSchoolName,
          schoolAddress: editSchoolAddress,
          ...(editSchoolLat != null && editSchoolLng != null ? { schoolLat: editSchoolLat, schoolLng: editSchoolLng } : {}),
          schoolPhone: editSchoolPhone,
          schoolCode: code,
          // Account contact (name / phone / mailing address) is edited in Account & Settings.
          ...(editYearStart ? { schoolYearStart: new Date(editYearStart + 'T00:00:00').toISOString() } : {}),
          ...(editYearEnd ? { schoolYearEnd: new Date(editYearEnd + 'T23:59:59').toISOString() } : {}),
      });
      setShowSchoolModal(false);
  };

  const getDailyMenuIds = (dateStr: string) => {
      if (holidays[dateStr]) return []; // a day off is never orderable
      const globalKey = dateStr;
      const schoolKey = `${dateStr}::${activeSchoolId}`;
      const globalItems = (menuSchedule[globalKey] || []) as string[];
      const specificItems = (menuSchedule[schoolKey] || []) as string[];
      return specificItems.length > 0 ? specificItems : globalItems;
  };
  // Label for an empty day: the day-off/holiday name if the kitchen marked one, else the fallback.
  const dayOffLabel = (dateStr: string, fallback: string) => holidays[dateStr] || fallback;

  // --- Calendar Helpers ---
  const handlePrevDate = () => {
      const newDate = new Date(currentMonth);
      if (calendarView === 'week') newDate.setDate(newDate.getDate() - 7);
      else newDate.setMonth(newDate.getMonth() - 1);
      setCurrentMonth(newDate);
  };

  const handleNextDate = () => {
      const newDate = new Date(currentMonth);
      if (calendarView === 'week') newDate.setDate(newDate.getDate() + 7);
      else newDate.setMonth(newDate.getMonth() + 1);
      setCurrentMonth(newDate);
  };

  const daysInMonth = useMemo(() => {
      const days = [];
      const year = currentMonth.getFullYear();
      const month = currentMonth.getMonth();
      const date = new Date(year, month, 1);
      while(date.getMonth() === month) {
          if (date.getDay() !== 0 && date.getDay() !== 6) days.push(new Date(date));
          date.setDate(date.getDate() + 1);
      }
      return days;
  }, [currentMonth]);

  const daysInWeek = useMemo(() => {
      const days = [];
      const current = new Date(currentMonth);
      const day = current.getDay();
      const diff = current.getDate() - day; 
      const sunday = new Date(current.setDate(diff));
      for(let i=0; i<7; i++) {
          const d = new Date(sunday);
          d.setDate(sunday.getDate() + i);
          if (d.getDay() !== 0 && d.getDay() !== 6) days.push(d);
      }
      return days;
  }, [currentMonth]);

  const viewTitle = useMemo(() => {
      if (calendarView === 'week') {
          // Derive the Mon–Fri range straight from the displayed week so it's always
          // correct — not from daysInWeek, which drops past days (a previous week would
          // be empty and wrongly fall back to "Current Week").
          const sunday = new Date(currentMonth);
          sunday.setDate(currentMonth.getDate() - currentMonth.getDay());
          const start = new Date(sunday); start.setDate(sunday.getDate() + 1); // Monday
          const end = new Date(sunday); end.setDate(sunday.getDate() + 5);     // Friday
          return `${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} - ${end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
      }
      return currentMonth.toLocaleDateString('en-US', { month: 'long' });
  }, [calendarView, currentMonth]);

  // Opening the Week view should land on the week that contains TODAY, not the
  // first week of the month (currentMonth is pinned to the 1st for the month grid).
  useEffect(() => {
      if (calendarView === 'week') setCurrentMonth(new Date());
  }, [calendarView]);

  // Opening the List view should scroll today's row into view.
  useEffect(() => {
      if (calendarView !== 'list') return;
      const todayStr = formatDateKey(new Date());
      const t = setTimeout(() => {
          document.getElementById(`school-list-day-${todayStr}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
      return () => clearTimeout(t);
  }, [calendarView, currentMonth]);

  // --- FEEDBACK (rate the day's meal once the service day is over, after 3pm) ---
  const isMealOver = (dateStr: string): boolean => {
      const [y, m, d] = dateStr.split('-').map(Number);
      if (!y) return false;
      return new Date() > new Date(y, m - 1, d, 15, 0, 0, 0);
  };
  // The main entrée delivered that day (what feedback is recorded against).
  const bulkEntreeId = (order: BulkOrder): string | undefined => {
      const entreeItem = order.items.map(i => ITEMS.find(m => m.id === i.itemId)).find(m => m?.category === 'entree');
      return entreeItem?.id;
  };
  const rateBulkMeal = (order: BulkOrder, rating: MealRating) => {
      const key = bulkEntreeId(order);
      if (!key || !onRateBulkOrder) return;
      const next = { ...(order.itemRatings || {}) };
      if (next[key] === rating) delete next[key]; else next[key] = rating;
      onRateBulkOrder(order.id, next);
  };
  const SCHOOL_RATINGS: { v: MealRating; emoji: string; label: string }[] = [
      { v: 'liked', emoji: '😋', label: 'Kids loved it' },
      { v: 'neutral', emoji: '😐', label: 'It was okay' },
      { v: 'disliked', emoji: '🤢', label: 'Not a hit' },
  ];
  const renderSchoolRating = (order: BulkOrder) => {
      const key = bulkEntreeId(order);
      const current = key ? order.itemRatings?.[key] : undefined;
      return (
          <div className="flex items-center justify-center gap-1.5" onClick={(e) => e.stopPropagation()}>
              {SCHOOL_RATINGS.map(o => (
                  <button
                      key={o.v}
                      onClick={() => rateBulkMeal(order, o.v)}
                      title={o.label}
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-base transition-all cursor-pointer ${current === o.v ? 'bg-orange-100 ring-2 ring-orange-300 scale-110' : 'bg-stone-100 grayscale opacity-60 hover:opacity-100 hover:grayscale-0 hover:bg-stone-200 hover:scale-110 active:scale-95'}`}
                  >
                      {o.emoji}
                  </button>
              ))}
          </div>
      );
  };

  // --- Detail View Logic ---
  const handleUpdateQty = (itemId: string, type: 'regular' | 'junior' | 'super', value: string) => {
      const qty = parseInt(value) || 0;
      setDayCart(prev => {
          const existing = prev[itemId] || { regular: 0, junior: 0, super: 0 };
          return {
            ...prev,
            [itemId]: {
                ...existing,
                [type]: qty
            }
          };
      });
  };

  const handleSaveDayOrder = () => {
      if (!selectedDay) return;
      const dateStr = formatDateKey(selectedDay);
      
      const items: BulkOrderItem[] = [];
      Object.entries(dayCart).forEach(([itemId, counts]) => {
          const c = counts as { regular: number, junior: number, super: number };
          if (c.regular > 0) items.push({ itemId, quantity: c.regular, portionSize: 'Regular' });
          if (c.junior > 0) items.push({ itemId, quantity: c.junior, portionSize: 'Junior' });
          if (c.super > 0) items.push({ itemId, quantity: c.super, portionSize: 'Super' });
      });

      if (items.length === 0) {
           const existing = bulkOrders.find(o => o.date === dateStr);
           if (existing) onRemoveBulkOrder(existing.id);
           setSelectedDay(null);
           return;
      }

      const totalPrice = priceBulkLines(items, getItem, { serviceStyle, flatMealPrice }).total;

      const existing = bulkOrders.find(o => o.date === dateStr);

      const newOrder: BulkOrder = {
          id: existing ? existing.id : Math.random().toString(36).substr(2, 9),
          schoolId: activeSchoolId,
          date: dateStr,
          createdAt: existing ? existing.createdAt : new Date().toISOString(), // Track transaction time
          items,
          status: 'pending',
          totalPrice,
          notes: dayNotes,
          serviceStyle
      };

      onAddBulkOrder(newOrder);
      setSelectedDay(null);
  };

  const currentStats = useMemo(() => {
      // Flatten the {regular,junior,super} cart map into priced lines, then run the shared
      // pricer so the live total matches saveDayCart, the server, and the receipt exactly.
      const lines: { itemId: string; portionSize: PortionSize; quantity: number }[] = [];
      (Object.entries(dayCart) as [string, { regular: number; junior: number; super: number }][]).forEach(([itemId, c]) => {
          if (c.regular > 0) lines.push({ itemId, portionSize: 'Regular', quantity: c.regular });
          if (c.junior > 0) lines.push({ itemId, portionSize: 'Junior', quantity: c.junior });
          if (c.super > 0) lines.push({ itemId, portionSize: 'Super', quantity: c.super });
      });
      const r = priceBulkLines(lines, getItem, { serviceStyle, flatMealPrice });
      return { totalQty: r.totalQty, itemTotal: r.mealsSubtotal + r.extrasSubtotal, mealsSubtotal: r.mealsSubtotal, surcharge: r.surcharge, grandTotal: r.total, meals: r.meals, flat: r.flat };
  }, [dayCart, ITEMS, serviceStyle, flatMealPrice]);


  // --- Quick Fill Logic ---
  const handleQuickFillCountChange = (dateStr: string, entreeId: string, type: 'regular' | 'junior' | 'super', val: string) => {
      const num = parseInt(val) || 0;
      setQuickFillCounts(prev => {
          const day = { ...(prev[dateStr] || {}) };
          const cur = { ...(day[entreeId] || { regular: 0, junior: 0, super: 0 }) };
          cur[type] = num;
          day[entreeId] = cur;
          return { ...prev, [dateStr]: day };
      });
  };

  const applyGlobalQuickFill = () => {
      const reg = parseInt(globalQuickFill.regular) || 0;
      const jr = parseInt(globalQuickFill.junior) || 0;
      const sup = parseInt(globalQuickFill.super) || 0;

      const newCounts: Record<string, Record<string, { regular: number, junior: number, super: number }>> = {};

      // "Apply to All" fills each day's PRIMARY (first) entrée — alternates stay at 0
      // so the totals don't accidentally double up on multi-choice days.
      daysInMonth.forEach(day => {
          const dateStr = formatDateKey(day);
          const menuIds = getDailyMenuIds(dateStr);
          const firstEntreeId = menuIds.find(id => ITEMS.find(i => i.id === id && i.category === 'entree'));
          if (firstEntreeId) {
              newCounts[dateStr] = { [firstEntreeId]: { regular: reg, junior: jr, super: sup } };
          }
      });

      setQuickFillCounts(newCounts);
  };

  const saveQuickFill = () => {
      // Generate Bulk Orders for all days with counts — one line item per entrée + portion.
      Object.entries(quickFillCounts).forEach(([dateStr, perEntree]) => {
          const items: BulkOrderItem[] = [];

          Object.entries(perEntree).forEach(([entreeId, c]) => {
              const counts = c as { regular: number, junior: number, super: number };
              if (!ITEMS.find(i => i.id === entreeId && i.category === 'entree')) return;
              if (counts.regular > 0) { items.push({ itemId: entreeId, quantity: counts.regular, portionSize: 'Regular' }); }
              if (counts.junior > 0) { items.push({ itemId: entreeId, quantity: counts.junior, portionSize: 'Junior' }); }
              if (counts.super > 0) { items.push({ itemId: entreeId, quantity: counts.super, portionSize: 'Super' }); }
          });

          if (items.length === 0) return;

          const totalPrice = priceBulkLines(items, getItem, { serviceStyle: globalServiceStyle, flatMealPrice }).total;

          const existing = bulkOrders.find(o => o.date === dateStr);

          const order: BulkOrder = {
              id: existing ? existing.id : Math.random().toString(36).substr(2, 9),
              schoolId: activeSchoolId,
              date: dateStr,
              createdAt: existing ? existing.createdAt : new Date().toISOString(), // Track transaction time
              items,
              status: existing ? existing.status : 'pending',
              totalPrice,
              serviceStyle: globalServiceStyle
          };

          onAddBulkOrder(order);
      });

      setViewMode('checkout');
  };

  // --- Payment / Checkout Logic ---
  const handlePaymentProcessing = async (method: 'bank' | 'card') => {
    setPaymentError('');

    const pendingOrders = bulkOrders.filter(o => o.status === 'pending');
    const ordersSubtotal = pendingOrders.reduce((a, b) => a + b.totalPrice, 0);
    const couponDiscount = couponDiscountFor(ordersSubtotal);
    const afterCoupon = Math.max(0, ordersSubtotal - couponDiscount);

    // Calculate how much needs to be paid via Stripe
    const userCredit = user.creditBalance || 0;

    // Check if user wants to use credits (credit applies to the meal, not the card fee).
    const effectiveCredit = useCredits ? userCredit : 0;
    const creditToUse = Math.min(afterCoupon, effectiveCredit);
    // Card fee is 3% of the NET amount charged to the card (after credit) — mirrors the server.
    const netCardAmount = afterCoupon - creditToUse;
    const cardFee = method === 'card' ? Math.round(netCardAmount * CARD_SURCHARGE_PCT * 100) / 100 : 0;
    const amountToCharge = netCardAmount + cardFee;

    if (amountToCharge > 0) {
        // Redirect to Stripe's hosted Checkout page. On success Stripe returns to
        // the app with ?redirect_status=succeeded, which App.tsx uses to confirm
        // the pending bulk orders.
        setIsProcessingPayment(true);
        const pendingIds = pendingOrders.map(o => o.id);
        const successUrl = `${window.location.origin}/?redirect_status=succeeded&session_id={CHECKOUT_SESSION_ID}`;
        const cancelUrl = `${window.location.origin}/?redirect_status=cancelled`;

        const fmtDate = (d: string) => new Date(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
        const school = user.schoolName || 'School';

        // Break each bulk order into one line item per menu item (name x qty).
        // A "Boxed service" line absorbs any surcharge so the lines sum to totalPrice.
        const lineItems: { name: string; amount: number; image?: string; description?: string }[] = [];
        const metadata: Record<string, string> = {
            order_count: String(pendingOrders.length),
            type: 'bulk',
            uid: user.id,                     // school admin (server confirms against this)
            creditUsed: String(creditToUse),  // wallet credit applied (server deducts this)
        };
        if (appliedCoupon && couponDiscount > 0) {
            metadata.couponCode = appliedCoupon.code;
            metadata.couponDiscount = String(couponDiscount);
        }
        let metaIdx = 0;

        // Price each line at the right portion (Regular/Junior/Super). ITEMS is already
        // folded for the school's certification, so portionPrice reflects Organic too —
        // this mirrors the server's priceBulkOrder so the breakdown matches the charge.
        const portionTag = (p: PortionSize) => p === 'Junior' ? ' (Jr)' : p === 'Super' ? ' (Super)' : '';

        pendingOrders.forEach(o => {
            // Flat-rate school: bill one "Meal × N" line per day (standard meals included),
            // plus any emergency meals at their own price — mirrors the server's priceBulkOrder.
            if (flatMealPrice > 0) {
                let meals = 0, flatSum = 0;
                o.items.forEach(it => {
                    const item = ITEMS.find(m => m.id === it.itemId);
                    if (!item) return;
                    if (item.isEmergency) {
                        const lineAmt = portionPrice(item, it.portionSize) * it.quantity;
                        flatSum += lineAmt;
                        lineItems.push({ name: `🚨 ${item.name}${portionTag(it.portionSize)} ×${it.quantity}`, description: `${school} · ${fmtDate(o.date)}`, amount: lineAmt, image: item.image });
                        metaIdx += 1;
                        metadata[`item_${metaIdx}`] = `${school} | ${o.date} | ${item.name} | ${it.portionSize} | qty ${it.quantity}`;
                    } else if (item.category === 'entree') {
                        meals += it.quantity;
                    }
                });
                if (meals > 0) {
                    const mealAmt = Math.round(meals * flatMealPrice * 100) / 100;
                    flatSum += mealAmt;
                    lineItems.push({ name: `${school} · ${fmtDate(o.date)} · Meal ×${meals}`, description: `Flat $${flatMealPrice.toFixed(2)}/meal`, amount: mealAmt });
                    metaIdx += 1;
                    metadata[`item_${metaIdx}`] = `${school} | ${o.date} | Flat meals | qty ${meals} @ ${flatMealPrice.toFixed(2)}`;
                }
                // Boxed packaging is a separate add-on on top of the flat rate.
                const boxed = Math.max(0, Number((o.totalPrice - flatSum).toFixed(2)));
                if (boxed > 0) lineItems.push({ name: `${school} · ${fmtDate(o.date)} · Boxed service`, amount: boxed });
                return;
            }
            let itemsSum = 0;
            o.items.forEach(it => {
                const item = ITEMS.find(m => m.id === it.itemId);
                const unit = item ? portionPrice(item, it.portionSize) : 0;
                const lineAmt = unit * it.quantity;
                itemsSum += lineAmt;
                lineItems.push({
                    name: `${item?.name || 'Item'}${portionTag(it.portionSize)} ×${it.quantity}`,
                    description: `${school} · ${fmtDate(o.date)}`,
                    amount: lineAmt,
                    image: item?.image,
                });
                metaIdx += 1;
                metadata[`item_${metaIdx}`] = `${school} | ${o.date} | ${item?.name || 'Item'} | ${it.portionSize} | qty ${it.quantity}`;
            });
            const surcharge = Math.max(0, Number((o.totalPrice - itemsSum).toFixed(2)));
            if (surcharge > 0) {
                lineItems.push({ name: `${school} · ${fmtDate(o.date)} · Boxed service`, amount: surcharge });
            }
        });

        const res = await stripeService.createCheckoutSession({
            lineItems,
            creditAmount: creditToUse,
            discountAmount: couponDiscount,
            couponCode: appliedCoupon?.code,
            orderIds: pendingIds,
            successUrl,
            cancelUrl,
            metadata,
            paymentMethod: method,
        });

        if (res.url) {
            window.location.href = res.url;
        } else {
            setPaymentError(res.error || 'Could not start Stripe checkout. Please try again.');
            setIsProcessingPayment(false);
        }
    } else {
        setIsProcessingPayment(true);
        // Fully covered by credit
        await new Promise(r => setTimeout(r, 800));
        onConfirmBulkOrders(creditToUse);
        setIsProcessingPayment(false);
    }
  };

  // Pay by check: place the order on invoice (Net 30) — no Stripe, no fee, no credit.
  const handlePayByCheck = async () => {
      if (!onPayByCheck) return;
      const pending = bulkOrders.filter(o => o.status === 'pending');
      if (pending.length === 0) return;
      const total = pending.reduce((a, b) => a + b.totalPrice, 0);
      if (!confirm(`Place this order on invoice for $${total.toFixed(2)}? You'll receive an invoice due in 30 days — mail your check to CaterTots.`)) return;
      setIsProcessingPayment(true);
      setPaymentError('');
      try {
          const res = await onPayByCheck(checkPo.trim() || undefined);
          if (!res.ok) setPaymentError(res.error || 'Could not place the order on invoice. Please try again or contact CaterTots.');
          else setCheckPo('');
      } catch {
          setPaymentError('Could not place the order on invoice.');
      } finally {
          setIsProcessingPayment(false);
      }
  };


  // Open a print-friendly invoice for a pay-by-check order (groups all deliveries that
  // share the same invoice number into one document).
  const printInvoice = (inv: BulkOrder) => {
      const group = inv.invoiceNumber ? bulkOrders.filter(o => o.invoiceNumber === inv.invoiceNumber) : [inv];
      const orders = (group.length ? group : [inv]).slice().sort((a, b) => a.date.localeCompare(b.date));
      const total = orders.reduce((a, b) => a + (b.totalPrice || 0), 0);
      const esc = (s: any) => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));
      const fmt = (d?: string) => d ? new Date(d.length <= 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
      const rows = orders.map(o => {
          const meals = o.items.reduce((a, i) => a + i.quantity, 0);
          return `<tr><td>${esc(fmt(o.date))} delivery</td><td style="text-align:center">${meals}</td><td style="text-align:center">${esc(o.serviceStyle === 'family' ? 'Family' : 'Boxed')}</td><td style="text-align:right">$${(o.totalPrice || 0).toFixed(2)}</td></tr>`;
      }).join('');
      const w = window.open('', '_blank', 'width=800,height=900');
      if (!w) return;
      w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Invoice ${esc(inv.invoiceNumber || '')}</title>
<style>
  *{box-sizing:border-box} body{font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c1917;margin:0;padding:40px;font-size:14px}
  .head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #16a34a;padding-bottom:16px;margin-bottom:24px}
  h1{font-size:28px;margin:0;color:#16a34a;letter-spacing:-.5px} .muted{color:#78716c} .right{text-align:right}
  .box{display:flex;justify-content:space-between;gap:24px;margin-bottom:24px}
  .box h3{font-size:10px;text-transform:uppercase;letter-spacing:1.5px;color:#a8a29e;margin:0 0 6px}
  table{width:100%;border-collapse:collapse;margin-top:8px} th{font-size:10px;text-transform:uppercase;letter-spacing:1px;color:#a8a29e;text-align:left;border-bottom:2px solid #e7e5e4;padding:8px 6px}
  td{padding:10px 6px;border-bottom:1px solid #f5f5f4} .total{font-size:22px;font-weight:800;text-align:right;margin-top:16px}
  .terms{margin-top:28px;padding:16px;background:#fafaf9;border-radius:12px;font-size:13px;color:#57534e}
  .due{display:inline-block;background:#fef2f2;color:#dc2626;font-weight:800;padding:4px 10px;border-radius:8px}
  @media print{body{padding:0}}
</style></head><body>
  <div class="head">
    <div><h1>${esc(REMIT_TO.name)}</h1><div class="muted">${REMIT_TO.addressLines.map(esc).join('<br>')}${REMIT_TO.email ? '<br>' + esc(REMIT_TO.email) : ''}</div></div>
    <div class="right"><h1 style="color:#1c1917">INVOICE</h1><div class="muted">${esc(inv.invoiceNumber || '')}<br>Issued ${esc(fmt(inv.invoicedAt))}<br><span class="due">Due ${esc(fmt(inv.dueDate))}</span></div></div>
  </div>
  <div class="box">
    <div><h3>Bill to</h3><div><b>${esc(user.schoolName || user.name || 'School')}</b><br><span class="muted">${esc(user.schoolAddress || '')}${user.email ? '<br>' + esc(user.email) : ''}</span></div></div>
    <div class="right"><h3>Reference</h3><div class="muted">${inv.poNumber ? 'PO ' + esc(inv.poNumber) + '<br>' : ''}Terms: Net 30<br>Pay by check</div></div>
  </div>
  <table><thead><tr><th>Description</th><th style="text-align:center">Meals</th><th style="text-align:center">Service</th><th class="right">Amount</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="total">Total due: $${total.toFixed(2)}</div>
  <div class="terms"><b>Remit payment by check to ${esc(REMIT_TO.name)}.</b> Please write invoice ${esc(inv.invoiceNumber || '')}${inv.poNumber ? ' / PO ' + esc(inv.poNumber) : ''} on your check. Payment is due by ${esc(fmt(inv.dueDate))} (Net 30).</div>
  <script>window.onload=function(){window.print()}</script>
</body></html>`);
      w.document.close();
  };

  const renderItemRow = (item: MenuItem) => (
      <div key={item.id} className="bg-white p-6 rounded-[2.5rem] border border-stone-100 shadow-sm flex flex-col sm:flex-row gap-6 items-center">
        <img src={item.image} className="w-24 h-24 rounded-2xl object-cover bg-stone-100 shadow-sm" />
        <div className="flex-1 text-center sm:text-left">
            <h3 className="text-xl font-black text-stone-800 font-display mb-1">{item.name}</h3>
            <p className="text-stone-500 text-sm font-medium line-clamp-2">{item.description}</p>
            <div className="flex flex-wrap gap-2 mt-2 justify-center sm:justify-start">
                {item.tags.map(t => <span key={t} className="px-2 py-1 bg-stone-50 text-stone-400 text-[9px] font-bold uppercase rounded-md border border-stone-100">{t}</span>)}
            </div>
        </div>
        <div className="flex gap-4 bg-stone-50 p-3 rounded-2xl">
            <div className="flex flex-col items-center">
                <span className="text-[9px] font-black text-stone-400 uppercase tracking-widest mb-1">Regular</span>
                <input 
                    type="number" min="0" placeholder="0"
                    value={dayCart[item.id]?.regular || ''}
                    onChange={e => handleUpdateQty(item.id, 'regular', e.target.value)}
                    className="w-16 bg-white border border-stone-200 rounded-xl py-2 px-1 text-center text-lg font-black focus:ring-2 focus:ring-orange-200 no-spinner"
                />
                {!flatMealPrice && <span className="text-[9px] font-bold text-stone-400 mt-1">${item.price.toFixed(2)}</span>}
            </div>
            
            {/* Only show a size when it's offered: a price was entered (incl 0). A blank
                (null) price means the item is one-size — e.g. a standard milk box. */}
            {item.juniorPrice != null && (
            <div className="flex flex-col items-center border-l border-stone-200 pl-4">
                <span className="text-[9px] font-black text-stone-400 uppercase tracking-widest mb-1">Junior</span>
                <input
                    type="number" min="0" placeholder="0"
                    value={dayCart[item.id]?.junior || ''}
                    onChange={e => handleUpdateQty(item.id, 'junior', e.target.value)}
                    className="w-16 bg-white border border-stone-200 rounded-xl py-2 px-1 text-center text-lg font-black focus:ring-2 focus:ring-orange-200 no-spinner"
                />
                {!flatMealPrice && <span className="text-[9px] font-bold text-stone-400 mt-1">
                    ${portionPrice(item, 'Junior').toFixed(2)}
                </span>}
            </div>
            )}

            {item.superPrice != null && (
            <div className="flex flex-col items-center border-l border-stone-200 pl-4">
                <span className="text-[9px] font-black text-stone-400 uppercase tracking-widest mb-1">Super</span>
                <input
                    type="number" min="0" placeholder="0"
                    value={dayCart[item.id]?.super || ''}
                    onChange={e => handleUpdateQty(item.id, 'super', e.target.value)}
                    className="w-16 bg-white border border-stone-200 rounded-xl py-2 px-1 text-center text-lg font-black focus:ring-2 focus:ring-orange-200 no-spinner"
                />
                {!flatMealPrice && <span className="text-[9px] font-bold text-stone-400 mt-1">
                    ${portionPrice(item, 'Super').toFixed(2)}
                </span>}
            </div>
            )}
        </div>
    </div>
  );

  // --- Render ---

  // 0. First-run onboarding — collect the school profile + school-year dates so we
  //    know when the school is on break (and the parent calendar can say so too).
  if (needsOnboarding) {
      const inputCls = "w-full bg-stone-50 border border-stone-200 rounded-2xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-orange-200";
      return (
          <div className="max-w-2xl mx-auto py-10 px-4 animate-in fade-in slide-in-from-bottom-4">
              <div className="text-center mb-8">
                  <div className="w-16 h-16 rounded-2xl bg-orange-100 flex items-center justify-center text-3xl mx-auto mb-4 shadow-sm border border-orange-200">🏫</div>
                  <h1 className="text-3xl font-black text-stone-800 font-display">Welcome to CaterTots!</h1>
                  <p className="text-stone-500 font-medium text-sm mt-2 max-w-md mx-auto">Let's set up your school. This takes a minute and helps us know your calendar — including when you're on break.</p>
              </div>
              <form onSubmit={handleSaveOnboarding} className="bg-white rounded-[2.5rem] border border-stone-100 shadow-xl shadow-stone-200/50 p-8 space-y-6">
                  <div className="space-y-4">
                      <p className="text-[11px] font-black text-stone-500 uppercase tracking-widest flex items-center gap-2"><span className="w-5 h-5 rounded-full bg-lime-100 text-lime-700 flex items-center justify-center text-[10px]">🏫</span>School Details</p>
                      <div>
                          <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1 block">School Name</label>
                          <input required value={onbName} onChange={e => setOnbName(e.target.value)} placeholder="Sunshine Elementary" className={inputCls} />
                      </div>
                      <div>
                          <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1 block">School Address</label>
                          <AddressAutocompleteInput value={onbAddress} onChange={v => { setOnbAddress(v); setOnbLat(null); setOnbLng(null); }} onPlace={p => { setOnbAddress(p.address); setOnbLat(p.lat); setOnbLng(p.lng); }} placeholder="Start typing & pick your address" className={inputCls} />
                          {onbLat != null && <p className="text-[10px] font-bold text-emerald-600 ml-1 mt-1">📍 Exact location captured — delivery zone auto-set</p>}
                      </div>
                      <div>
                          <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1 block">School Phone</label>
                          <input value={onbPhone} onChange={e => setOnbPhone(e.target.value)} placeholder="(555) 123-4567" className={inputCls} />
                      </div>
                  </div>

                  <div className="h-px bg-stone-100" />

                  <div className="space-y-4">
                      <p className="text-[11px] font-black text-stone-500 uppercase tracking-widest flex items-center gap-2"><span className="w-5 h-5 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center text-[10px]">📅</span>School Year</p>
                      <p className="text-xs text-stone-400 font-medium -mt-1">When does your school year run? Outside these dates we'll show your calendar as "On break."</p>
                      <div className="grid grid-cols-2 gap-3">
                          <div>
                              <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1 block">First day</label>
                              <input required type="date" value={onbYearStart} onChange={e => setOnbYearStart(e.target.value)} className={inputCls} />
                          </div>
                          <div>
                              <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1 block">Last day</label>
                              <input required type="date" value={onbYearEnd} onChange={e => setOnbYearEnd(e.target.value)} className={inputCls} />
                          </div>
                      </div>
                  </div>

                  <div className="h-px bg-stone-100" />

                  <div className="space-y-4">
                      <p className="text-[11px] font-black text-stone-500 uppercase tracking-widest flex items-center gap-2"><span className="w-5 h-5 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center text-[10px]">👤</span>Your Contact Info</p>
                      <div className="grid grid-cols-2 gap-3">
                          <div>
                              <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1 block">Your Name</label>
                              <input value={onbContactName} onChange={e => setOnbContactName(e.target.value)} placeholder="Jane Doe" className={inputCls} />
                          </div>
                          <div>
                              <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1 block">Your Phone</label>
                              <input value={onbContactPhone} onChange={e => setOnbContactPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" placeholder="5551234567" className={inputCls} />
                          </div>
                      </div>
                  </div>

                  {onbError && <p className="text-brand-red text-xs font-bold text-center">{onbError}</p>}

                  <button type="submit" className="w-full py-4 rounded-2xl bg-emerald-500 text-white font-black text-sm uppercase tracking-widest hover:bg-emerald-600 shadow-lg shadow-emerald-500/20 transition-colors">Finish Setup</button>
              </form>
          </div>
      );
  }

  // 1. Menu View — always the current month, like the parent portal.
  if (viewMode === 'help') {
      return (
          <HelpCenter
              audience="school"
              onBack={() => setViewMode('planner')}
              onContactSupport={() => window.dispatchEvent(new CustomEvent('catertots:open-support-chat'))}
          />
      );
  }

  if (viewMode === 'menu-view') {
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth();
      const days = [];
      const date = new Date(year, month, 1);

      while(date.getMonth() === month) {
          if (date.getDay() !== 0 && date.getDay() !== 6) {
              days.push(new Date(date));
          }
          date.setDate(date.getDate() + 1);
      }

      return (
          <div className="max-w-6xl mx-auto animate-in fade-in slide-in-from-bottom-4 space-y-8 relative pb-20">

              {/* Header — current month only */}
              <div className="flex items-center gap-3">
                  <button onClick={() => setViewMode('planner')} className="w-10 h-10 rounded-full bg-white border border-stone-100 shadow-sm flex items-center justify-center text-stone-500 hover:text-brand-red hover:border-red-100 transition-colors shrink-0" title="Back">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
                  </button>
                  <div>
                      <h2 className="text-2xl sm:text-3xl font-black text-stone-800 uppercase tracking-tighter font-display leading-none">{now.toLocaleDateString('en-US', { month: 'long' })} Menu</h2>
                      <p className="text-[11px] font-bold text-stone-400 uppercase tracking-widest mt-1">{assignedSchool.name} · {year}</p>
                  </div>
              </div>

              {/* Menu grid — same list-style design as the parent portal */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 items-start">
                  {days.map((day, idx) => {
                      const dateStr = formatDateKey(day);
                      const dailyItems = getDailyMenuIds(dateStr).map(id => ITEMS.find(i => i.id === id)).filter(Boolean) as MenuItem[];
                      const entrees = dailyItems.filter(i => i.category === 'entree');
                      const extras = dailyItems.filter(i => i.category === 'side' || i.category === 'snack' || i.category === 'drink');
                      const isToday = new Date().toISOString().split('T')[0] === dateStr;
                      const hasMenu = entrees.length > 0;
                      return (
                          <div
                              key={idx}
                              className={`min-h-[180px] rounded-[2rem] p-4 flex flex-col border-2 transition-all ${hasMenu ? 'bg-white border-transparent hover:shadow-lg hover:shadow-orange-100' : 'bg-stone-50 border-transparent'} ${isToday ? 'ring-4 ring-red-50 !border-brand-red' : ''}`}
                          >
                              <div className="w-full flex items-center justify-between mb-3">
                                  <span className="text-[10px] font-black uppercase tracking-widest text-stone-400">{day.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                                  <span className={`text-lg font-black font-display ${hasMenu ? 'text-stone-800' : 'text-stone-300'}`}>{day.getDate()}</span>
                              </div>
                              {hasMenu ? (
                                  <>
                                      {entrees.length > 1 && <p className="text-[9px] font-black uppercase tracking-widest text-orange-600 mb-2">Choose 1 of {entrees.length}</p>}
                                      <div className="flex flex-col gap-2">
                                          {entrees.map(en => (
                                              <button
                                                  key={en.id}
                                                  onClick={() => setViewItemDetails(en)}
                                                  className="flex items-center gap-2.5 text-left rounded-2xl p-1.5 hover:bg-orange-50 transition-colors group/entree"
                                              >
                                                  <img src={en.image} className="w-11 h-11 rounded-xl object-cover shadow-sm bg-stone-100 shrink-0" />
                                                  <span className="text-xs font-bold text-stone-800 leading-tight line-clamp-2 group-hover/entree:text-orange-700">{en.name}</span>
                                              </button>
                                          ))}
                                      </div>
                                      {extras.length > 0 && (
                                          <div className="flex flex-wrap gap-1 mt-3 pt-3 border-t border-stone-100">
                                              {extras.slice(0, 4).map(ex => (
                                                  <span key={ex.id} className="text-[8px] font-bold text-stone-500 bg-stone-50 border border-stone-100 px-1.5 py-0.5 rounded-md truncate max-w-full">{ex.name}</span>
                                              ))}
                                              {extras.length > 4 && <span className="text-[8px] font-bold text-stone-400 px-1">+{extras.length - 4}</span>}
                                          </div>
                                      )}
                                  </>
                              ) : (
                                  <div className="flex-1 flex items-center justify-center">
                                      <p className="text-[10px] font-bold text-stone-300 uppercase tracking-widest">No menu yet</p>
                                  </div>
                              )}
                          </div>
                      );
                  })}
                  {days.length === 0 && (
                      <div className="col-span-full py-16 text-center text-stone-400 font-bold">No weekdays in this month.</div>
                  )}
              </div>

              {/* MEAL DETAIL MODAL */}
              {viewItemDetails && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-md animate-in fade-in duration-200">
                    <div className="bg-white w-full max-w-lg rounded-[2.5rem] p-0 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 relative flex flex-col max-h-[90vh]">
                    
                    <button 
                            onClick={() => setViewItemDetails(null)}
                            className="absolute top-4 right-4 z-10 w-10 h-10 rounded-full bg-black/20 hover:bg-black/40 text-white backdrop-blur-sm flex items-center justify-center transition-colors"
                    >
                        ✕
                    </button>
                    
                    {/* Header Image */}
                    <div className="h-64 w-full relative shrink-0">
                        <img src={viewItemDetails.image} className="w-full h-full object-cover" />
                        <div className="absolute bottom-0 left-0 w-full h-32 bg-gradient-to-t from-black/80 to-transparent"></div>
                        <div className="absolute bottom-6 left-6 right-6 text-white">
                                <span className="px-2 py-1 bg-white/20 backdrop-blur-md rounded-lg text-[10px] font-black uppercase tracking-widest border border-white/30 mb-2 inline-block">
                                    {viewItemDetails.category}
                                </span>
                                <h2 className="text-3xl font-black font-display leading-none">{viewItemDetails.name}</h2>
                        </div>
                    </div>

                    {/* Content */}
                    <div className="p-8 overflow-y-auto custom-scrollbar">
                        <p className="text-stone-600 font-medium mb-8 leading-relaxed">
                            {viewItemDetails.description}
                        </p>

                        <h4 className="text-xs font-black uppercase tracking-widest text-stone-400 mb-4">Nutrition Facts</h4>
                        <div className="grid grid-cols-2 gap-4 mb-8">
                            <div className="bg-stone-50 p-4 rounded-2xl border border-stone-100 flex flex-col items-center">
                                <span className="text-2xl font-black text-stone-800">{viewItemDetails.nutrition?.calories || '-'}</span>
                                <span className="text-[10px] font-bold uppercase text-stone-400">Calories</span>
                            </div>
                            <div className="bg-stone-50 p-4 rounded-2xl border border-stone-100 flex flex-col items-center">
                                <span className="text-2xl font-black text-stone-800">{viewItemDetails.nutrition?.protein || '-'}</span>
                                <span className="text-[10px] font-bold uppercase text-stone-400">Protein</span>
                            </div>
                            <div className="bg-stone-50 p-4 rounded-2xl border border-stone-100 flex flex-col items-center">
                                <span className="text-2xl font-black text-stone-800">{viewItemDetails.nutrition?.carbs || '-'}</span>
                                <span className="text-[10px] font-bold uppercase text-stone-400">Carbs</span>
                            </div>
                            <div className="bg-stone-50 p-4 rounded-2xl border border-stone-100 flex flex-col items-center">
                                <span className="text-2xl font-black text-stone-800">{viewItemDetails.nutrition?.fat || '-'}</span>
                                <span className="text-[10px] font-bold uppercase text-stone-400">Fat</span>
                            </div>
                        </div>

                        {viewItemDetails.nutrition?.allergens && viewItemDetails.nutrition.allergens.length > 0 && (
                            <div className="mb-6">
                                <h4 className="text-xs font-black uppercase tracking-widest text-stone-400 mb-3">Allergens</h4>
                                <div className="flex flex-wrap gap-2">
                                    {viewItemDetails.nutrition.allergens.map(a => (
                                        <span key={a} className="px-3 py-1 bg-rose-50 text-rose-600 rounded-lg text-xs font-bold border border-rose-100 uppercase tracking-wide">
                                            ⚠️ {a}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}
                        
                        {viewItemDetails.tags && viewItemDetails.tags.length > 0 && (
                            <div>
                                <h4 className="text-xs font-black uppercase tracking-widest text-stone-400 mb-3">Tags</h4>
                                <div className="flex flex-wrap gap-2">
                                    {viewItemDetails.tags.map(t => (
                                        <span key={t} className="px-3 py-1 bg-stone-100 text-stone-500 rounded-lg text-xs font-bold border border-stone-200 uppercase tracking-wide">
                                            {t}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                    </div>
                </div>
              )}
          </div>
      );
  }

  // 2. History View
  if (viewMode === 'history') {
      const sortedOrders = [...bulkOrders].sort((a,b) => b.date.localeCompare(a.date));
      
      // Group orders by Month-Year
      const groupedOrders = sortedOrders.reduce((acc, order) => {
          const date = new Date(order.date);
          const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
          if (!acc[key]) acc[key] = [];
          acc[key].push(order);
          return acc;
      }, {} as Record<string, BulkOrder[]>);

      const sortedMonthKeys = Object.keys(groupedOrders).sort().reverse();

      return (
          <div className="max-w-4xl mx-auto animate-in fade-in slide-in-from-bottom-4 pt-6">
              <h2 className="text-3xl font-black text-stone-800 uppercase tracking-tighter mb-8 font-display">Order History</h2>
              
              {sortedMonthKeys.length === 0 ? (
                  <div className="bg-white rounded-[2.5rem] p-12 text-center shadow-xl shadow-stone-200/50 border border-stone-100">
                      <p className="text-stone-400 font-bold uppercase tracking-widest text-xs">No orders found.</p>
                      <button onClick={() => setViewMode('planner')} className="mt-4 text-orange-500 font-bold text-sm hover:underline">Start Ordering</button>
                  </div>
              ) : (
                  <div className="space-y-6">
                      {sortedMonthKeys.map(monthKey => {
                          const monthOrders = groupedOrders[monthKey];
                          const [year, month] = monthKey.split('-');
                          const monthName = new Date(parseInt(year), parseInt(month) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
                          const isExpanded = expandedMonths.has(monthKey);
                          
                          // Calculate summary
                          const totalSpend = monthOrders.reduce((acc, o) => acc + (o.status !== 'cancelled' ? o.totalPrice : 0), 0);
                          const totalMeals = monthOrders.reduce((acc, o) => acc + (o.status !== 'cancelled' ? o.items.reduce((s, i) => s + i.quantity, 0) : 0), 0);

                          return (
                              <div key={monthKey} className="bg-white rounded-[2.5rem] shadow-xl shadow-stone-200/50 border border-stone-100 overflow-hidden">
                                  {/* Month Header */}
                                  <div 
                                      onClick={() => toggleMonthExpansion(monthKey)}
                                      className="p-6 flex items-center justify-between cursor-pointer hover:bg-stone-50 transition-colors select-none"
                                  >
                                      <div>
                                          <h3 className="text-xl font-black text-stone-800 font-display">{monthName}</h3>
                                          <p className="text-[10px] font-bold text-stone-400 uppercase tracking-widest mt-1">
                                              {monthOrders.length} Deliveries • {totalMeals} Meals • ${totalSpend.toFixed(2)}
                                          </p>
                                      </div>
                                      <div className={`w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center text-stone-400 transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`}>
                                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                                      </div>
                                  </div>

                                  {/* Accordion Body */}
                                  {isExpanded && (
                                      <div className="border-t border-stone-100 bg-stone-50/50 p-6 space-y-4 animate-in slide-in-from-top-2">
                                          {monthOrders.map(o => {
                                              const isOrderOpen = expandedHistoryOrderId === o.id;
                                              return (
                                              <div key={o.id} className="border border-stone-200 rounded-3xl bg-white shadow-sm overflow-hidden">
                                                  <div
                                                      onClick={() => setExpandedHistoryOrderId(isOrderOpen ? null : o.id)}
                                                      className="p-5 flex flex-col sm:flex-row justify-between items-center gap-4 cursor-pointer hover:border-orange-200 hover:bg-stone-50/60 transition-colors select-none"
                                                  >
                                                      <div className="flex items-center gap-4 w-full sm:w-auto">
                                                          <div className="w-14 h-14 rounded-2xl bg-stone-100 flex flex-col items-center justify-center font-bold text-stone-600 border border-stone-200 shrink-0">
                                                              <span className="text-[9px] uppercase">{new Date(o.date).toLocaleDateString('en-US', { month: 'short' })}</span>
                                                              <span className="text-xl font-black">{new Date(o.date).getDate()}</span>
                                                          </div>
                                                          <div>
                                                              <div className="font-bold text-stone-800 text-sm mb-1">{new Date(o.date).toLocaleDateString(undefined, {weekday: 'long'})}</div>
                                                              <div className="flex gap-2 text-[10px] font-bold uppercase tracking-wide text-stone-500">
                                                                  <span>{o.items.reduce((acc, i) => acc + i.quantity, 0)} Meals</span>
                                                                  <span>•</span>
                                                                  <span>{o.serviceStyle}</span>
                                                                  <span>•</span>
                                                                  <span className={o.status === 'confirmed' ? 'text-emerald-500' : o.status === 'cancelled' ? 'text-rose-500' : 'text-orange-500'}>{o.status}</span>
                                                                  {o.paymentStatus === 'invoiced' && (
                                                                      <>
                                                                          <span>•</span>
                                                                          <span className="text-amber-600">🧾 Invoiced{o.dueDate ? ` · due ${new Date(o.dueDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}</span>
                                                                      </>
                                                                  )}
                                                              </div>
                                                          </div>
                                                      </div>
                                                      <div className="flex items-center gap-3 shrink-0">
                                                          <span className={`font-black text-lg ${o.status === 'cancelled' ? 'text-stone-400 line-through' : 'text-stone-800'}`}>${o.totalPrice.toFixed(2)}</span>
                                                          <div className={`w-7 h-7 rounded-full bg-stone-100 flex items-center justify-center text-stone-400 transition-transform duration-300 ${isOrderOpen ? 'rotate-180' : ''}`}>
                                                              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" /></svg>
                                                          </div>
                                                      </div>
                                                  </div>
                                                  {/* Itemized breakdown */}
                                                  {isOrderOpen && (
                                                      <div className="border-t border-stone-100 bg-stone-50/50 p-5 space-y-2 animate-in slide-in-from-top-2">
                                                          <p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1">Order details</p>
                                                          {o.items.map((it, i) => {
                                                              const item = ITEMS.find(m => m.id === it.itemId);
                                                              return (
                                                                  <div key={i} className="flex items-center gap-3">
                                                                      <div className="w-9 h-9 rounded-lg bg-stone-100 overflow-hidden shrink-0 border border-stone-200">
                                                                          {item?.image && <img src={item.image} alt="" className="w-full h-full object-cover" />}
                                                                      </div>
                                                                      <span className="flex-1 min-w-0 text-sm font-bold text-stone-700 truncate">{item?.name || 'Item'}{it.portionSize && it.portionSize !== 'Regular' ? ` · ${it.portionSize}` : ''}</span>
                                                                      <span className="text-sm font-black text-stone-500 shrink-0">× {it.quantity}</span>
                                                                  </div>
                                                              );
                                                          })}
                                                          {o.items.length === 0 && <p className="text-sm text-stone-400 font-medium">No items recorded.</p>}
                                                          <div className="flex justify-between items-center pt-3 mt-2 border-t border-stone-200/70">
                                                              <span className="text-[10px] font-black uppercase tracking-widest text-stone-400">{o.serviceStyle === 'family' ? 'Family-style' : 'Boxed'} · {o.status}</span>
                                                              <span className={`font-black text-base ${o.status === 'cancelled' ? 'text-stone-400 line-through' : 'text-stone-800'}`}>${o.totalPrice.toFixed(2)}</span>
                                                          </div>
                                                          {o.paymentStatus === 'invoiced' && (
                                                              <button onClick={() => printInvoice(o)} className="w-full mt-2 py-2.5 bg-white border border-stone-200 rounded-xl text-[11px] font-black uppercase tracking-widest text-stone-600 hover:border-stone-800 hover:text-stone-900 transition-colors">🧾 Print / save invoice{o.invoiceNumber ? ` · ${o.invoiceNumber}` : ''}</button>
                                                          )}
                                                      </div>
                                                  )}
                                              </div>
                                              );
                                          })}
                                      </div>
                                  )}
                              </div>
                          );
                      })}
                  </div>
              )}
          </div>
      );
  }

  // 3. Checkout View (Bag)
  if (viewMode === 'checkout') {
      const pendingBulk = bulkOrders.filter(o => o.status === 'pending');
      const ordersTotal = pendingBulk.reduce((a, b) => a + b.totalPrice, 0);
      const couponDiscount = couponDiscountFor(ordersTotal);
      const afterCoupon = Math.max(0, ordersTotal - couponDiscount);
      const creditApplied = useCredits ? Math.min(user.creditBalance || 0, afterCoupon) : 0;
      // The fee rides on the CARD pay button only — it's never pre-added to the bag.
      // Bank pays the net; card pays the net + 3% of that net (a fully-credited order owes none).
      const netDue = afterCoupon - creditApplied;
      const cardFee = Math.round(netDue * CARD_SURCHARGE_PCT * 100) / 100;
      const cardDue = netDue + cardFee;
      const isEmpty = pendingBulk.length === 0 && (user.creditBalance || 0) <= 0;

      return (
          <div className="max-w-6xl mx-auto animate-in fade-in slide-in-from-bottom-4 pt-4 pb-24">
              {/* Header */}
              <div className="flex items-center gap-3 mb-6 px-1">
                  <button onClick={() => setViewMode('planner')} className="w-10 h-10 rounded-full bg-white border border-stone-100 shadow-sm flex items-center justify-center text-stone-500 hover:text-brand-red hover:border-red-100 transition-colors shrink-0" title="Back to calendar">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
                  </button>
                  <div>
                      <h2 className="text-2xl sm:text-3xl font-black text-stone-800 uppercase tracking-tighter font-display leading-none">Your Bag</h2>
                      <p className="text-[11px] font-bold text-stone-400 uppercase tracking-widest mt-1">{pendingBulk.length} {pendingBulk.length === 1 ? 'delivery' : 'deliveries'} ready to confirm</p>
                  </div>
              </div>

              {isEmpty ? (
                  <div className="bg-white rounded-[2.5rem] p-12 text-center shadow-xl shadow-stone-200/50 border border-stone-100">
                      <div className="w-20 h-20 bg-orange-50 rounded-full flex items-center justify-center text-4xl mx-auto mb-6">🛍️</div>
                      <p className="text-stone-500 font-black text-lg font-display mb-1">Your bag is empty</p>
                      <p className="text-stone-400 text-sm font-medium mb-6">Plan some deliveries and they'll show up here.</p>
                      <button onClick={() => setViewMode('planner')} className="px-6 py-3 bg-brand-red text-white rounded-xl font-black uppercase text-xs tracking-widest hover:bg-red-600 shadow-lg shadow-red-500/20 transition-colors">Start Ordering</button>
                  </div>
              ) : (
                  <div className="grid lg:grid-cols-[1fr_22rem] gap-6 items-start">
                      {/* LEFT: deliveries */}
                      <div className="space-y-4">
                          {pendingBulk.map(order => {
                              const totalItems = order.items.reduce((a, b) => a + b.quantity, 0);
                              const dateObj = new Date(order.date);
                              const mainItem = order.items
                                  .map(i => ITEMS.find(m => m.id === i.itemId))
                                  .find(m => m?.category === 'entree')
                                  || ITEMS.find(m => m.id === order.items[0]?.itemId);
                              // The sides & drinks actually ordered (from the order itself),
                              // aggregated across portion sizes. Entrées are shown as the title.
                              const extras = (() => {
                                  const map = new Map<string, { item: MenuItem; qty: number }>();
                                  order.items.forEach(i => {
                                      const item = ITEMS.find(m => m.id === i.itemId);
                                      if (!item || item.category === 'entree') return;
                                      const e = map.get(item.id);
                                      if (e) e.qty += i.quantity; else map.set(item.id, { item, qty: i.quantity });
                                  });
                                  return [...map.values()];
                              })();

                              return (
                                  <div key={order.id} className="flex items-center gap-3 sm:gap-4 p-4 sm:p-5 bg-white rounded-3xl border border-stone-100 shadow-sm hover:border-orange-200 transition-colors">
                                      {/* Date chip */}
                                      <div className="w-14 h-16 sm:w-16 sm:h-[4.5rem] bg-stone-50 rounded-2xl flex flex-col items-center justify-center border border-stone-100 shrink-0">
                                          <span className="text-[9px] text-stone-400 font-black uppercase tracking-wider">{dateObj.toLocaleDateString('en-US', { month: 'short' })}</span>
                                          <span className="text-2xl font-black text-brand-red font-display leading-none">{dateObj.getDate()}</span>
                                          <span className="text-[8px] text-stone-400 font-bold uppercase tracking-wider mt-0.5">{dateObj.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                                      </div>
                                      {mainItem?.image && (
                                          <img src={mainItem.image} className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover border border-stone-100 shadow-sm bg-stone-50 shrink-0" alt={mainItem?.name || 'Meal'} />
                                      )}
                                      <div className="min-w-0 flex-1">
                                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                              <span className="bg-orange-100 text-orange-700 text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wide">{totalItems} meals</span>
                                              <span className={`text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wide ${order.serviceStyle === 'family' ? 'bg-purple-50 text-purple-600' : 'bg-stone-100 text-stone-500'}`}>{order.serviceStyle}</span>
                                          </div>
                                          <p className="font-black text-stone-800 text-sm leading-tight truncate">{mainItem?.name || 'Meal Order'}</p>
                                          {extras.length > 0 && (
                                              <div className="flex flex-wrap gap-1.5 mt-2">
                                                  {extras.map(({ item: it, qty }, i) => {
                                                      const c = it.category === 'drink' ? 'bg-sky-50 border-sky-100 text-sky-700' : 'bg-lime-50 border-lime-100 text-lime-700';
                                                      return (
                                                          <span key={i} className={`inline-flex items-center gap-1.5 border rounded-full pl-1 pr-2.5 py-0.5 ${c}`}>
                                                              {it.image && <img src={it.image} alt="" className="w-5 h-5 rounded-full object-cover bg-white/60 shrink-0" />}
                                                              <span className="text-[10px] font-bold">{it.name} · {qty}</span>
                                                          </span>
                                                      );
                                                  })}
                                              </div>
                                          )}
                                      </div>
                                      <div className="flex flex-col items-end gap-2 shrink-0">
                                          <span className="font-black text-stone-800 text-base sm:text-lg font-display">${order.totalPrice.toFixed(2)}</span>
                                          <button onClick={() => onRemoveBulkOrder(order.id)} className="text-[10px] font-black uppercase tracking-wider text-stone-400 hover:text-white bg-stone-100 hover:bg-brand-red px-2.5 py-1 rounded-full transition-colors" title="Remove from bag">Remove</button>
                                      </div>
                                  </div>
                              )
                          })}
                      </div>

                      {/* RIGHT: order summary */}
                      <div className="bg-white rounded-[2rem] p-6 shadow-xl shadow-stone-200/50 border border-stone-100 lg:sticky lg:top-6">
                          <h3 className="text-sm font-black text-stone-400 uppercase tracking-widest mb-5">Order Summary</h3>

                          {(user.creditBalance || 0) > 0 && (
                              <div className="flex items-center justify-between mb-5 p-3 bg-emerald-50 rounded-2xl border border-emerald-100">
                                  <div className="flex items-center gap-2.5">
                                      <div className="w-9 h-9 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600 shrink-0">💎</div>
                                      <div>
                                          <p className="text-[9px] font-black text-emerald-600 uppercase tracking-widest leading-none">School Wallet</p>
                                          <p className="text-base font-black text-emerald-800 leading-tight">${(user.creditBalance || 0).toFixed(2)}</p>
                                      </div>
                                  </div>
                                  <label className="flex items-center cursor-pointer gap-2">
                                      <span className="font-bold text-emerald-700 text-[11px] uppercase tracking-wide">Apply</span>
                                      <div className="relative">
                                          <input type="checkbox" className="sr-only" checked={useCredits} onChange={e => setUseCredits(e.target.checked)} />
                                          <div className={`block w-9 h-5 rounded-full transition-colors ${useCredits ? 'bg-emerald-500' : 'bg-stone-300'}`}></div>
                                          <div className={`absolute left-1 top-1 bg-white w-3 h-3 rounded-full transition-transform ${useCredits ? 'translate-x-4' : ''}`}></div>
                                      </div>
                                  </label>
                              </div>
                          )}

                          {/* Promo code */}
                          <div className="mb-5">
                              {appliedCoupon && couponDiscount > 0 ? (
                                  <div className="flex items-center justify-between p-3 bg-orange-50 rounded-2xl border border-orange-100">
                                      <div className="flex items-center gap-2.5 min-w-0">
                                          <div className="w-9 h-9 rounded-full bg-orange-100 flex items-center justify-center text-orange-600 shrink-0">🎟️</div>
                                          <div className="min-w-0">
                                              <p className="text-[9px] font-black text-orange-600 uppercase tracking-widest leading-none">Promo applied</p>
                                              <p className="text-sm font-black text-orange-800 leading-tight truncate">{appliedCoupon.code}</p>
                                          </div>
                                      </div>
                                      <button onClick={handleRemoveCoupon} className="text-[10px] font-black uppercase tracking-wider text-orange-400 hover:text-brand-red px-2 shrink-0">Remove</button>
                                  </div>
                              ) : (
                                  <div>
                                      <div className="flex items-center gap-2">
                                          <input
                                              type="text"
                                              value={couponInput}
                                              onChange={e => { setCouponInput(e.target.value.toUpperCase()); setCouponError(''); }}
                                              onKeyDown={e => { if (e.key === 'Enter') handleApplyCoupon(ordersTotal); }}
                                              placeholder="Promo code"
                                              className="flex-1 min-w-0 px-3 py-2.5 rounded-xl border border-stone-200 bg-white text-stone-800 text-sm font-bold uppercase tracking-wide outline-none focus:border-orange-300 focus:ring-2 focus:ring-orange-100 transition-all placeholder:normal-case placeholder:tracking-normal placeholder:text-stone-400"
                                          />
                                          <button
                                              onClick={() => handleApplyCoupon(ordersTotal)}
                                              disabled={couponChecking || !couponInput.trim()}
                                              className="shrink-0 px-4 py-2.5 bg-stone-800 text-white rounded-xl font-black uppercase text-[11px] tracking-widest hover:bg-stone-900 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                          >
                                              {couponChecking ? '…' : 'Apply'}
                                          </button>
                                      </div>
                                      {couponError && <p className="text-[11px] font-bold text-rose-500 mt-1.5 px-1">{couponError}</p>}
                                  </div>
                              )}
                          </div>

                          <div className="space-y-2.5 text-sm">
                              <div className="flex justify-between text-stone-500 font-bold">
                                  <span>Subtotal ({pendingBulk.length})</span>
                                  <span className="text-stone-800">${ordersTotal.toFixed(2)}</span>
                              </div>
                              {couponDiscount > 0 && (
                                  <div className="flex justify-between text-orange-600 font-bold">
                                      <span>Promo ({appliedCoupon?.code})</span>
                                      <span>−${couponDiscount.toFixed(2)}</span>
                                  </div>
                              )}
                              {creditApplied > 0 && (
                                  <div className="flex justify-between text-emerald-600 font-bold">
                                      <span>Wallet credit</span>
                                      <span>−${creditApplied.toFixed(2)}</span>
                                  </div>
                              )}
                          </div>

                          {/* One button per payment method, each carrying its own amount. The 3% card
                              fee rides on the Card button only — bank-payers never see it, and the
                              method is final at click (the Stripe session is locked to it). */}
                          <div className="pt-4 mt-4 border-t border-stone-100 space-y-2.5">
                              {canPayBank && (
                                  <button
                                    onClick={() => handlePaymentProcessing('bank')}
                                    disabled={isProcessingPayment || pendingBulk.length === 0}
                                    className="w-full px-6 py-4 bg-emerald-500 text-white font-black rounded-2xl uppercase tracking-widest text-xs hover:bg-emerald-600 shadow-xl shadow-emerald-500/20 hover:-translate-y-0.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 flex items-center justify-center gap-2"
                                  >
                                      {isProcessingPayment ? 'Processing…' : <>Pay by bank · ${netDue.toFixed(2)} <span className="font-bold normal-case tracking-normal opacity-80">· no fee</span></>}
                                  </button>
                              )}
                              {canPayCard && (
                                  <button
                                    onClick={() => handlePaymentProcessing('card')}
                                    disabled={isProcessingPayment || pendingBulk.length === 0}
                                    className={`w-full px-6 py-4 font-black rounded-2xl uppercase tracking-widest text-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 flex items-center justify-center gap-2 ${canPayBank ? 'bg-stone-800 text-white hover:bg-stone-900 shadow-lg shadow-stone-800/20 hover:-translate-y-0.5' : 'bg-emerald-500 text-white hover:bg-emerald-600 shadow-xl shadow-emerald-500/20 hover:-translate-y-0.5'}`}
                                  >
                                      {isProcessingPayment ? 'Processing…' : <>Pay by card · ${cardDue.toFixed(2)} <span className="font-bold normal-case tracking-normal opacity-70">· incl. {Math.round(CARD_SURCHARGE_PCT * 100)}% fee</span></>}
                                  </button>
                              )}
                              {canPayCheck && (
                                  <>
                                      <input
                                        value={checkPo}
                                        onChange={e => setCheckPo(e.target.value)}
                                        placeholder="PO number (optional)"
                                        className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-rose-100"
                                      />
                                      <button
                                        onClick={handlePayByCheck}
                                        disabled={isProcessingPayment || pendingBulk.length === 0 || !!overdueInvoice}
                                        className="w-full px-6 py-4 bg-brand-red text-white font-black rounded-2xl uppercase tracking-widest text-xs hover:opacity-90 shadow-lg shadow-brand-red/20 hover:-translate-y-0.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 flex items-center justify-center gap-2"
                                      >
                                          {isProcessingPayment ? 'Processing…' : <>Pay by check · ${ordersTotal.toFixed(2)} <span className="font-bold normal-case tracking-normal opacity-70">· invoice</span></>}
                                      </button>
                                  </>
                              )}
                          </div>
                          {canPayCheck && overdueInvoice && (
                              <p className="text-[11px] font-bold text-brand-red text-center mt-2 px-1">An invoice ({overdueInvoice.invoiceNumber || 'on account'}) is past due. Please settle it before placing new orders on account.</p>
                          )}
                          {canPayCheck && !overdueInvoice && <p className="text-[11px] font-medium text-stone-400 text-center mt-2 px-1">Pay-by-check places the order now and sends an invoice due in 30 days. No card fee, no wallet credit applied.</p>}

                          <p className="text-[10px] text-stone-400 font-bold text-center mt-3 flex items-center justify-center gap-1.5">
                              <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
                              Secure checkout powered by Stripe
                          </p>

                          {paymentError && (
                              <div className="mt-4 bg-rose-50 text-rose-600 p-3 rounded-xl text-center font-bold text-xs border border-rose-200">
                                  {paymentError}
                              </div>
                          )}
                      </div>
                  </div>
              )}
          </div>
      );
  }

  // 4. Quick Fill View
  if (viewMode === 'quick-fill') {
      return (
          <div className="max-w-7xl mx-auto pb-96 animate-in fade-in slide-in-from-bottom-4 mt-2">
              <style>{`
                input[type=number]::-webkit-inner-spin-button, 
                input[type=number]::-webkit-outer-spin-button { 
                  -webkit-appearance: none; 
                  margin: 0; 
                }
                input[type=number] {
                  -moz-appearance: textfield;
                }
              `}</style>
              
              {/* Header / Global Controls */}
              <div className="relative group rounded-[2.5rem] mb-8">
                  <div className="absolute inset-0 bg-white rounded-[2.5rem] shadow-xl shadow-stone-200/50 border border-white overflow-hidden">
                      <div className="absolute top-0 right-0 w-64 h-64 bg-orange-50 rounded-full -translate-y-1/2 translate-x-1/2 group-hover:scale-110 transition-transform duration-700"></div>
                      <div className="absolute bottom-0 left-0 w-32 h-32 bg-lime-50 rounded-full translate-y-1/2 -translate-x-1/2 group-hover:scale-110 transition-transform duration-700 delay-100"></div>
                  </div>

                  <div className="relative z-10 p-6 md:p-8 flex flex-col xl:flex-row items-start xl:items-center gap-6">
                      <div className="flex items-center gap-4 shrink-0">
                        <button
                            onClick={() => setViewMode('planner')}
                            className="w-12 h-12 rounded-full bg-brand-red text-white flex items-center justify-center hover:bg-red-600 shadow-md shadow-brand-red/30 hover:-translate-y-0.5 active:translate-y-0 transition-all shrink-0"
                            title="Back to calendar"
                        >
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
                        </button>

                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-orange-100 flex items-center justify-center text-orange-500 font-bold text-xl shadow-sm border border-orange-200">🚀</div>
                            <div>
                                <p className="font-black text-stone-800 text-lg leading-none font-display">Bulk Fill</p>
                                <p className="text-[10px] font-bold text-stone-400 uppercase tracking-widest">
                                    {currentMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                                </p>
                            </div>
                        </div>
                      </div>

                      <div className="flex flex-col md:flex-row items-center gap-3 w-full bg-stone-50/80 backdrop-blur-sm p-3 rounded-2xl border border-stone-100">
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 w-full">
                              <div className="relative w-full">
                                   <input
                                       type="number" min="0" placeholder="Standard Regular Qty"
                                       value={globalQuickFill.regular}
                                       onChange={(e) => setGlobalQuickFill(prev => ({ ...prev, regular: e.target.value }))}
                                       className="w-full p-2.5 rounded-xl border border-stone-200 bg-white text-left font-bold text-xs text-stone-800 focus:ring-2 focus:ring-orange-200 outline-none pl-4 no-spinner"
                                   />
                                   <span className="absolute right-3 top-2.5 text-[10px] font-black text-stone-300 uppercase tracking-widest pointer-events-none">REG</span>
                              </div>
                              <div className="relative w-full">
                                   <input
                                       type="number" min="0" placeholder="Standard Junior Qty"
                                       value={globalQuickFill.junior}
                                       onChange={(e) => setGlobalQuickFill(prev => ({ ...prev, junior: e.target.value }))}
                                       className="w-full p-2.5 rounded-xl border border-stone-200 bg-white text-left font-bold text-xs text-stone-800 focus:ring-2 focus:ring-orange-200 outline-none pl-4 no-spinner"
                                   />
                                   <span className="absolute right-3 top-2.5 text-[10px] font-black text-stone-300 uppercase tracking-widest pointer-events-none">JR</span>
                              </div>
                              <div className="relative w-full">
                                   <input
                                       type="number" min="0" placeholder="Standard Super Qty"
                                       value={globalQuickFill.super}
                                       onChange={(e) => setGlobalQuickFill(prev => ({ ...prev, super: e.target.value }))}
                                       className="w-full p-2.5 rounded-xl border border-stone-200 bg-white text-left font-bold text-xs text-stone-800 focus:ring-2 focus:ring-orange-200 outline-none pl-4 no-spinner"
                                   />
                                   <span className="absolute right-3 top-2.5 text-[10px] font-black text-stone-300 uppercase tracking-widest pointer-events-none">SUP</span>
                              </div>
                          </div>

                          {/* Service Style Toggle */}
                          <div className="flex bg-white border border-stone-200 p-1 rounded-xl shrink-0 h-[42px] mt-4 md:mt-0 w-full md:w-auto">
                              <button
                                onClick={() => setGlobalServiceStyle('boxed')}
                                className={`px-4 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all h-full ${globalServiceStyle === 'boxed' ? 'bg-orange-50 text-orange-600 shadow-sm border border-orange-100' : 'text-stone-400 hover:text-stone-600'}`}
                              >
                                Boxed
                              </button>
                              <button
                                onClick={() => setGlobalServiceStyle('family')}
                                className={`px-4 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all h-full ${globalServiceStyle === 'family' ? 'bg-purple-50 text-purple-600 shadow-sm border border-purple-100' : 'text-stone-400 hover:text-stone-600'}`}
                              >
                                Family
                              </button>
                          </div>

                          <button
                              onClick={applyGlobalQuickFill}
                              title="Fills every day's main entrée with these quantities"
                              className="h-[42px] px-6 bg-orange-500 hover:bg-orange-600 text-white rounded-xl font-black uppercase text-[10px] tracking-widest shadow-lg shadow-orange-500/20 active:scale-95 transition-all flex items-center gap-2 whitespace-nowrap shrink-0 w-full md:w-auto justify-center mt-4 md:mt-0"
                          >
                              Apply to All
                          </button>
                      </div>
                  </div>
              </div>

              {/* Grid */}
              <div className="bg-white rounded-[2.5rem] shadow-xl shadow-stone-200/50 border border-stone-100 overflow-visible">
                  <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse min-w-[800px]">
                          <thead className="bg-orange-50/50 border-b border-stone-100">
                              <tr>
                                  <th className="p-4 pl-6 text-[10px] font-black uppercase tracking-widest text-stone-400 w-32 sticky left-0 bg-orange-50/50 z-10">Date</th>
                                  <th className="p-4 text-[10px] font-black uppercase tracking-widest text-stone-400">Entrée Choice</th>
                                  <th className="p-4 text-[10px] font-black uppercase tracking-widest text-stone-400">Sides & Drinks</th>
                                  <th className="p-4 text-[10px] font-black uppercase tracking-widest text-stone-400 w-44">Regular Qty</th>
                                  <th className="p-4 text-[10px] font-black uppercase tracking-widest text-stone-400 w-44">Junior Qty</th>
                                  <th className="p-4 text-[10px] font-black uppercase tracking-widest text-stone-400 w-44">Super Qty</th>
                              </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100">
                              {daysInMonth.map(day => {
                                  const dateStr = formatDateKey(day);
                                  const menuIds = getDailyMenuIds(dateStr);
                                  // ALL entrée choices for the day — each gets its own qty row.
                                  const dayEntrees = menuIds
                                      .map(id => ITEMS.find(i => i.id === id))
                                      .filter(i => i && i.category === 'entree') as MenuItem[];

                                  if (dayEntrees.length === 0) return null; // Skip days with no menu

                                  // Fetch scheduled sides/drinks
                                  const scheduledSideIds = menuIds.filter(id => {
                                      const i = ITEMS.find(x => x.id === id);
                                      return i && (i.category === 'side' || i.category === 'snack' || i.category === 'drink');
                                  });

                                  // If no specific sides scheduled, fallback to defaults (Apple, Carrots, Milk)
                                  const defaultSideIds = ['s1', 's2', 'd_1pct'];
                                  const idsToShow = scheduledSideIds.length > 0 ? scheduledSideIds : defaultSideIds;
                                  const itemsToShow = idsToShow.map(id => ITEMS.find(i => i.id === id)).filter(Boolean) as MenuItem[];

                                  const dayCounts: Record<string, { regular: number, junior: number, super: number }> = quickFillCounts[dateStr] || {};
                                  const dayActive = Object.values(dayCounts).some(c => c.regular > 0 || c.junior > 0 || c.super > 0);
                                  const multi = dayEntrees.length > 1;

                                  return dayEntrees.map((entree, ei) => {
                                      const counts = dayCounts[entree.id] || { regular: 0, junior: 0, super: 0 };
                                      return (
                                      <tr
                                        key={dateStr + '_' + entree.id}
                                        ref={ei === 0 ? (el => { rowRefs.current[dateStr] = el; }) : undefined}
                                        className={`group transition-colors ${dayActive ? 'bg-orange-50/30' : 'hover:bg-stone-50'} ${multi && ei < dayEntrees.length - 1 ? 'border-b-0' : ''}`}
                                      >
                                          {ei === 0 && (
                                              <td rowSpan={dayEntrees.length} className="p-4 pl-6 sticky left-0 bg-white group-hover:bg-stone-50 transition-colors z-10 border-r border-stone-100/50 align-top">
                                                  <div className="flex flex-col">
                                                      <span className="text-[10px] font-black uppercase tracking-widest text-stone-400">{day.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                                                      <span className="text-xl font-black text-stone-800 font-display">{day.getDate()}</span>
                                                      {multi && <span className="mt-1 text-[9px] font-black uppercase tracking-wider text-orange-500">{dayEntrees.length} choices</span>}
                                                  </div>
                                              </td>
                                          )}
                                          <td className="p-4">
                                              <MenuItemBox item={entree} subtext={multi ? `Choice ${ei + 1}` : undefined} />
                                          </td>
                                          {ei === 0 && (
                                              <td rowSpan={dayEntrees.length} className="p-4 align-top">
                                                  <div className="flex flex-col gap-2">
                                                      {itemsToShow.length > 0 ? (
                                                          itemsToShow.map(item => item && <MenuItemBox key={item.id} item={item} />)
                                                      ) : (
                                                          <MenuItemBox isEmpty={true} />
                                                      )}
                                                  </div>
                                              </td>
                                          )}
                                          <td className="p-4">
                                              <div className="relative">
                                                  <input
                                                      type="number" min="0" placeholder="0"
                                                      value={counts.regular || ''}
                                                      onChange={(e) => handleQuickFillCountChange(dateStr, entree.id, 'regular', e.target.value)}
                                                      className="w-full p-2.5 rounded-xl border border-stone-200 bg-white text-left font-bold text-sm text-stone-800 focus:ring-2 focus:ring-orange-200 outline-none pl-4 no-spinner"
                                                  />
                                                  <span className="absolute right-3 top-3 text-[10px] font-black text-stone-300 uppercase tracking-widest pointer-events-none">REG</span>
                                              </div>
                                          </td>
                                          <td className="p-4">
                                              {entree.juniorPrice != null ? (
                                              <div className="relative">
                                                  <input
                                                      type="number" min="0" placeholder="0"
                                                      value={counts.junior || ''}
                                                      onChange={(e) => handleQuickFillCountChange(dateStr, entree.id, 'junior', e.target.value)}
                                                      className="w-full p-2.5 rounded-xl border border-stone-200 bg-white text-left font-bold text-sm text-stone-800 focus:ring-2 focus:ring-orange-200 outline-none pl-4 no-spinner"
                                                  />
                                                  <span className="absolute right-3 top-3 text-[10px] font-black text-stone-300 uppercase tracking-widest pointer-events-none">JR</span>
                                              </div>
                                              ) : <span className="text-stone-300 font-black pl-4">—</span>}
                                          </td>
                                          <td className="p-4">
                                              {entree.superPrice != null ? (
                                              <div className="relative">
                                                  <input
                                                      type="number" min="0" placeholder="0"
                                                      value={counts.super || ''}
                                                      onChange={(e) => handleQuickFillCountChange(dateStr, entree.id, 'super', e.target.value)}
                                                      className="w-full p-2.5 rounded-xl border border-stone-200 bg-white text-left font-bold text-sm text-stone-800 focus:ring-2 focus:ring-orange-200 outline-none pl-4 no-spinner"
                                                  />
                                                  <span className="absolute right-3 top-3 text-[10px] font-black text-stone-300 uppercase tracking-widest pointer-events-none">SUP</span>
                                              </div>
                                              ) : <span className="text-stone-300 font-black pl-4">—</span>}
                                          </td>
                                      </tr>
                                      );
                                  });
                              })}
                          </tbody>
                      </table>
                  </div>
              </div>

              {/* Footer */}
              <div className="fixed bottom-0 left-0 right-0 bg-white/90 backdrop-blur-md border-t border-stone-200 p-4 z-40 shadow-[0_-10px_40px_rgba(0,0,0,0.1)]">
                  <div className="max-w-7xl mx-auto flex items-center justify-between">
                      <p className="text-xs font-bold text-stone-400 uppercase tracking-widest">
                          {Object.keys(quickFillCounts).filter(k => Object.values(quickFillCounts[k]).some((c: { regular: number, junior: number, super: number }) => c.regular > 0 || c.junior > 0 || c.super > 0)).length} Days Selected
                      </p>
                      <button
                          onClick={saveQuickFill}
                          className="px-8 py-4 bg-emerald-500 text-white font-black rounded-2xl uppercase tracking-widest text-xs hover:bg-emerald-600 shadow-xl shadow-emerald-500/20 active:scale-95 transition-transform"
                      >
                          Confirm Orders
                      </button>
                  </div>
              </div>
          </div>
      );
  }

  // 5. Day Detail View
  if (selectedDay) {
      const dateStr = formatDateKey(selectedDay);
      const menuIds = getDailyMenuIds(dateStr);
      const entrees = menuIds.map(id => ITEMS.find(i => i.id === id)).filter(i => i && i.category === 'entree') as MenuItem[];
      
      return (
        <div className="animate-in fade-in zoom-in-95 duration-200 pb-20">
            <style>{`
                input[type=number]::-webkit-inner-spin-button, 
                input[type=number]::-webkit-outer-spin-button { 
                  -webkit-appearance: none; 
                  margin: 0; 
                }
                input[type=number] {
                  -moz-appearance: textfield;
                }
            `}</style>
            
            {/* Header */}
            <div className="mb-6 flex items-center justify-between">
                <button onClick={() => setSelectedDay(null)} className="group flex items-center gap-2 bg-white px-4 py-2 rounded-full shadow-sm text-stone-500 hover:text-orange-500 font-bold text-xs uppercase tracking-widest transition-all hover:shadow-md">
                    <span className="group-hover:-translate-x-1 transition-transform">←</span> Back to Calendar
                </button>
                <div className="text-right">
                     <p className="text-xs font-bold text-stone-400 uppercase tracking-widest">Ordering for</p>
                     <p className="text-lg font-black text-stone-800 font-display">{selectedDay.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric'})}</p>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Main Content */}
                <div className="lg:col-span-2 space-y-12">
                    {/* ENTREES */}
                    <section className="space-y-4">
                        <div className="flex items-center gap-3 mb-2">
                             <div className="w-8 h-8 rounded-full bg-orange-100 flex items-center justify-center text-orange-600 font-bold text-sm">1</div>
                             <h3 className="text-lg font-black text-stone-800 uppercase tracking-tight font-display">Daily Entrees</h3>
                        </div>
                        {entrees.length === 0 ? (
                            <div className="p-8 bg-stone-50 rounded-[2rem] text-center border-2 border-dashed border-stone-200">
                                <p className="text-stone-400 font-bold uppercase tracking-widest text-xs">No menu scheduled.</p>
                            </div>
                        ) : (
                            entrees.map(item => renderItemRow(item))
                        )}
                    </section>

                    {/* SIDES */}
                    <section className="space-y-4">
                         <div className="flex items-center gap-3 mb-2">
                             <div className="w-8 h-8 rounded-full bg-lime-100 flex items-center justify-center text-lime-600 font-bold text-sm">2</div>
                             <h3 className="text-lg font-black text-stone-800 uppercase tracking-tight font-display">Sides & Snacks</h3>
                        </div>
                        {allSides.map(item => renderItemRow(item))}
                    </section>

                    {/* DRINKS */}
                    <section className="space-y-4">
                         <div className="flex items-center gap-3 mb-2">
                             <div className="w-8 h-8 rounded-full bg-sky-100 flex items-center justify-center text-sky-600 font-bold text-sm">3</div>
                             <h3 className="text-lg font-black text-stone-800 uppercase tracking-tight font-display">Drinks</h3>
                        </div>
                        {allDrinks.map(item => renderItemRow(item))}
                    </section>
                </div>

                {/* Sidebar Summary */}
                <div className="lg:col-span-1">
                    <div className="bg-white p-8 rounded-[2.5rem] sticky top-28 border border-stone-100 shadow-xl shadow-stone-200/50">
                        <h3 className="text-xl font-black text-stone-800 uppercase tracking-tight mb-6 font-display text-center">Day Summary</h3>
                        
                        <div className="space-y-6 mb-8">
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2 block ml-1">Service Style</label>
                                <div className="flex bg-stone-100 p-1.5 rounded-2xl">
                                    <button onClick={() => setServiceStyle('boxed')} className={`flex-1 py-2.5 rounded-xl text-xs font-bold uppercase transition-all shadow-sm ${serviceStyle === 'boxed' ? 'bg-white text-orange-600 shadow-md ring-1 ring-orange-100' : 'text-stone-400 hover:text-stone-600'}`}>Boxed (+10¢)</button>
                                    <button onClick={() => setServiceStyle('family')} className={`flex-1 py-2.5 rounded-xl text-xs font-bold uppercase transition-all shadow-sm ${serviceStyle === 'family' ? 'bg-white text-orange-600 shadow-md ring-1 ring-orange-100' : 'text-stone-400 hover:text-stone-600'}`}>Family</button>
                                </div>
                                {serviceStyle === 'boxed' && <p className="text-[10px] text-orange-500 font-bold mt-2 ml-1 text-center">Includes individual packaging fee</p>}
                            </div>

                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2 block ml-1">Notes</label>
                                <textarea 
                                    value={dayNotes}
                                    onChange={e => setDayNotes(e.target.value)}
                                    placeholder="Delivery instructions..."
                                    className="w-full bg-stone-50 border-none rounded-2xl p-4 text-sm text-stone-700 font-medium resize-none h-24 placeholder:text-stone-400 focus:ring-2 focus:ring-orange-200"
                                />
                            </div>
                        </div>

                        <div className="border-t-2 border-dashed border-stone-100 pt-6 space-y-2">
                             {currentStats.flat && (
                                <div className="flex justify-between items-center text-xs font-bold text-emerald-600 bg-emerald-50 border border-emerald-100 rounded-xl px-3 py-2 mb-1">
                                    <span>📦 Meals ×{currentStats.meals} @ ${flatMealPrice.toFixed(2)}</span>
                                    <span>${currentStats.mealsSubtotal?.toFixed(2)}</span>
                                </div>
                             )}
                             <div className="flex justify-between items-center text-xs font-bold text-stone-500">
                                <span>Total Items</span>
                                <span>{currentStats.totalQty}</span>
                             </div>
                             <div className="flex justify-between items-center text-xs font-bold text-stone-500">
                                <span>{currentStats.flat ? 'Meals + extras' : 'Item Cost'}</span>
                                <span>${currentStats.itemTotal.toFixed(2)}</span>
                             </div>
                             {currentStats.surcharge > 0 && (
                                 <div className="flex justify-between items-center text-xs font-bold text-orange-500">
                                    <span>Boxed Fee</span>
                                    <span>${currentStats.surcharge.toFixed(2)}</span>
                                 </div>
                             )}

                            <div className="flex justify-between items-end pt-4">
                                <span className="text-sm font-bold text-stone-400 uppercase tracking-widest">Est. Total</span>
                                <span className="text-4xl font-black text-stone-800 font-display">${currentStats.grandTotal.toFixed(2)}</span>
                            </div>
                            <button
                                onClick={handleSaveDayOrder}
                                className="w-full py-4 bg-emerald-500 text-white font-black text-sm uppercase tracking-widest rounded-2xl hover:bg-emerald-600 transition-all shadow-lg shadow-emerald-500/20 hover:-translate-y-1 active:scale-95"
                            >
                                {bulkOrders.find(o => o.date === dateStr) ? 'Update Order' : 'Add to Cart'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
      );
  }

  // 6. Main Calendar View
  return (
    <div className="flex flex-col gap-6 animate-in fade-in duration-500 pb-20 mt-2">

        {/* Marketing banners/popups (managed from the admin Marketing tab) */}
        <Announcements announcements={announcements} audience="school" viewerSchoolIds={[user.schoolId || user.id]} />

        {/* Service agreement — only the action-required banner lives on the home page;
            the signed confirmation lives in Edit Profile (school settings). */}
        {agreement && agreementPending && (
            <div className="bg-gradient-to-r from-amber-50 to-orange-50 border-2 border-amber-200 rounded-[2rem] p-5 flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="text-3xl shrink-0">📝</div>
                <div className="flex-1 min-w-0">
                    <p className="font-black text-stone-800 font-display">Action needed: sign your service agreement</p>
                    <p className="text-sm text-stone-500 font-medium mt-0.5">Please review and e-sign your CaterTots Food Service Agreement to finish setting up your account.</p>
                </div>
                <button onClick={() => setShowAgreement(true)} className="shrink-0 px-5 py-3 rounded-xl bg-stone-900 hover:bg-black text-white text-[11px] font-black uppercase tracking-widest transition-colors">Review & sign</button>
            </div>
        )}
        {showAgreement && agreement && (
            <SchoolAgreementModal
                agreement={agreement}
                schoolName={user.schoolName || user.name || 'your school'}
                canSign={agreementPending}
                onClose={() => setShowAgreement(false)}
                onSign={signAgreement}
                busy={signingAgreement}
                history={agreementHistory}
            />
        )}

        {/* Meal-standard certification (set by CaterTots admin) */}
        {(user.dietaryCertifications || []).length > 0 && (
            <div className="bg-emerald-50 border-2 border-emerald-200 rounded-2xl px-4 py-3 flex items-center gap-3">
                {user.dietaryCertifications!.some(c => c.toLowerCase() === 'organic') ? (
                    <img src={usdaOrganicSeal} alt="USDA Certified Organic" className="w-9 h-9 rounded-full object-contain shrink-0 dark:bg-white dark:p-0.5" />
                ) : (
                    <span className="text-2xl shrink-0">🛡️</span>
                )}
                <p className="text-sm font-bold text-emerald-800">Every meal for your school is <b className="font-black">Certified {user.dietaryCertifications!.join(' & ')}</b>.</p>
            </div>
        )}

        {/* On-break notice (outside the configured school year) */}
        {isSchoolOnBreak(user.schoolYearStart, user.schoolYearEnd) && (
            <div className="bg-gradient-to-r from-sky-50 to-orange-50 border-2 border-orange-200 rounded-[2rem] p-6 flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="text-4xl shrink-0">🌞</div>
                <div className="flex-1">
                    <p className="font-black text-stone-800 text-lg font-display">You're on break</p>
                    <p className="text-sm text-stone-500 font-medium mt-0.5">Today is outside your school year, so lunch ordering is paused. We'll be back when the new year starts. Need to adjust your dates? <button onClick={() => setShowSchoolModal(true)} className="text-orange-600 font-bold hover:underline">Update school info</button>.</p>
                </div>
            </div>
        )}

        {/* Edit School Modal */}
        {showSchoolModal && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-stone-900/20 backdrop-blur-sm animate-in fade-in">
                <div className="bg-white w-full max-w-md rounded-[2rem] p-8 shadow-2xl animate-in zoom-in-95 max-h-[90vh] overflow-y-auto custom-scrollbar">
                    <div className="flex justify-between items-center mb-6">
                        <h2 className="text-2xl font-black text-stone-800 font-display">Edit Profile</h2>
                        <button onClick={() => setShowSchoolModal(false)} className="w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center text-stone-400 hover:bg-stone-200">✕</button>
                    </div>
                    <form onSubmit={handleSaveSchoolProfile} className="space-y-5">
                        <p className="text-xs text-stone-400 font-medium -mt-1">Your name, email, phone and mailing address live in <span className="text-orange-600 font-bold">Account &amp; Settings</span> (top-right menu).</p>

                        {/* Service agreement status */}
                        {agreement && (
                            <div className="space-y-2">
                                <p className="text-[11px] font-black text-stone-500 uppercase tracking-widest flex items-center gap-2"><span className="w-5 h-5 rounded-full bg-stone-100 text-stone-600 flex items-center justify-center text-[10px]">📝</span>Service Agreement</p>
                                {agreementPending ? (
                                    <div className="flex items-center justify-between gap-3 bg-amber-50 border border-amber-100 rounded-2xl px-4 py-3">
                                        <p className="text-sm font-bold text-amber-700">Not signed yet.</p>
                                        <button type="button" onClick={() => setShowAgreement(true)} className="text-[11px] font-black uppercase tracking-widest text-amber-700 hover:text-amber-900 transition-colors shrink-0">Review &amp; sign</button>
                                    </div>
                                ) : (
                                    <div className="flex items-center justify-between gap-3 bg-emerald-50 border border-emerald-100 rounded-2xl px-4 py-3">
                                        <p className="text-sm font-bold text-emerald-700">✅ Signed{agreement.signedAt ? ` on ${new Date(agreement.signedAt).toLocaleDateString()}` : ''}.</p>
                                        <button type="button" onClick={() => setShowAgreement(true)} className="text-[11px] font-black uppercase tracking-widest text-emerald-700 hover:text-emerald-900 transition-colors shrink-0">View</button>
                                    </div>
                                )}
                                {agreementHistory.length > 0 && (
                                    <details className="bg-stone-50 border border-stone-100 rounded-2xl px-4 py-2.5">
                                        <summary className="text-[11px] font-black uppercase tracking-widest text-stone-500 cursor-pointer">Past contracts · {agreementHistory.length}</summary>
                                        <div className="divide-y divide-stone-100 mt-2">
                                            {agreementHistory.map(h => (
                                                <div key={(h as any).id} className="flex items-center justify-between gap-3 py-2">
                                                    <p className="text-xs font-bold text-stone-600 truncate">{(h.termsSnapshot?.servicePeriod || h.terms?.servicePeriod || 'Service period —')}<span className="text-stone-400 font-medium"> · {h.signedAt ? new Date(h.signedAt).toLocaleDateString() : ''}</span></p>
                                                    <button type="button" onClick={() => printAgreement(h, user.schoolName || user.name || 'School')} title="This signed copy + its certificate — use Save as PDF" className="text-[11px] font-black uppercase tracking-wide text-stone-500 hover:text-stone-800 transition-colors shrink-0">⬇ PDF</button>
                                                </div>
                                            ))}
                                        </div>
                                    </details>
                                )}
                            </div>
                        )}

                        {/* School details */}
                        <div className="space-y-4">
                            <p className="text-[11px] font-black text-stone-500 uppercase tracking-widest flex items-center gap-2"><span className="w-5 h-5 rounded-full bg-lime-100 text-lime-700 flex items-center justify-center text-[10px]">🏫</span>School Details</p>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1 block">School Name</label>
                                <input required value={editSchoolName} onChange={(e) => setEditSchoolName(e.target.value)} className="w-full bg-stone-50 border-none rounded-2xl py-3 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-orange-200" />
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1 block">School Address</label>
                                <AddressAutocompleteInput required value={editSchoolAddress} onChange={v => { setEditSchoolAddress(v); setEditSchoolLat(null); setEditSchoolLng(null); }} onPlace={p => { setEditSchoolAddress(p.address); setEditSchoolLat(p.lat); setEditSchoolLng(p.lng); }} className="w-full bg-stone-50 border-none rounded-2xl py-3 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-orange-200" />
                                {editSchoolLat != null && <p className="text-[10px] font-bold text-emerald-600 ml-1 mt-1">📍 Exact location captured — delivery zone auto-set</p>}
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1 block">School Phone</label>
                                <input value={editSchoolPhone} onChange={(e) => setEditSchoolPhone(e.target.value)} className="w-full bg-stone-50 border-none rounded-2xl py-3 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-orange-200" />
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1 block">Parent Access Code</label>
                                <input required value={editSchoolCode} onChange={(e) => setEditSchoolCode(e.target.value.toUpperCase())} className={`w-full bg-stone-50 border-none rounded-2xl py-3 px-4 font-bold text-stone-800 uppercase tracking-widest focus:ring-2 ${codeStatus === 'taken' ? 'ring-2 ring-red-300 focus:ring-red-300' : 'focus:ring-orange-200'}`} />
                                {codeStatus !== 'idle' && (
                                    <p className={`text-[11px] font-bold mt-1.5 ml-1 ${codeStatus === 'available' ? 'text-emerald-600' : codeStatus === 'taken' ? 'text-brand-red' : 'text-stone-400'}`}>
                                        {codeStatus === 'checking' && 'Checking availability…'}
                                        {codeStatus === 'available' && '✓ This code is available'}
                                        {codeStatus === 'taken' && '✗ That code is already taken by another school'}
                                    </p>
                                )}
                                <p className="text-[10px] text-stone-400 mt-1 ml-1">Parents enter this code to join your school. It must be unique.</p>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1 block">Year starts</label>
                                    <input type="date" value={editYearStart} onChange={(e) => setEditYearStart(e.target.value)} className="w-full bg-stone-50 border-none rounded-2xl py-3 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-orange-200" />
                                </div>
                                <div>
                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1 block">Year ends</label>
                                    <input type="date" value={editYearEnd} onChange={(e) => setEditYearEnd(e.target.value)} className="w-full bg-stone-50 border-none rounded-2xl py-3 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-orange-200" />
                                </div>
                            </div>
                        </div>

                        <button type="submit" disabled={codeStatus === 'taken'} className="w-full py-4 mt-2 rounded-2xl bg-brand-green text-white font-black text-sm uppercase tracking-widest hover:bg-brand-greenDark shadow-lg shadow-brand-green/20 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-brand-green">Save Changes</button>
                    </form>

                    {/* Team members — the OWNER manages staff in a dedicated, roomier modal */}
                    {(!user.schoolId || user.schoolId === user.id) && (
                        <div className="mt-6 pt-6 border-t border-stone-100">
                            <button type="button" onClick={() => setShowTeamModal(true)} className="w-full flex items-center justify-between gap-3 bg-stone-50 hover:bg-stone-100 rounded-2xl px-4 py-4 text-left transition-colors">
                                <div>
                                    <p className="font-black text-stone-800 text-sm flex items-center gap-2">👥 Team members</p>
                                    <p className="text-xs text-stone-500 font-medium mt-0.5">Add or remove staff who share this school's account.</p>
                                </div>
                                <span className="shrink-0 text-stone-400"><svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg></span>
                            </button>
                        </div>
                    )}
                </div>
            </div>
        )}

        {/* Team members modal — roomy, dedicated popup */}
        {showTeamModal && (!user.schoolId || user.schoolId === user.id) && (
            <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-sm animate-in fade-in" onClick={() => setShowTeamModal(false)}>
                <div className="bg-white w-full max-w-xl rounded-[2rem] p-8 shadow-2xl animate-in zoom-in-95 max-h-[90vh] overflow-y-auto custom-scrollbar" onClick={(e) => e.stopPropagation()}>
                    <div className="flex justify-end -mt-2 -mr-2 mb-1">
                        <button onClick={() => setShowTeamModal(false)} className="w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center text-stone-400 hover:bg-stone-200">✕</button>
                    </div>
                    <SchoolTeam bare />
                </div>
            </div>
        )}

        {/* Banner — month, school name & view switcher (matches the parent portal) */}
        <div className="relative group rounded-[2.5rem] mb-4">
            <div className="absolute inset-0 bg-white rounded-[2.5rem] shadow-xl shadow-stone-200/50 border border-white overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-orange-50 rounded-full -translate-y-1/2 translate-x-1/2 group-hover:scale-110 transition-transform duration-700"></div>
                <div className="absolute bottom-0 left-0 w-32 h-32 bg-lime-50 rounded-full translate-y-1/2 -translate-x-1/2 group-hover:scale-110 transition-transform duration-700 delay-100"></div>
            </div>
            <div className="relative z-10 p-6 md:p-8 flex flex-col md:flex-row justify-between items-center gap-6">
                {/* Month nav + school name */}
                <div className="flex items-center gap-6">
                    <button onClick={handlePrevDate} className="w-12 h-12 rounded-full bg-brand-red text-white flex items-center justify-center hover:bg-red-600 shadow-md shadow-brand-red/30 hover:-translate-y-0.5 active:translate-y-0 transition-all">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
                    </button>
                    <div className="text-center min-w-[140px]">
                        <p className="text-xs font-black uppercase tracking-widest text-stone-400 mb-1">{currentMonth.getFullYear()}</p>
                        <h2 className="text-4xl md:text-5xl font-black text-stone-800 font-display tracking-tighter leading-none whitespace-nowrap">{viewTitle}</h2>
                        <div className="flex items-center justify-center gap-1.5 mt-2 opacity-70 hover:opacity-100 transition-opacity">
                            <svg className="w-3 h-3 text-stone-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                            <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500 truncate max-w-[180px]">{assignedSchool.name}</span>
                            <button onClick={() => setShowSchoolModal(true)} title="Edit school info" aria-label="Edit school info" className="w-6 h-6 rounded-full flex items-center justify-center text-stone-400 hover:text-white hover:bg-brand-red transition-colors">
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536M9 11l6.232-6.232a2 2 0 112.828 2.828L11.828 13.828 8 15l1.172-3.828z" /></svg>
                            </button>
                        </div>
                    </div>
                    <button onClick={handleNextDate} className="w-12 h-12 rounded-full bg-brand-red text-white flex items-center justify-center hover:bg-red-600 shadow-md shadow-brand-red/30 hover:-translate-y-0.5 active:translate-y-0 transition-all">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                    </button>
                </div>

                {/* View switcher */}
                <div className="flex items-center gap-2 p-1 bg-stone-100 rounded-xl">
                    {[
                        { id: 'month', label: 'Month', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="16" rx="2" /><path strokeLinecap="round" d="M3 10h18M8 3v4M16 3v4" /></svg> },
                        { id: 'week', label: 'Week', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="16" rx="2" /><path strokeLinecap="round" d="M9 5v16M15 5v16" /></svg> },
                        { id: 'list', label: 'List', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" /></svg> },
                    ].map(item => (
                        <button
                            key={item.id}
                            onClick={() => setCalendarView(item.id as any)}
                            title={item.label}
                            className={`p-2 rounded-lg transition-all ${calendarView === item.id ? 'bg-orange-500 text-white shadow-sm' : 'text-stone-400 hover:text-stone-600'}`}
                        >
                            {item.icon}
                        </button>
                    ))}
                    <div className="w-[1px] h-6 bg-stone-200 mx-1"></div>
                    <button
                        onClick={() => setViewMode('quick-fill')}
                        title="Quick Fill"
                        className="p-2 rounded-lg transition-all text-orange-500 hover:bg-orange-50 hover:text-orange-600"
                    >
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                    </button>
                </div>
            </div>
        </div>

        {/* List View */}
        {calendarView === 'list' && (
            <div className="bg-white rounded-[3rem] border border-stone-100 shadow-sm overflow-hidden animate-in fade-in slide-in-from-bottom-2">
                <div className="divide-y divide-stone-100">
                    {daysInMonth.map((day, idx) => {
                        const dateStr = formatDateKey(day);
                        const isPast = day < new Date(new Date().setHours(0,0,0,0));
                        const existingOrder = bulkOrders.find(o => o.date === dateStr && o.status !== 'cancelled');
                        const isWeekend = day.getDay() === 0 || day.getDay() === 6;
                        const menuIds = getDailyMenuIds(dateStr);
                        const entreeId = menuIds.find(id => ITEMS.find(i => i.id === id && i.category === 'entree'));
                        const entree = entreeId ? ITEMS.find(i => i.id === entreeId) : null;
                        const hasMenu = !!entree;
                        // "Closed" = a weekend or a past day with nothing ordered. A day with no
                        // published menu isn't orderable, so it can't be clicked either.
                        const isClosed = isWeekend || (isPast && !existingOrder);
                        const clickable = hasMenu && !isPast && !isWeekend;
                        // Show the meal only on days that actually have an order — an un-ordered
                        // day's menu preview made the calendar read as if it was already booked.
                        const showMeal = !!existingOrder && !!entree;

                        return (
                            <div
                                key={idx}
                                id={`school-list-day-${dateStr}`}
                                onClick={() => clickable && setSelectedDay(day)}
                                className={`p-6 flex items-center gap-6 group transition-colors ${clickable ? 'hover:bg-orange-50 cursor-pointer' : 'bg-stone-50/50 cursor-default'} ${new Date().toISOString().split('T')[0] === dateStr ? 'ring-2 ring-inset ring-sky-300 bg-sky-50/40' : ''}`}
                            >
                                <div className="w-16 text-center shrink-0">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-stone-400">{day.toLocaleDateString('en-US', { weekday: 'short' })}</p>
                                    <p className={`text-2xl font-black font-display ${isClosed ? 'text-stone-300' : 'text-stone-800'}`}>{day.getDate()}</p>
                                </div>

                                <div className="flex-1">
                                    {showMeal ? (
                                        <div className="flex items-center gap-4">
                                            <img src={entree!.image} className={`w-12 h-12 rounded-xl object-cover shadow-sm ${isPast ? 'grayscale opacity-50' : ''}`} />
                                            <div>
                                                <p className={`font-bold text-sm ${isPast ? 'text-stone-400' : 'text-stone-800'}`}>{entree!.name}</p>
                                                <p className="text-xs text-stone-400 line-clamp-1">{entree!.description}</p>
                                            </div>
                                        </div>
                                    ) : (
                                        <p className={`font-bold text-xs uppercase tracking-widest ${clickable ? 'text-stone-400 group-hover:text-orange-500 transition-colors' : 'text-stone-300'}`}>{clickable ? 'Tap to order' : (isPast || isWeekend ? 'Closed' : dayOffLabel(dateStr, 'Menu Coming Soon'))}</p>
                                    )}
                                </div>

                                <div className="shrink-0 flex items-center gap-2">
                                    {existingOrder ? (
                                        <>
                                            {/* Past orders use a neutral slate badge so they don't read like a
                                                fresh, upcoming order (which stays green). */}
                                            <div className={`flex items-center gap-4 px-4 py-2 rounded-xl border ${isPast ? 'bg-slate-50 text-slate-500 border-slate-200' : 'bg-emerald-50 text-emerald-600 border-emerald-100'}`}>
                                                <div>
                                                    <span className="text-[10px] font-bold uppercase tracking-wide block leading-none mb-1">{isPast ? 'Delivered' : 'Ordered'}</span>
                                                    <span className="text-lg font-black leading-none">{existingOrder.items.reduce((acc, i) => acc + i.quantity, 0)}</span>
                                                </div>
                                            </div>
                                            {!isPast && (
                                                <div className="flex flex-col gap-1.5" onClick={(e) => e.stopPropagation()}>
                                                    <button onClick={() => setSelectedDay(day)} className="px-2.5 py-1 rounded-full bg-stone-100 text-stone-600 hover:bg-orange-100 hover:text-orange-700 text-[9px] font-black uppercase tracking-wider transition-colors">Edit</button>
                                                    <button onClick={() => { if (window.confirm('Cancel this delivery?')) onRemoveBulkOrder(existingOrder.id); }} className="px-2.5 py-1 rounded-full bg-rose-50 text-brand-red hover:bg-brand-red hover:text-white text-[9px] font-black uppercase tracking-wider transition-colors">Cancel</button>
                                                </div>
                                            )}
                                            {isPast && isMealOver(dateStr) && renderSchoolRating(existingOrder)}
                                        </>
                                    ) : clickable ? (
                                        <div className="w-10 h-10 rounded-full bg-stone-100 flex items-center justify-center text-stone-400 group-hover:bg-orange-100 group-hover:text-orange-500 transition-colors">
                                            +
                                        </div>
                                    ) : (
                                        <span className="text-[10px] font-bold text-stone-300 uppercase tracking-widest">{isPast || isWeekend ? 'Closed' : dayOffLabel(dateStr, 'Menu Coming Soon')}</span>
                                    )}
                                </div>
                            </div>
                        )
                    })}
                </div>
            </div>
        )}

        {/* Grid View (Month/Week) */}
        {calendarView !== 'list' && (
            <div className={`grid gap-6 ${calendarView === 'month' ? 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5' : 'grid-cols-1 sm:grid-cols-5'}`}>
                {(calendarView === 'month' ? daysInMonth : daysInWeek).map((day, idx) => {
                    const dateStr = formatDateKey(day);
                    const isToday = new Date().toISOString().split('T')[0] === dateStr;
                    const isPast = day < new Date(new Date().setHours(0,0,0,0));
                    const existingOrder = bulkOrders.find(o => o.date === dateStr && o.status !== 'cancelled');
                    const isWeekend = day.getDay() === 0 || day.getDay() === 6;
                    const dailyMenuIds = getDailyMenuIds(dateStr);
                    const hasMenu = dailyMenuIds.length > 0;
                    // "Closed" = a weekend or a past day with nothing ordered. A day with no
                    // published menu isn't orderable, so it can't be clicked.
                    const isClosed = isWeekend || (isPast && !existingOrder);
                    const clickable = hasMenu && !isPast && !isWeekend;
                    
                    // Get the main entree to show image in weekly view
                    const entreeId = dailyMenuIds.find(id => ITEMS.find(i => i.id === id && i.category === 'entree'));
                    const entree = entreeId ? ITEMS.find(i => i.id === entreeId) : null;

                    // Visual State — subtle outlined cards (matches the parent portal); the
                    // app remaps Tailwind `orange` to brand-green, so these are green lines.
                    let cardBg = "bg-white dark:bg-stone-850 border-stone-100 dark:border-stone-800 hover:border-orange-200 dark:hover:border-stone-700 hover:-translate-y-1";
                    let shadow = "shadow-sm hover:shadow-lg hover:shadow-orange-100 dark:hover:shadow-none";
                    let dateColor = "text-stone-800 dark:text-stone-100";

                    if (isClosed) {
                        cardBg = "bg-stone-50 dark:bg-stone-900 border-stone-200/70 dark:border-stone-800 opacity-90";
                        shadow = "shadow-none";
                        dateColor = "text-stone-400 dark:text-stone-600";
                    } else if (existingOrder) {
                        // Past (delivered) orders use a neutral slate outline so they don't
                        // read like a fresh, upcoming order (which stays green).
                        cardBg = isPast ? "bg-white dark:bg-stone-850 border-slate-300 dark:border-slate-700 ring-4 ring-slate-50" : "bg-white dark:bg-stone-850 border-emerald-400 ring-4 ring-emerald-50";
                        shadow = isPast ? "shadow-lg shadow-slate-100 dark:shadow-none" : "shadow-lg shadow-emerald-100 dark:shadow-none";
                    } else if (isToday) {
                        cardBg = "bg-white dark:bg-stone-850 border-sky-400 ring-4 ring-sky-100";
                    }
                    // Today always gets a distinct sky outline, even when it has an order.
                    const todayOutline = isToday ? ' !border-sky-400 !ring-sky-200 ring-4' : '';

                    // Calculate total meals
                    const totalMeals = existingOrder ? existingOrder.items.reduce((acc, i) => acc + i.quantity, 0) : 0;
                    
                    // WEEKLY VIEW SPECIFIC RENDER
                    if (calendarView === 'week') {
                        return (
                            <div
                                key={idx}
                                onClick={() => clickable && setSelectedDay(day)}
                                className={`min-h-[24rem] rounded-[3rem] p-4 flex flex-col transition-all group relative overflow-hidden border-2 ${cardBg} ${shadow}${todayOutline} ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
                            >
                                <div className="text-center mb-6 mt-2">
                                    <p className="text-xs font-black uppercase tracking-widest text-stone-400 mb-1">{day.toLocaleDateString('en-US', { weekday: 'long' })}</p>
                                    <p className={`text-5xl font-black font-display ${isClosed ? 'text-stone-300' : dateColor}`}>{day.getDate()}</p>
                                </div>

                                {/* Meal Preview — only shown when there's an order; un-ordered days
                                    show a neutral 'Order' prompt so they don't look already booked. */}
                                <div className="flex-1 flex flex-col items-center justify-center text-center">
                                    {existingOrder && entree ? (
                                        <>
                                            <img src={entree.image} className={`w-24 h-24 rounded-full object-cover shadow-md mb-4 bg-stone-100 ${isPast ? 'grayscale opacity-60' : ''}`} />
                                            <p className="font-bold text-stone-800 text-sm leading-tight px-2">{entree.name}</p>
                                            <div className="mt-4 flex flex-col items-center">
                                                <p className={`text-3xl font-black leading-none ${isPast ? 'text-slate-500' : 'text-emerald-600'}`}>{totalMeals}</p>
                                                <p className={`text-[10px] font-black uppercase tracking-widest ${isPast ? 'text-slate-400' : 'text-emerald-400'}`}>{isPast ? 'Delivered' : 'Ordered'}</p>
                                                {!isPast ? (
                                                    <div className="flex flex-wrap justify-center gap-1.5 mt-3" onClick={(e) => e.stopPropagation()}>
                                                        <button onClick={() => setSelectedDay(day)} className="px-3 py-1.5 rounded-full bg-stone-100 text-stone-600 hover:bg-orange-100 hover:text-orange-700 text-[10px] font-black uppercase tracking-wider transition-colors">Edit</button>
                                                        <button onClick={() => { if (window.confirm('Cancel this delivery?')) onRemoveBulkOrder(existingOrder.id); }} className="px-3 py-1.5 rounded-full bg-rose-50 text-brand-red hover:bg-brand-red hover:text-white text-[10px] font-black uppercase tracking-wider transition-colors">Cancel</button>
                                                    </div>
                                                ) : isMealOver(dateStr) ? (
                                                    <div className="mt-3"><p className="text-[9px] font-black uppercase tracking-widest text-stone-400 mb-1.5">How was it?</p>{renderSchoolRating(existingOrder)}</div>
                                                ) : null}
                                            </div>
                                        </>
                                    ) : clickable ? (
                                        <div className="flex flex-col items-center text-center">
                                            <span className="w-14 h-14 rounded-full bg-stone-100 group-hover:bg-orange-100 flex items-center justify-center text-3xl text-stone-400 group-hover:text-orange-500 transition-colors mb-3">+</span>
                                            <span className="text-[11px] font-black uppercase tracking-widest text-stone-400 group-hover:text-orange-500 transition-colors">Tap to order</span>
                                        </div>
                                    ) : (
                                        <p className="text-stone-300 font-bold text-xs uppercase tracking-widest">{isPast || isWeekend ? 'Closed' : dayOffLabel(dateStr, 'Menu Coming Soon')}</p>
                                    )}
                                </div>
                            </div>
                        );
                    }

                    // MONTHLY VIEW SPECIFIC RENDER
                    return (
                        <div
                            key={idx}
                            onClick={() => clickable && setSelectedDay(day)}
                            className={`min-h-[180px] rounded-[2rem] p-6 flex flex-col justify-between transition-all group relative overflow-hidden border-2 ${cardBg} ${shadow}${todayOutline} ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
                        >
                            <div className="flex justify-between items-start">
                                <div className="flex flex-col">
                                    <span className={`text-xs font-black uppercase tracking-widest mb-1 ${isClosed ? 'text-stone-300' : 'text-stone-400'}`}>
                                        {day.toLocaleDateString('en-US', { weekday: 'short' })}
                                    </span>
                                    <span className={`text-4xl font-black tracking-tighter font-display ${dateColor}`}>
                                        {day.getDate()}
                                    </span>
                                </div>
                                {existingOrder && (
                                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-lg shadow-sm ${isPast ? 'bg-slate-100 text-slate-500' : 'bg-emerald-100 text-emerald-600'}`}>
                                        ✓
                                    </div>
                                )}
                            </div>

                            {/* Weekend or past, un-ordered day → just reads "Closed" */}
                            {isClosed && !existingOrder && (
                                <div className="mt-auto self-center w-full text-center">
                                    <span className="text-[10px] font-bold text-stone-300 uppercase tracking-widest">Closed</span>
                                </div>
                            )}

                            {!isClosed && !existingOrder && (
                                <div className="mt-auto self-center w-full">
                                    {hasMenu ? (
                                        // Open, un-ordered day: neutral 'add' prompt — NOT the day's meal
                                        // photo, which made the calendar read as already booked.
                                        <div className="flex flex-col items-center text-center">
                                            <span className="w-12 h-12 rounded-full bg-stone-100 group-hover:bg-orange-100 flex items-center justify-center text-2xl text-stone-400 group-hover:text-orange-500 transition-colors mb-2">+</span>
                                            <span className="text-[10px] font-black uppercase tracking-wider text-stone-400 group-hover:text-orange-500 transition-colors">Tap to order</span>
                                        </div>
                                    ) : (
                                        <span className="text-[10px] font-bold text-stone-300 uppercase tracking-widest">{dayOffLabel(dateStr, 'Menu Coming Soon')}</span>
                                    )}
                                </div>
                            )}

                            {existingOrder && (
                                <div className="mt-auto flex flex-col items-center text-center w-full">
                                    {entree && (
                                        <>
                                            <img src={entree.image} className={`w-16 h-16 rounded-full object-cover shadow-sm bg-white border-2 border-white mb-2 ${isPast ? 'grayscale opacity-60' : ''}`} />
                                            <p className="text-[10px] font-bold text-stone-800 leading-tight line-clamp-1 px-1 mb-1.5 w-full">{entree.name}</p>
                                        </>
                                    )}
                                    <p className={`text-2xl font-black leading-none ${isPast ? 'text-slate-500' : 'text-emerald-600'}`}>{totalMeals}</p>
                                    <p className={`text-[10px] font-black uppercase tracking-widest ${isPast ? 'text-slate-400' : 'text-emerald-500'}`}>{isPast ? 'Meals Delivered' : 'Meals Ordered'}</p>
                                    {!isPast ? (
                                        <div className="flex flex-wrap justify-center gap-1.5 mt-2" onClick={(e) => e.stopPropagation()}>
                                            <button onClick={() => setSelectedDay(day)} className="px-2.5 py-1 rounded-full bg-stone-100 text-stone-600 hover:bg-orange-100 hover:text-orange-700 text-[9px] font-black uppercase tracking-wider transition-colors">Edit</button>
                                            <button onClick={() => { if (window.confirm('Cancel this delivery?')) onRemoveBulkOrder(existingOrder.id); }} className="px-2.5 py-1 rounded-full bg-rose-50 text-brand-red hover:bg-brand-red hover:text-white text-[9px] font-black uppercase tracking-wider transition-colors">Cancel</button>
                                        </div>
                                    ) : isMealOver(dateStr) ? (
                                        <div className="mt-2"><p className="text-[8px] font-black uppercase tracking-widest text-stone-400 mb-1">How was it?</p>{renderSchoolRating(existingOrder)}</div>
                                    ) : null}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        )}
    </div>
  );
};

export default SchoolPortal;
