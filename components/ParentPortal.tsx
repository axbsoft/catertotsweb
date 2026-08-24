
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { User, OrderDetail, MenuItem, ViewMode, PortionSize, Student, MealRating, Announcement, Coupon } from '../types';
import logo from '../src/assets/images/Webp.svg';
import usdaOrganicSeal from '../src/assets/images/Organic_Certification[1].webp';
import { SCHOOLS, formatDateKey, ALLERGEN_LIST, isOrderEditable, getRefundRate, getOrderWindow, isSchoolOnBreak, allergenConflicts, mealAllergenConflicts, isItemSafe, itemOptionsDelta, itemOptionLabels, availableItemOptions, UPGRADE_PRESETS, GRADE_OPTIONS, PALETTE_OPTIONS, sortMenuForPalette, MEMBERSHIP_MONTHLY_PRICE, LUNCHES_PER_MONTH, slugifyOption, EMERGENCY_SIDE_IDS, EMERGENCY_DRINK_ID, isWithinBirthdayWindow, birthdayThisYear, BIRTHDAY_TREAT_WINDOW_DAYS, portionPrice, portionShort } from '../constants';
import { stripeService } from '../services/stripeService'; // Import Stripe Service
import { listSchoolDirectory, getSchoolDirectoryEntry } from '../services/schoolService';
import MembershipPage from './MembershipPage';
import Announcements from './Announcements';
import RewardsCard from './RewardsCard';
import LunchFundCard from './LunchFundCard';
import WalletTopUp from './WalletTopUp';
import RedeemGiftCard from './RedeemGiftCard';
import NutritionReport from './NutritionReport';
import Mascot from './Mascot';
import HelpCenter from './HelpCenter';
import GettingStarted from './GettingStarted';
import { marketingService, evaluateCoupon } from '../services/marketingService';
import { collection, query, where, getDocs, doc, getDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';

// Dietary tags parents can filter entrees by (matched against item.tags, case-insensitive).
const DIETARY_FILTERS = ['Vegetarian', 'Vegan', 'Gluten Free', 'Dairy Free', 'Nut Free', 'Halal'];

// Loyalty display constants (mirror api/_lib/loyalty.ts). Points are awarded
// server-side at checkout — 10 per meal, 100 pts = $1 in rewards.
const POINTS_PER_MEAL = 10;
const POINTS_PER_DOLLAR = 100;

// --- CUSTOM DROPDOWN COMPONENT ---
interface CustomFoodSelectProps {
    value: string;
    onChange: (val: string) => void;
    options: MenuItem[];
    placeholder?: string;
    allowNone?: boolean;
    activeStudent?: Student;
    className?: string;
    alignRight?: boolean;
    onOpen?: () => void;
}

const CustomFoodSelect: React.FC<CustomFoodSelectProps> = ({ 
    value, onChange, options, placeholder = "Select...", allowNone = true, activeStudent, className = "", alignRight = false, onOpen
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const selectedItem = options.find(i => i.id === value);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    // Auto-scroll into view when opened
    useEffect(() => {
        if (isOpen && dropdownRef.current) {
            setTimeout(() => {
                dropdownRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }, 100);
        }
    }, [isOpen]);

    const getPrice = (item: MenuItem) => {
        if (!activeStudent) return item.price;
        return portionPrice(item, activeStudent.portionSize);
    };

    return (
        <div className={`relative w-full ${className}`} ref={containerRef} style={{ zIndex: isOpen ? 50 : 'auto' }}>
            <button 
                type="button"
                onClick={() => {
                    const nextState = !isOpen;
                    setIsOpen(nextState);
                    if (nextState && onOpen) onOpen();
                }}
                className={`w-full p-2 rounded-xl border flex items-center gap-3 text-left transition-all bg-white relative z-0 ${
                   isOpen ? 'ring-2 ring-orange-200 border-orange-300 shadow-md' : 'border-stone-200 hover:border-orange-200 hover:shadow-sm'
                }`}
            >
                {selectedItem ? (
                   <>
                     <div className="w-8 h-8 rounded-lg bg-stone-100 overflow-hidden shrink-0 border border-stone-100">
                         <img src={selectedItem.image} className="w-full h-full object-cover" alt="" />
                     </div>
                     <div className="flex-1 min-w-0">
                       <div className="font-bold text-xs truncate text-stone-800">{selectedItem.name}</div>
                       <div className="text-[10px] text-stone-500 font-bold">${getPrice(selectedItem).toFixed(2)}</div>
                     </div>
                   </>
                ) : (
                   <span className="text-xs font-bold text-stone-400 px-1 py-1.5 truncate">{placeholder}</span>
                )}
                <div className="ml-auto pl-1 text-stone-400 shrink-0">
                   <svg className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                       <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                   </svg>
                </div>
            </button>

            {isOpen && (
                <div ref={dropdownRef} className={`absolute top-full ${alignRight ? 'right-0' : 'left-0'} w-[280px] max-h-[50vh] overflow-y-auto bg-white rounded-xl shadow-xl border border-stone-100 z-50 mt-2 p-2 custom-scrollbar animate-in fade-in zoom-in-95 duration-100`}>
                   {allowNone && (
                     <div 
                       onClick={() => { onChange(''); setIsOpen(false); }}
                       className="p-3 rounded-lg hover:bg-stone-50 cursor-pointer text-xs font-bold text-stone-400 mb-1 transition-colors"
                     >
                       (None)
                     </div>
                   )}
                   {options.map(item => (
                     <div 
                       key={item.id}
                       onClick={() => { onChange(item.id); setIsOpen(false); }}
                       className={`p-2 rounded-xl flex items-center gap-3 cursor-pointer mb-1 transition-all group ${value === item.id ? 'bg-orange-50 ring-1 ring-orange-100' : 'hover:bg-stone-50'}`}
                     >
                        <div className="w-10 h-10 rounded-lg bg-stone-100 overflow-hidden shrink-0 border border-stone-100 group-hover:border-stone-200 transition-colors">
                            <img src={item.image} className="w-full h-full object-cover" alt="" />
                        </div>
                        <div className="flex-1 min-w-0">
                           <div className={`font-bold text-xs truncate ${value === item.id ? 'text-orange-700' : 'text-stone-800'}`}>{item.name}</div>
                           <div className="text-[10px] text-stone-400 font-medium line-clamp-1">{item.description}</div>
                        </div>
                        <div className={`font-black text-xs shrink-0 ${value === item.id ? 'text-orange-600' : 'text-stone-800'}`}>${getPrice(item).toFixed(2)}</div>
                     </div>
                   ))}
                </div>
            )}
        </div>
    );
};

interface ParentPortalProps {
  user: User;
  orders: OrderDetail[];
  onAddOrder: (order: OrderDetail) => void;
  onAddMultipleOrders?: (orders: OrderDetail[]) => void;
  onEditPaidOrder?: (order: OrderDetail, opts?: { menuChange?: boolean }) => Promise<{ ok?: boolean; refund?: number; totalPrice?: number; requiresPayment?: boolean; delta?: number; configured?: boolean; error?: string }>;
  onCancelOrder: (orderId: string, fullCredit?: boolean, silent?: boolean) => void;
  onConfirmOrders: (creditUsed?: number) => void;
  onRateOrder: (orderId: string, ratings: Record<string, MealRating>) => void;
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  homeSignal?: number;
  menuItems: MenuItem[];
  menuSchedule: Record<string, string[]>;
  holidays?: Record<string, string>;
  onUpdateUser: (updates: Partial<User>) => void;
  announcements?: Announcement[];
  feedbackOrderId?: string | null;   // from a label QR (?feedback=…) — rate this meal
  onFeedbackHandled?: () => void;
}

interface QuickFillItem {
    entreeId: string;
    side1Id: string;
    side2Id: string;
    drinkId: string;
}

const ParentPortal: React.FC<ParentPortalProps> = ({
  user,
  orders,
  onAddOrder,
  onAddMultipleOrders,
  onEditPaidOrder,
  onCancelOrder,
  onConfirmOrders,
  onRateOrder,
  viewMode,
  setViewMode,
  homeSignal,
  menuItems: rawMenuItems,
  menuSchedule,
  holidays = {},
  onUpdateUser,
  announcements = [],
  feedbackOrderId,
  onFeedbackHandled,
}) => {
  const students = user.students || [];
  const [selectedStudentId, setSelectedStudentId] = useState<string>(students[0]?.id || '');
  // The header ⭐ Rewards icon opens the dedicated Rewards & Wallet page.
  const [refCopied, setRefCopied] = useState(false);
  useEffect(() => {
    const open = () => setViewMode('rewards');
    window.addEventListener('catertots:open-rewards', open);
    return () => window.removeEventListener('catertots:open-rewards', open);
  }, []);
  
  // Student Dropdown State
  const [isStudentDropdownOpen, setIsStudentDropdownOpen] = useState(false);
  const studentDropdownRef = useRef<HTMLDivElement>(null);

  // Checkout State
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [useCredits, setUseCredits] = useState(true);
  const [donationAmount, setDonationAmount] = useState<number>(0);
  const [customDonation, setCustomDonation] = useState<string>('');

  // Coupon / promo code state for the checkout bag.
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [couponError, setCouponError] = useState('');
  const [couponChecking, setCouponChecking] = useState(false);

  // When a parent taps a past-cutoff (locked) order, we explain why it's locked
  // and offer the one legitimate action left — cancelling for the tiered credit.
  const [lockedOrder, setLockedOrder] = useState<OrderDetail | null>(null);

  // Menu View State
  const [menuViewMonth, setMenuViewMonth] = useState(new Date());
  const [viewItemDetails, setViewItemDetails] = useState<MenuItem | null>(null);

  // History View State
  const [expandedMonths, setExpandedMonths] = useState<Set<string>>(new Set());

  // Wallet + receipts
  interface WalletTxn { id: string; date: string; type: string; amount: number; description: string; }
  const [walletTxns, setWalletTxns] = useState<WalletTxn[]>([]);
  const [walletOpen, setWalletOpen] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<OrderDetail | null>(null);
  // Which bag card's portion dropdown is open (custom menu — a native <select> would be
  // forced to 16px on mobile by the global iOS-zoom rule and blow up the tiny pill).
  const [portionMenuId, setPortionMenuId] = useState<string | null>(null);
  // Tots Club upsell banner: dismissible, and only re-appears once per calendar month
  // (until the family joins). We store the month it was last dismissed in localStorage.
  const upsellMonthKey = new Date().toISOString().slice(0, 7); // YYYY-MM
  const [clubUpsellClosed, setClubUpsellClosed] = useState<boolean>(() => {
      try { return localStorage.getItem('ct_club_upsell_month') === upsellMonthKey; } catch { return false; }
  });
  const dismissClubUpsell = () => {
      try { localStorage.setItem('ct_club_upsell_month', upsellMonthKey); } catch { /* ignore */ }
      setClubUpsellClosed(true);
  };

  // Subscribe to this parent's wallet ledger (credits & usage).
  useEffect(() => {
      if (!user?.id) return;
      const q = query(collection(db, 'transactions'), where('userId', '==', user.id));
      const unsub = onSnapshot(q, (snap) => {
          const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as WalletTxn));
          list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
          setWalletTxns(list);
      }, () => setWalletTxns([]));
      return () => unsub();
  }, [user?.id]);

  // Auto-clear stale bag items: a pending (unconfirmed) meal whose ordering window has
  // fully closed (past the day-before emergency cut-off / a past date) can never be
  // checked out, so silently drop it from the bag. A ref guards against re-firing for
  // the same id while the optimistic cancel propagates.
  const autoRemovedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
      orders.forEach(o => {
          if (o.status !== 'pending') return;
          if (autoRemovedRef.current.has(o.id)) return;
          if (getOrderWindow(o.date) === 'closed') {
              autoRemovedRef.current.add(o.id);
              onCancelOrder(o.id, false, true);
          }
      });
  }, [orders]);

  // Row Refs for Quick Fill Scrolling

  // Close the portion dropdown on any outside click (its own controls stopPropagation).
  useEffect(() => {
      if (!portionMenuId) return;
      const close = () => setPortionMenuId(null);
      document.addEventListener('click', close);
      return () => document.removeEventListener('click', close);
  }, [portionMenuId]);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
        if (studentDropdownRef.current && !studentDropdownRef.current.contains(event.target as Node)) {
            setIsStudentDropdownOpen(false);
        }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
        document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);
  
  // Onboarding / Edit State
  const [studentFirstName, setStudentFirstName] = useState('');
  const [studentLastName, setStudentLastName] = useState('');
  
  // School Selection State
  const [schoolCode, setSchoolCode] = useState(''); 
  const [availableSchools, setAvailableSchools] = useState<{id: string, name: string, code: string}[]>([]);
  const [matchedSchool, setMatchedSchool] = useState<{id: string, name: string, code: string} | null>(null);
  const [confirmedSchool, setConfirmedSchool] = useState<{id: string, name: string, code: string} | null>(null);

  const [newStudentGrade, setNewStudentGrade] = useState('');
  const [newStudentBirthday, setNewStudentBirthday] = useState('');
  const [newStudentPortion, setNewStudentPortion] = useState<PortionSize>('Regular');
  const [newStudentPalette, setNewStudentPalette] = useState<'adventurous' | 'likes' | 'picky' | undefined>(undefined);
  const [newStudentAllergies, setNewStudentAllergies] = useState<string[]>([]);
  // Strict mode: block (vs warn) meals that contain one of this child's allergens.
  const [newStudentStrict, setNewStudentStrict] = useState(false);
  // Upgrade options this child always wants when offered (slugified ids, e.g. 'halal').
  const [newStudentOptions, setNewStudentOptions] = useState<string[]>([]);
  // Weekdays (1=Mon … 5=Fri) this child gets school lunch — drives the order reminders.
  const [newStudentLunchDays, setNewStudentLunchDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [onboardingError, setOnboardingError] = useState('');
  const [validatingCode, setValidatingCode] = useState(false);

  // Planner State
  const [currentMonth, setCurrentMonth] = useState(new Date()); // Acts as "Focused Date"
  const [calendarView, setCalendarView] = useState<'month' | 'week' | 'list'>('week');
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [studentPickerOpen, setStudentPickerOpen] = useState(false); // v3 header student dropdown
  // The planner is the (former v3) layout for everyone: full-width hero header +
  // calendar board on top, builder grid + per-day Order Summary below. The classic
  // (v1) and v2 layouts were retired.

  // Opening a day's build-a-lunch should start at the top of the page (not wherever
  // the calendar was scrolled). Same when switching major views.
  useEffect(() => { if (selectedDay) window.scrollTo({ top: 0, behavior: 'auto' }); }, [selectedDay]);
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'auto' }); }, [viewMode]);

  // A bell notification ("Prepared for … · date") deep-links here: open that student's
  // day so the build-a-lunch (restricted to the curated options) shows.
  useEffect(() => {
    const handler = (e: Event) => {
      const d = (e as CustomEvent)?.detail || {};
      if (d.studentId) setSelectedStudentId(d.studentId);
      if (d.date) { setViewMode('planner'); setTimeout(() => setSelectedDay(new Date(d.date + 'T00:00:00')), 0); }
    };
    window.addEventListener('catertots:open-prepared-day', handler);
    return () => window.removeEventListener('catertots:open-prepared-day', handler);
  }, [setViewMode]);
  // Tapping the logo / Order Menu (homeSignal bump) returns to the calendar home, closing
  // any open day — even when already on the planner view.
  useEffect(() => { setSelectedDay(null); }, [homeSignal]);
  // Leaving the planner for another view (checkout/history/menu) also closes the open day.
  useEffect(() => { if (viewMode !== 'planner') setSelectedDay(null); }, [viewMode]);
  // Mark the Help Center as visited so the "Learn the basics" checklist step ticks off.
  useEffect(() => {
      if (viewMode === 'help' && user?.id) { try { localStorage.setItem(`ct_help_seen_${user.id}`, '1'); } catch { /* ignore */ } }
  }, [viewMode, user?.id]);
  // First-run checklist "Start ordering": jump to the next weekday's Build-a-Lunch.
  const startFirstOrder = () => {
      if (!selectedStudentId && students[0]) setSelectedStudentId(students[0].id);
      const d = new Date(); d.setHours(0, 0, 0, 0);
      do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6);
      setSelectedDay(d);
  };
  const [mobileFocusedDay, setMobileFocusedDay] = useState<Date | null>(null);
  // On mobile, focusing a day scrolls its detail panel into view right under the calendar.
  const mobileDetailRef = useRef<HTMLDivElement>(null);
  const handleMobileDayTap = (day: Date) => {
      setMobileFocusedDay(day);
      setTimeout(() => {
          if (typeof window !== 'undefined' && window.innerWidth < 640) {
              mobileDetailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
      }, 60);
  };
  
  // School Resolution State
  const [activeSchoolName, setActiveSchoolName] = useState('');
  const [activeSchoolBreak, setActiveSchoolBreak] = useState(false);
  const [activeSchoolDiet, setActiveSchoolDiet] = useState<string[]>([]);

  // School-wide meal standards were retired — dietary preferences are per-item paid
  // upgrades now, so parents always see the menu as-is.
  const menuItems = rawMenuItems;

  // Customizer: dietary filter chips + which same-school siblings to also order for.
  const [dietaryFilter, setDietaryFilter] = useState<string[]>([]);
  // Acknowledgment that a parent has seen an allergen warning (non-strict children).
  const [allergyAck, setAllergyAck] = useState(false);
  const [coOrderIds, setCoOrderIds] = useState<string[]>([]);
  const [coDropdownOpen, setCoDropdownOpen] = useState(false);
  const [mealSelection, setMealSelection] = useState<{
      entreeId: string | null;
      sideIds: string[];
      drinkId: string | null;
      familyTrayId: string | null;
      birthdayTreatId: string | null;
      notes: string;
      portionSize: PortionSize;
      selectedOptions: Record<string, string[]>; // itemId -> chosen upgrade option ids
  }>({ entreeId: null, sideIds: [], drinkId: null, familyTrayId: null, birthdayTreatId: null, notes: '', portionSize: 'Regular', selectedOptions: {} });

  // NEW: Quick Fill Grid State
  const [quickFillCart, setQuickFillCart] = useState<Record<string, QuickFillItem>>({});
  const [qfStep, setQfStep] = useState<1 | 2 | 3>(1);  // Easy Fill wizard step
  const [qfExpandedDay, setQfExpandedDay] = useState<string | null>(null);  // which day's sides are open

  // Global defaults for the "Apply to All" feature
  const [globalSide1, setGlobalSide1] = useState('');
  const [globalSide2, setGlobalSide2] = useState('');
  const [globalDrink, setGlobalDrink] = useState('');

  // Fetch all schools silently to validate codes instantly
  useEffect(() => {
      const loadSchools = async () => {
          const loaded: {id: string, name: string, code: string}[] = [...SCHOOLS]; // Start with hardcoded
          // Read the public school directory (not the full SCHOOL_ADMIN user docs).
          const dir = await listSchoolDirectory();
          dir.forEach(s => { if (s.name && s.code) loaded.push({ id: s.id, name: s.name, code: s.code }); });
          const unique = loaded.filter((v, i, a) => a.findIndex(t => t.code === v.code) === i);
          setAvailableSchools(unique);
      };
      loadSchools();
  }, []);

  useEffect(() => {
      if (!schoolCode) {
          setMatchedSchool(null);
          return;
      }
      if (confirmedSchool) return;

      const match = availableSchools.find(s => s.code.toUpperCase() === schoolCode.toUpperCase().trim());
      setMatchedSchool(match || null);
  }, [schoolCode, availableSchools, confirmedSchool]);

  // During onboarding, auto-confirm the parent's signup school once the school list
  // loads — so they don't have to re-enter or re-confirm the code they just verified.
  useEffect(() => {
      if (viewMode !== 'onboarding' || confirmedSchool) return;
      const code = (user?.schoolCode || '').toUpperCase().trim();
      if (!code) return;
      const match = availableSchools.find(s => s.code.toUpperCase().trim() === code);
      if (match) { setConfirmedSchool(match); setSchoolCode(match.code); setMatchedSchool(null); }
  }, [viewMode, availableSchools, user, confirmedSchool]);

  useEffect(() => {
      if (students.length > 0 && !students.find(s => s.id === selectedStudentId)) {
          setSelectedStudentId(students[0].id);
      } else if (students.length > 0 && !selectedStudentId) {
          setSelectedStudentId(students[0].id);
      }
  }, [students, selectedStudentId]);

  // First-run onboarding: a parent with no child yet should land straight on the
  // "add your child" form — nothing else in the portal makes sense without a student.
  useEffect(() => {
      if (students.length === 0 && viewMode !== 'onboarding') {
          setViewMode('onboarding');
      }
  }, [students.length, viewMode, setViewMode]);

  // Membership reconciliation: a pending, non-emergency meal for a now-active member
  // becomes covered ($0). Handles a gift/membership granted AFTER the meal was added,
  // so the bag and checkout reflect coverage without the parent re-adding the meal.
  useEffect(() => {
      orders.forEach(o => {
          if (o.status !== 'pending' || o.subscription) return;
          const stu = students.find(s => s.id === o.studentId);
          if (stu?.subscription?.status !== 'active') return;
          if (menuItems.find(i => i.id === o.entreeId)?.isEmergency) return; // emergency meals aren't covered
          // Membership covers the meal but not the family tray — the tray stays billable.
          const trayPrice = o.familyTrayId ? (menuItems.find(i => i.id === o.familyTrayId)?.price || 0) : 0;
          onAddOrder({ ...o, totalPrice: trayPrice, subscription: true });
      });
  }, [orders, students, menuItems, onAddOrder]);

  const activeStudent = students.find(s => s.id === selectedStudentId) || students[0];

  // A service day is "open" only when a menu has actually been scheduled for it.
  // No scheduled menu => it's a day off (closed), regardless of the weekday or time.
  // A day explicitly marked off (holiday/day off) by the kitchen — closed for everyone.
  const isHoliday = (dateStr: string): boolean => !!holidays[dateStr];
  const hasMenuScheduled = (dateStr: string): boolean => {
      if (!activeStudent) return false;
      if (isHoliday(dateStr)) return false; // a day off is never orderable
      const schoolKey = `${dateStr}::${activeStudent.schoolId}`;
      return (menuSchedule[schoolKey]?.length || 0) > 0 || (menuSchedule[dateStr]?.length || 0) > 0;
  };

  // --- BIRTHDAY TREATS ---
  const birthdayTreatItems = useMemo(() => menuItems.filter(i => i.isBirthdayTreat), [menuItems]);
  // For each child: the nearest scheduled, non-past ordering day to this year's birthday
  // (the "celebration day"). Drives the planner prompt + the treat section in build-a-lunch.
  const birthdayCelebrations = useMemo(() => {
      const out: { studentId: string; studentName: string; date: string }[] = [];
      if (birthdayTreatItems.length === 0) return out;
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const scheduledFor = (ds: string, schoolId: string) =>
          (menuSchedule[`${ds}::${schoolId}`]?.length || 0) > 0 || (menuSchedule[ds]?.length || 0) > 0;
      students.forEach(s => {
          const bday = birthdayThisYear(s.birthday);
          if (!bday) return;
          let best: { date: string; dist: number } | null = null;
          for (let off = -BIRTHDAY_TREAT_WINDOW_DAYS; off <= BIRTHDAY_TREAT_WINDOW_DAYS; off++) {
              const d = new Date(bday); d.setDate(d.getDate() + off);
              if (d < today) continue;
              const ds = formatDateKey(d);
              if (!scheduledFor(ds, s.schoolId)) continue;
              const dist = Math.abs(off);
              if (!best || dist < best.dist) best = { date: ds, dist };
          }
          if (best) out.push({ studentId: s.id, studentName: s.name, date: best.date });
      });
      return out;
  }, [students, birthdayTreatItems, menuSchedule]);
  const celebrationFor = (studentId?: string, dateStr?: string) =>
      birthdayCelebrations.find(c => c.studentId === studentId && c.date === dateStr);

  // Mascot "reward moment": the active child's current lunch streak — consecutive ordered
  // service days, bridging weekends (a gap of up to 3 calendar days still counts as "in a
  // row"). Drives Too's celebratory banner in the planner.
  const activeStreak = useMemo(() => {
      if (!activeStudent) return 0;
      const dates = Array.from(new Set(orders
          .filter(o => o.studentId === activeStudent.id && (o.status === 'confirmed' || o.status === 'delivered'))
          .map(o => o.date))).sort();
      let streak = 0;
      for (let i = dates.length - 1; i >= 0; i--) {
          if (i === dates.length - 1) { streak = 1; continue; }
          const gap = Math.round((new Date(dates[i + 1] + 'T00:00:00').getTime() - new Date(dates[i] + 'T00:00:00').getTime()) / 86400000);
          if (gap >= 1 && gap <= 3) streak++; else break;
      }
      return streak;
  }, [orders, activeStudent]);

  // Effective ordering window: a day with no scheduled menu is always closed (day off);
  // otherwise fall back to the time-based window (normal / emergency / closed).
  const getDayWindow = (dateStr: string) => hasMenuScheduled(dateStr) ? getOrderWindow(dateStr) : 'closed';

  // Does the calendar month containing `date` have ANY scheduled lunch (global or this
  // student's school)? Lets us tell "menu not published yet" apart from a one-off empty day.
  const monthHasAnyMenu = (date: Date): boolean => {
      if (!activeStudent) return false;
      const prefix = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      return Object.keys(menuSchedule).some(key => {
          if (!((menuSchedule[key]?.length || 0) > 0) || !key.startsWith(prefix)) return false;
          const sep = key.indexOf('::');
          if (sep === -1) return true;                       // global menu day
          return key.slice(sep + 2) === activeStudent.schoolId; // this school (ignores FAMILY_TRAY)
      });
  };

  // Wording for a day that has no menu: an unpublished month reads "Menu Coming Soon",
  // an isolated empty day inside a scheduled month reads "No Lunch".
  const emptyDayLabel = (date: Date): string => holidays[formatDateKey(date)] || (monthHasAnyMenu(date) ? 'No Lunch' : 'Menu Coming Soon');
  const emptyDaySubtext = (date: Date): string => monthHasAnyMenu(date)
      ? 'No lunch is scheduled for this day.'
      : "This month's menu hasn't been published yet — check back soon!";

  // Ordering window for the currently-open day (drives emergency-lunch mode).
  const selectedDayWindow = selectedDay ? getDayWindow(formatDateKey(selectedDay)) : 'normal';
  const emergencyEntrees = menuItems.filter(i => i.isEmergency && i.category === 'entree');

  // A served meal can be rated once its service day is over (after 3pm).
  const isMealOver = (dateStr: string): boolean => {
      const [y, m, d] = dateStr.split('-').map(Number);
      if (!y) return false;
      return new Date() > new Date(y, m - 1, d, 15, 0, 0, 0); // 3:00 PM on the service day
  };

  // Save a thumbs rating against the meal's entrée (so the admin "most liked food"
  // report aggregates by dish).
  const rateMeal = (order: OrderDetail, rating: MealRating) => {
      if (!order.entreeId) return;
      const next = { ...(order.itemRatings || {}) };
      // Tapping the current rating again clears it.
      const cleared = next[order.entreeId] === rating;
      if (cleared) delete next[order.entreeId];
      else next[order.entreeId] = rating;
      onRateOrder(order.id, next);
      // Fire-and-forget the review.submitted webhook (only when a rating was set).
      if (!cleared) {
          (async () => {
              try {
                  const t = await auth.currentUser?.getIdToken();
                  void fetch('/api/reviews/new', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ orderId: order.id, rating }) });
              } catch { /* non-blocking */ }
          })();
      }
  };

  const RATING_OPTIONS: { v: MealRating; emoji: string; label: string }[] = [
      { v: 'liked', emoji: '😋', label: 'Loved it' },
      { v: 'neutral', emoji: '😐', label: 'It was okay' },
      { v: 'disliked', emoji: '🤢', label: 'Not a fan' },
  ];

  // "Thanks!" state for the label-QR feedback modal (?f=<orderId>).
  const [fbThanks, setFbThanks] = useState(false);
  // Same meal page, opened from Order History (tap "Meal & nutrition").
  const [previewOrderId, setPreviewOrderId] = useState<string | null>(null);

  // Nutrition for a meal: prefer the snapshot frozen at confirm; else sum the
  // entrée + sides + drink from the current menu items.
  const mealNutrition = (order: OrderDetail) => {
      const n = (v: any) => (typeof v === 'number' ? v : 0);
      const s = order.nutritionSnapshot;
      if (s && (s.calories || s.proteinG || s.carbsG || s.fatG)) {
          return { calories: n(s.calories), proteinG: n(s.proteinG), carbsG: n(s.carbsG), fatG: n(s.fatG), fiberG: n(s.fiberG), sugarG: n(s.sugarG), sodiumMg: n(s.sodiumMg) };
      }
      const tot = { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, sugarG: 0, sodiumMg: 0 };
      [order.entreeId, ...(order.sideIds || []), order.drinkId].filter(Boolean).forEach(id => {
          const nut: any = menuItems.find(i => i.id === id)?.nutrition;
          if (!nut) return;
          tot.calories += n(nut.calories); tot.proteinG += n(nut.proteinG); tot.carbsG += n(nut.carbsG);
          tot.fatG += n(nut.fatG); tot.fiberG += n(nut.fiberG); tot.sugarG += n(nut.sugarG); tot.sodiumMg += n(nut.sodiumMg);
      });
      return tot;
  };

  // Compact "How was it?" control shown on served meals (in the list view & history).
  const renderMealRating = (order: OrderDetail, compact = false) => {
      const current = order.entreeId ? order.itemRatings?.[order.entreeId] : undefined;
      return (
          <div className={compact ? 'flex flex-col items-center gap-1' : 'flex items-center gap-1.5'} onClick={(e) => e.stopPropagation()}>
              <span className={`text-[9px] font-black uppercase tracking-wider text-stone-400 ${compact ? '' : 'mr-0.5'}`}>How was it?</span>
              <div className="flex items-center gap-1.5">
                  {RATING_OPTIONS.map(o => (
                      <button
                          key={o.v}
                          onClick={() => rateMeal(order, o.v)}
                          title={o.label}
                          className={`w-7 h-7 rounded-full flex items-center justify-center text-sm transition-all ${current === o.v ? 'bg-orange-100 ring-2 ring-orange-300 scale-110' : 'bg-stone-100 hover:bg-stone-200 grayscale opacity-60 hover:opacity-100 hover:grayscale-0'}`}
                      >
                          {o.emoji}
                      </button>
                  ))}
              </div>
          </div>
      );
  };

  // The meal page (photo · what's inside · nutrition · rate) — opened by a label QR
  // (?f=<orderId>) OR by tapping "Meal & nutrition" in Order History. Rendered in
  // every view so it works wherever it's triggered. Resolves only on this family's orders.
  const renderMealPage = () => {
      const fid = feedbackOrderId || previewOrderId;
      if (!fid) return null;
      const o = orders.find(x => x.id === fid);
      const close = () => { setFbThanks(false); setPreviewOrderId(null); onFeedbackHandled && onFeedbackHandled(); };
      const entree = o ? menuItems.find(i => i.id === o.entreeId) : undefined;
      const meal = o ? (o.entreeName || entree?.name || 'your meal') : '';
      const childName = o ? (students.find(s => s.id === o.studentId)?.name || '') : '';
      const inside = o ? [
          { name: o.entreeName || entree?.name, kind: 'entree' as const },
          ...(o.sideIds || []).map(id => ({ name: menuItems.find(i => i.id === id)?.name, kind: 'side' as const })),
          ...(o.familyTrayId ? [{ name: menuItems.find(i => i.id === o.familyTrayId)?.name, kind: 'tray' as const }] : []),
          { name: menuItems.find(i => i.id === o.drinkId)?.name, kind: 'drink' as const },
      ].filter(x => x.name) : [];
      // Same category palette as the meal-selection rows: entrée green, sides lime,
      // drinks blue, family tray red.
      const insideChip: Record<string, string> = {
          entree: 'bg-orange-50 border-orange-100 text-orange-700',
          side:   'bg-lime-50 border-lime-100 text-lime-700',
          drink:  'bg-sky-50 border-sky-100 text-sky-700',
          tray:   'bg-rose-50 border-rose-100 text-rose-700',
      };
      const nut = o ? mealNutrition(o) : null;
      const current = o?.entreeId ? o.itemRatings?.[o.entreeId] : undefined;
      const macro = (label: string, val: number, unit: string, accent = false) => (
          <div className={`p-3 rounded-2xl border flex flex-col items-center ${accent ? 'bg-rose-50 border-rose-100' : 'bg-emerald-50 border-emerald-100'}`}>
              <span className={`text-xl font-black ${accent ? 'text-brand-red' : 'text-emerald-700'}`}>{val || 0}<span className="text-xs font-bold opacity-60">{unit}</span></span>
              <span className={`text-[9px] font-black uppercase tracking-wide ${accent ? 'text-rose-400' : 'text-emerald-600'}`}>{label}</span>
          </div>
      );
      return (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-sm animate-in fade-in" onClick={close}>
              <div className="relative bg-white rounded-[2rem] shadow-2xl border border-stone-100 w-full max-w-md max-h-[90vh] overflow-y-auto custom-scrollbar animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
                  <button onClick={close} className="absolute top-4 right-4 z-10 w-9 h-9 rounded-full bg-white/90 hover:bg-white text-stone-500 shadow flex items-center justify-center">✕</button>
                  {!o ? (
                      <div className="p-8 text-center">
                          <p className="text-4xl mb-3">🤔</p>
                          <h3 className="font-black text-stone-800 text-lg font-display">{orders.length === 0 ? 'Loading…' : 'Meal not found'}</h3>
                          <p className="text-sm text-stone-500 mt-1">{orders.length === 0 ? 'One moment…' : "We couldn't find that meal on your account. Make sure you're signed in to the right family."}</p>
                          <button onClick={close} className="mt-5 px-5 py-2.5 bg-stone-900 text-white rounded-xl font-black uppercase text-xs tracking-widest">Close</button>
                      </div>
                  ) : (
                      <>
                          {entree?.image ? (
                              <div className="h-40 w-full overflow-hidden rounded-t-[2rem] bg-stone-100"><img src={entree.image} alt={meal} className="w-full h-full object-cover" /></div>
                          ) : (
                              <div className="h-32 w-full rounded-t-[2rem] bg-gradient-to-br from-brand-greenDark to-brand-green flex items-center justify-center text-6xl">🍎</div>
                          )}
                          <div className="p-6">
                              <p className="text-[10px] font-black uppercase tracking-widest text-brand-green">{new Date(o.date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}{childName ? ` · ${childName}` : ''}</p>
                              <h3 className="font-black text-stone-800 text-2xl font-display leading-tight mt-1">{meal}</h3>
                              {inside.length > 0 && (
                                  <div className="mt-4">
                                      <h4 className="text-[10px] font-black uppercase tracking-widest text-brand-green mb-2">What's inside</h4>
                                      <div className="flex flex-wrap gap-1.5">
                                          {inside.map((item, i) => (
                                              <span key={i} className={`px-2.5 py-1 rounded-full border text-xs font-bold ${insideChip[item.kind]}`}>{item.name}</span>
                                          ))}
                                      </div>
                                  </div>
                              )}
                              {nut && (
                                  <div className="mt-5">
                                      <h4 className="text-[10px] font-black uppercase tracking-widest text-brand-green mb-2">Nutrition facts</h4>
                                      <div className="grid grid-cols-4 gap-2">
                                          {macro('Cal', nut.calories, '', true)}
                                          {macro('Protein', nut.proteinG, 'g')}
                                          {macro('Carbs', nut.carbsG, 'g')}
                                          {macro('Fat', nut.fatG, 'g')}
                                          {macro('Fiber', nut.fiberG, 'g')}
                                          {macro('Sugar', nut.sugarG, 'g')}
                                          {macro('Sodium', nut.sodiumMg, 'mg')}
                                      </div>
                                  </div>
                              )}
                              <div className="mt-6 pt-5 border-t border-stone-100 text-center">
                                  {fbThanks ? (
                                      <>
                                          <Mascot pose="cheer" size={96} className="mx-auto mb-1" alt="" />
                                          <h4 className="font-black text-stone-800 font-display">Thanks for the feedback!</h4>
                                          <p className="text-sm text-stone-500 mt-0.5">It helps us plan tastier menus.</p>
                                          <button onClick={close} className="mt-4 px-5 py-2.5 bg-brand-green text-white rounded-xl font-black uppercase text-xs tracking-widest">Done</button>
                                      </>
                                  ) : (
                                      <>
                                          <Mascot pose="eating" size={96} className="mx-auto mb-1" alt="" />
                                          <h4 className="font-black text-stone-800 text-lg font-display">How was lunch?</h4>
                                          <div className="flex justify-center gap-4 mt-3">
                                              {RATING_OPTIONS.map(opt => (
                                                  <button key={opt.v} onClick={() => { rateMeal(o, opt.v); setFbThanks(true); }} className="flex flex-col items-center gap-2 group">
                                                      <span className={`w-16 h-16 rounded-2xl flex items-center justify-center text-3xl transition-all ${current === opt.v ? 'bg-emerald-100 ring-2 ring-brand-green' : 'bg-stone-50 group-hover:bg-emerald-50 group-hover:ring-2 group-hover:ring-brand-green'}`}>{opt.emoji}</span>
                                                      <span className="text-[10px] font-black uppercase tracking-wide text-stone-400">{opt.label}</span>
                                                  </button>
                                              ))}
                                          </div>
                                      </>
                                  )}
                              </div>
                          </div>
                      </>
                  )}
              </div>
          </div>
      );
  };

  // Confirmation copy for cancelling/removing a meal, reflecting the credit policy.
  const cancelConfirmMessage = (order: OrderDetail): string => {
      if (order.status !== 'confirmed') return 'Remove this lunch from your bag?';
      const rate = getRefundRate(order.date);
      if (rate <= 0) return 'Cancel this order? No credit is issued for same-day cancellations.';
      return `Cancel this order? You'll receive a ${Math.round(rate * 100)}% credit ($${(order.totalPrice * rate).toFixed(2)}) to your wallet.`;
  };

  // A circular "certification stamp" shown beside the school name when the whole school is
  // certified to a meal standard (e.g. Halal) — replaces the old full-width banner.
  const renderStandardStamp = (std: string) => {
      // USDA Organic uses the official seal image.
      if (std === 'Organic') {
          return (
              <img
                  key={std}
                  src={usdaOrganicSeal}
                  alt="USDA Certified Organic"
                  title={`Every meal at ${activeSchoolName || 'this school'} is USDA Certified Organic`}
                  className="shrink-0 w-8 h-8 rounded-full object-contain shadow-sm dark:bg-white dark:p-0.5 dark:ring-1 dark:ring-white"
              />
          );
      }
      return (
          <div
              key={std}
              title={`Every meal at ${activeSchoolName || 'this school'} is Certified ${std}`}
              className="shrink-0 w-8 h-8 rounded-full border-2 border-emerald-500 text-emerald-600 bg-white flex flex-col items-center justify-center -rotate-12 shadow-sm"
              style={{ boxShadow: 'inset 0 0 0 2px rgba(16,185,129,0.2)' }}
          >
              <span className="text-[5px] font-black tracking-tighter leading-none">100%</span>
              <span className="text-[8px] font-black uppercase leading-none mt-px">{std}</span>
              <span className="text-[3.5px] font-bold uppercase tracking-[0.15em] leading-none mt-px">Certified</span>
          </div>
      );
  };

  // Colour-coded chips (small thumbnail + name) for an order's sides / drink / family
  // tray — drinks blue, sides lime, tray red. Shared by the bag, the week cards and the
  // mobile day detail. `center` centers them (week cards); `compact` shrinks the thumb.
  const renderSelectedChips = (order: OrderDetail, opts: { center?: boolean; imagesOnly?: boolean; big?: boolean; textOnly?: boolean } = {}) => {
      const chips: { item: MenuItem; kind: 'side' | 'drink' | 'tray'; label: string }[] = [];
      // Chip labels carry the item's chosen paid upgrades (e.g. "Chocolate Milk · Organic").
      const chipLabel = (it: MenuItem) => { const u = itemOptionLabels(it, (order.selectedOptions?.[it.id]) || []); return u.length ? `${it.name} · ${u.join(', ')}` : it.name; };
      (order.sideIds || []).forEach(id => { const it = menuItems.find(i => i.id === id); if (it) chips.push({ item: it, kind: 'side', label: chipLabel(it) }); });
      if (order.drinkId) { const it = menuItems.find(i => i.id === order.drinkId); if (it) chips.push({ item: it, kind: 'drink', label: chipLabel(it) }); }
      if (order.familyTrayId) { const it = menuItems.find(i => i.id === order.familyTrayId); if (it) chips.push({ item: it, kind: 'tray', label: chipLabel(it) }); }
      if (chips.length === 0) return null;
      // Per-category fallback emoji so an item with no photo (e.g. drinks) still reads.
      const fallback: Record<string, string> = { side: '🥗', drink: '🥤', tray: '🍱' };
      const color: Record<string, string> = {
          side: 'bg-lime-50 border-lime-100 text-lime-700',
          drink: 'bg-sky-50 border-sky-100 text-sky-700',
          tray: 'bg-rose-50 border-rose-100 text-rose-700',
      };
      // Tight, label-only colored tags (no photos) — used in the Order Summary.
      if (opts.textOnly) {
          return (
              <div className={`flex flex-wrap gap-1.5 ${opts.center ? 'justify-center' : ''}`}>
                  {chips.map((c, i) => (
                      <span key={i} className={`border rounded-lg px-2 py-0.5 text-[11px] font-bold ${color[c.kind]}`}>{c.label}</span>
                  ))}
              </div>
          );
      }
      // Compact, label-free variant for tight spaces (week cards): just thumbnails with a
      // category-colored ring, so the card isn't cluttered with text tags.
      if (opts.imagesOnly) {
          const ring: Record<string, string> = { side: 'ring-lime-300', drink: 'ring-sky-300', tray: 'ring-rose-300' };
          return (
              <div className={`flex flex-wrap gap-1.5 ${opts.center ? 'justify-center' : ''}`}>
                  {chips.map((c, i) => (
                      c.item.image
                        ? <img key={i} src={c.item.image} alt={c.label} title={c.label} className={`w-7 h-7 rounded-full object-cover ring-2 bg-white shrink-0 ${ring[c.kind]}`} />
                        : <span key={i} title={c.label} className={`w-7 h-7 rounded-full ring-2 bg-white shrink-0 flex items-center justify-center text-sm ${ring[c.kind]}`}>{fallback[c.kind]}</span>
                  ))}
              </div>
          );
      }
      const imgSize = opts.big ? 'w-9 h-9' : 'w-6 h-6';
      return (
          <div className={`flex flex-wrap gap-1.5 ${opts.center ? 'justify-center' : ''}`}>
              {chips.map((c, i) => (
                  <span key={i} className={`flex items-center gap-2 border rounded-xl pl-1 pr-3 ${opts.big ? 'py-1' : 'py-0.5'} ${color[c.kind]}`}>
                      {c.item.image
                        ? <img src={c.item.image} alt="" className={`${imgSize} rounded-lg object-cover bg-white/60 shrink-0`} />
                        : <span className={`${imgSize} rounded-lg bg-white/70 flex items-center justify-center shrink-0 ${opts.big ? 'text-base' : 'text-sm'}`}>{fallback[c.kind]}</span>}
                      <span className={`${opts.big ? 'text-[12px]' : 'text-[10px]'} font-bold`}>{c.label}</span>
                  </span>
              ))}
          </div>
      );
  };

  // Compact certification badge (USDA seal for Organic, a small certified stamp for
  // others) used inline on the child's "Always prefer" preference chips — the real
  // logo badge in place of the generic 🛡️ emoji.
  const renderPresetBadge = (std: string) => {
      if (std === 'Organic') {
          return <img src={usdaOrganicSeal} alt="USDA Organic" className="shrink-0 w-5 h-5 rounded-full object-contain dark:bg-white dark:p-px" />;
      }
      return (
          <span
              className="shrink-0 w-5 h-5 rounded-full border border-emerald-500 text-emerald-600 bg-white flex items-center justify-center -rotate-12"
              style={{ boxShadow: 'inset 0 0 0 1.5px rgba(16,185,129,0.2)' }}
          >
              <span className="text-[6px] font-black uppercase leading-none">{std}</span>
          </span>
      );
  };

  // Month / Week / List view switcher + Quick Fill. Rendered in the header on desktop and
  // below the calendar on tablet/mobile (see wrapperClass to toggle visibility per breakpoint).
  const renderViewSwitcher = (wrapperClass: string) => (
      <div className={`p-1 bg-stone-100 rounded-xl items-center gap-1 ${wrapperClass}`}>
          {[
              { id: 'month', label: 'Month', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="16" rx="2" /><path strokeLinecap="round" d="M3 10h18M8 3v4M16 3v4" /></svg> },
              { id: 'week', label: 'Week', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="16" rx="2" /><path strokeLinecap="round" d="M9 5v16M15 5v16" /></svg> },
              { id: 'list', label: 'List', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" /></svg> }
          ].map(item => (
              <button
                  key={item.id}
                  onClick={() => setCalendarView(item.id as any)}
                  className={`p-2 rounded-lg transition-all ${calendarView === item.id ? 'bg-orange-500 text-white shadow-sm' : 'text-stone-400 hover:text-stone-600'}`}
                  title={item.label}
              >
                  {item.icon}
              </button>
          ))}
          <div className="w-[1px] h-6 bg-stone-200 mx-1"></div>
          <button
              onClick={() => { setQfStep(1); setViewMode('quick-fill'); }}
              className="p-2 rounded-lg transition-all text-brand-red hover:bg-rose-50 hover:text-red-600"
              title="Quick Fill"
          >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
          </button>
      </div>
  );

  // --- SUBSCRIPTION (manual) ---
  // Autopilot was removed: a Club membership still COVERS every lunch, but the
  // parent now picks each meal themselves — so allergy choices are made fresh at
  // selection time rather than auto-filled from possibly-stale defaults.

  useEffect(() => {
      const fetchSchoolName = async () => {
          if (!activeStudent) {
              setActiveSchoolName('');
              return;
          }
          if (activeStudent.schoolName) {
              setActiveSchoolName(activeStudent.schoolName);
              return;
          }
          const staticSchool = SCHOOLS.find(s => s.id === activeStudent.schoolId);
          if (staticSchool) {
              setActiveSchoolName(staticSchool.name);
              return;
          }
          if (activeStudent.schoolId) {
              try {
                  const entry = await getSchoolDirectoryEntry(activeStudent.schoolId);
                  setActiveSchoolName(entry?.name || activeStudent.schoolCode || 'Unknown School');
              } catch (e) {
                  console.error("Error fetching school name", e);
                  setActiveSchoolName(activeStudent.schoolCode || 'Unknown School');
              }
          }
      };
      fetchSchoolName();
  }, [activeStudent]);

  // Load the active student's school doc once: drives the on-break state AND the
  // school-wide meal-standard (Halal/Kosher) trust badge.
  useEffect(() => {
      let cancelled = false;
      const loadSchool = async () => {
          if (!activeStudent?.schoolId) { setActiveSchoolBreak(false); setActiveSchoolDiet([]); return; }
          try {
              const s = await getSchoolDirectoryEntry(activeStudent.schoolId);
              if (cancelled) return;
              setActiveSchoolBreak(s ? isSchoolOnBreak(s.schoolYearStart, s.schoolYearEnd) : false);
              setActiveSchoolDiet(s?.dietaryCertifications || []);
          } catch {
              if (!cancelled) { setActiveSchoolBreak(false); setActiveSchoolDiet([]); }
          }
      };
      loadSchool();
      return () => { cancelled = true; };
  }, [activeStudent?.schoolId]);


  useEffect(() => {
    if (selectedDay && activeStudent) {
        const dateStr = formatDateKey(selectedDay);
        // Only load if NOT cancelled
        const existingOrder = orders.find(o => o.studentId === activeStudent.id && o.date === dateStr && o.status !== 'cancelled');
        if (existingOrder) {
            setMealSelection({
                entreeId: existingOrder.entreeId || null,
                sideIds: existingOrder.sideIds || [],
                drinkId: existingOrder.drinkId || null,
                familyTrayId: existingOrder.familyTrayId || null,
                birthdayTreatId: existingOrder.birthdayTreatId || null,
                notes: existingOrder.notes || '',
                portionSize: existingOrder.portionSize || activeStudent.portionSize,
                selectedOptions: existingOrder.selectedOptions || {}
            });
        } else {
            setMealSelection({ entreeId: null, sideIds: [], drinkId: null, familyTrayId: null, birthdayTreatId: null, notes: '', portionSize: activeStudent.portionSize, selectedOptions: {} });
        }
        setDietaryFilter([]);
        setCoOrderIds([]);
        setCoDropdownOpen(false);
        setAllergyAck(false);
    }
  }, [selectedDay, activeStudent, orders]);

  // Auto-apply the child's saved upgrade preferences (e.g. Halal) to any selected item
  // that offers them. Runs when the meal's item set changes — a parent can still uncheck.
  useEffect(() => {
      if (!selectedDay || !activeStudent) return;
      const defaults = activeStudent.defaultOptions || [];
      if (defaults.length === 0) return;
      const ids = [mealSelection.entreeId, ...mealSelection.sideIds, mealSelection.drinkId, mealSelection.familyTrayId].filter(Boolean) as string[];
      setMealSelection(prev => {
          const next = { ...(prev.selectedOptions || {}) };
          let changed = false;
          ids.forEach(id => {
              const item = menuItems.find(i => i.id === id);
              // Only auto-apply upgrades that are actually offered at this school.
              const matching = availableItemOptions(item, activeSchoolDiet).filter(o => defaults.includes(o.id)).map(o => o.id);
              if (matching.length) {
                  // Add-ons are single-select — only apply a default when nothing is chosen yet.
                  const cur = next[id] || [];
                  if (cur.length === 0) { next[id] = [matching[0]]; changed = true; }
              }
          });
          return changed ? { ...prev, selectedOptions: next } : prev;
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDay, activeStudent, mealSelection.entreeId, mealSelection.sideIds, mealSelection.drinkId, mealSelection.familyTrayId, menuItems, activeSchoolDiet]);

  useEffect(() => {
      if (viewMode === 'edit-student' && selectedStudentId) {
          const s = students.find(st => st.id === selectedStudentId);
          if (s) {
              const nameParts = (s.name || '').split(' ');
              setStudentFirstName(nameParts[0] || '');
              setStudentLastName(nameParts.slice(1).join(' ') || '');
              setSchoolCode(s.schoolCode || '');
              
              if (s.schoolCode && s.schoolId) {
                  setConfirmedSchool({
                      id: s.schoolId,
                      name: s.schoolName || 'Unknown School',
                      code: s.schoolCode
                  });
              }
              
              setNewStudentGrade(s.grade);
              setNewStudentBirthday(s.birthday || '');
              setNewStudentPortion(s.portionSize);
              setNewStudentPalette(s.palette);
              setNewStudentAllergies(s.allergies);
              setNewStudentStrict(!!s.strictMode);
              setNewStudentOptions(s.defaultOptions || []);
              setNewStudentLunchDays(Array.isArray(s.lunchDays) ? s.lunchDays : [1, 2, 3, 4, 5]);
              setAcceptedTerms(true);
          }
      } else if (viewMode === 'onboarding') {
          setStudentFirstName(''); setStudentLastName('');
          // Pre-fill the school from the parent's signup code — kids are usually at the
          // same school, and they verified it at signup, so confirm it automatically when
          // we can match the code (the async effect below handles late-loading schools).
          // They can still change it per child.
          {
            const code = (user.schoolCode || '').toUpperCase().trim();
            setSchoolCode(code);
            const match = code ? availableSchools.find(s => s.code.toUpperCase().trim() === code) : undefined;
            setConfirmedSchool(match || null);
            setMatchedSchool(null);
          }
          setNewStudentGrade(''); setNewStudentBirthday('');
          setNewStudentPortion('Regular'); setNewStudentPalette(undefined); setNewStudentAllergies([]); setNewStudentStrict(false); setNewStudentOptions([]); setNewStudentLunchDays([1, 2, 3, 4, 5]);
          setAcceptedTerms(false);
          setOnboardingError('');
      }
  }, [viewMode, selectedStudentId, students]);

  useEffect(() => {
      if (viewMode === 'quick-fill') {
          setQuickFillCart({});
          setGlobalSide1('');
          setGlobalSide2('');
          setGlobalDrink('');
      }
  }, [viewMode]);

  useEffect(() => {
      // Reset donation when entering checkout
      if (viewMode === 'checkout') {
          setDonationAmount(0);
          setCustomDonation('');
      }
  }, [viewMode]);

  // Expand most recent month in history by default
  useEffect(() => {
      if (viewMode === 'history' && orders.length > 0) {
          const pastOrders = orders
            .filter(o => o.status !== 'pending' && students.some(s => s.id === o.studentId))
            .sort((a,b) => b.date.localeCompare(a.date));
          
          if (pastOrders.length > 0) {
              const mostRecentDate = new Date(pastOrders[0].date);
              const key = `${mostRecentDate.getFullYear()}-${String(mostRecentDate.getMonth() + 1).padStart(2, '0')}`;
              setExpandedMonths(new Set([key]));
          }
      }
  }, [viewMode, orders, students]);

  // Compute the live coupon discount against a given subtotal (re-evaluated so a
  // code becomes invalid if the cart drops below its minimum, etc.).
  const couponDiscountFor = (subtotal: number): number => {
      if (!appliedCoupon) return 0;
      const res = evaluateCoupon(appliedCoupon, { subtotal, audience: 'parent' });
      return res.ok ? res.discount : 0;
  };

  const handleApplyCoupon = async (subtotal: number) => {
      setCouponError('');
      const code = couponInput.trim();
      if (!code) return;
      setCouponChecking(true);
      try {
          const res = await marketingService.validateCoupon(code, { subtotal, audience: 'parent' });
          if (res.ok && res.coupon) {
              setAppliedCoupon(res.coupon);
              setCouponError('');
          } else {
              setAppliedCoupon(null);
              setCouponError(res.reason || "That code isn't valid.");
          }
      } catch (e) {
          setAppliedCoupon(null);
          setCouponError('Could not check that code. Please try again.');
      } finally {
          setCouponChecking(false);
      }
  };

  const handleRemoveCoupon = () => {
      setAppliedCoupon(null);
      setCouponInput('');
      setCouponError('');
  };

  const handlePaymentProcessing = async () => {
    setPaymentError('');

    const pendingOrders = orders.filter(o => o.status === 'pending');
    const ordersTotal = pendingOrders.reduce((a, b) => a + b.totalPrice, 0);
    const couponDiscount = couponDiscountFor(ordersTotal);
    const totalAmount = Math.max(0, ordersTotal - couponDiscount) + donationAmount;
    
    const userCredit = user.creditBalance || 0;
    const effectiveCredit = useCredits ? userCredit : 0;
    const creditToUse = Math.min(totalAmount, effectiveCredit);
    const amountToCharge = Math.max(0, totalAmount - creditToUse);

    {
        // EVERY checkout goes through Stripe's hosted page — including ones fully
        // covered by wallet credit, which complete as a $0 "no-cost order". This gives
        // every order a Stripe record + receipt and fires the same checkout.session.completed
        // event your Zapier automation listens to. Each order becomes its own line item so
        // the student/school/date/meal show on the pay page, receipt, and metadata.
        setIsProcessingPayment(true);
        const pendingIds = pendingOrders.map(o => o.id);
        // session_id lets the server verify the payment and confirm the orders authoritatively.
        const successUrl = `${window.location.origin}/?redirect_status=succeeded&session_id={CHECKOUT_SESSION_ID}`;
        const cancelUrl = `${window.location.origin}/?redirect_status=cancelled`;

        const findItem = (id?: string) => id ? menuItems.find(i => i.id === id) : undefined;
        const fmtDate = (d: string) => new Date(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
        const schoolNameFor = (o: OrderDetail) => {
            const stu = students.find(s => s.id === o.studentId);
            return stu?.schoolName || SCHOOLS.find(s => s.id === o.schoolId)?.name || 'School';
        };
        const mealNameFor = (o: OrderDetail) => {
            const entree = findItem(o.entreeId);
            const diet = (entree?.tags || []).find(t => /vegan|vegetarian/i.test(t));
            // Prefer the snapshot so a later menu change can't rewrite what was ordered.
            const name = o.entreeName || entree?.name || 'Meal';
            const ups = itemOptionLabels(entree, (o.selectedOptions?.[o.entreeId]) || []);
            return `${name}${o.portionSize !== 'Regular' ? ` (${portionShort(o.portionSize)})` : ''}${ups.length ? ` (${ups.join(', ')})` : ''}${diet ? ` [${diet}]` : ''}`;
        };

        // Send each component as its own line item (entrée + sides + drink + tray).
        // Stripe shows a single line item's image as a big hero, but renders MULTIPLE
        // line items as a compact small-thumbnail list — which is the look we want.
        const lineItems: { name: string; description: string; amount: number; image?: string }[] = [];
        pendingOrders.forEach(o => {
            const stu = students.find(s => s.id === o.studentId);
            const info = `${stu?.name || 'Student'} · ${schoolNameFor(o)} · ${fmtDate(o.date)}`;
            // A membership-covered meal is itemised exactly like a paid one — each
            // component as its own line item — but every price is $0. This keeps Stripe's
            // compact small-thumbnail list (multiple line items) instead of one big hero.
            const covered = !!o.subscription;
            const portionTag = o.portionSize !== 'Regular' ? ` (${portionShort(o.portionSize)})` : '';
            const priceOf = (it: MenuItem) => covered ? 0 : portionPrice(it, o.portionSize);
            // `flat` items are the family tray — an add-on membership never covers, so it's
            // always charged at full price even for members.
            const add = (it?: MenuItem, flat = false) => {
                if (!it) return;
                lineItems.push({
                    name: `${it.name}${!flat ? portionTag : ''}`,
                    description: info,
                    amount: flat ? it.price : (covered ? 0 : priceOf(it)),
                    image: it.image,
                });
            };
            const before = lineItems.length;
            add(findItem(o.entreeId));
            (o.sideIds || []).forEach(id => add(findItem(id)));
            if (o.drinkId) add(findItem(o.drinkId));
            if (o.familyTrayId) add(findItem(o.familyTrayId), true);
            // Fallback if the order somehow has no resolvable items.
            if (lineItems.length === before) {
                lineItems.push({ name: mealNameFor(o), description: info, amount: covered ? 0 : o.totalPrice, image: findItem(o.entreeId)?.image });
            }
        });

        const metadata: Record<string, string> = {
            order_count: String(pendingOrders.length),
            uid: user.id,                       // who is paying (server confirms against this)
            creditUsed: String(creditToUse),    // wallet credit applied (server deducts this)
            donation: String(donationAmount),
        };
        if (appliedCoupon && couponDiscount > 0) {
            metadata.couponCode = appliedCoupon.code;
            metadata.couponDiscount = String(couponDiscount);
        }
        pendingOrders.forEach((o, idx) => {
            const stu = students.find(s => s.id === o.studentId);
            metadata[`order_${idx + 1}`] = `${stu?.name || 'Student'} | ${schoolNameFor(o)} | ${o.date} | ${mealNameFor(o)} | ${stu?.allergies?.length ? 'Allergies: ' + stu.allergies.join('/') : 'No allergies'}`;
        });

        const res = await stripeService.createCheckoutSession({
            lineItems,
            donationAmount,
            creditAmount: creditToUse,
            discountAmount: couponDiscount,
            couponCode: appliedCoupon?.code,
            orderIds: pendingIds,
            successUrl,
            cancelUrl,
            metadata,
        });

        if (res.url) {
            window.location.href = res.url;
        } else {
            // Surface the real reason instead of silently using credits — every order is
            // meant to go through Stripe (so it gets a record + receipt + Zapier).
            console.error('Checkout session error:', res.error);
            setPaymentError(res.error || 'Could not start the Stripe checkout. Please try again.');
            setIsProcessingPayment(false);
        }
    }
  };

  const toggleAllergy = (allergen: string) => {
      setNewStudentAllergies(prev => 
          prev.includes(allergen) ? prev.filter(a => a !== allergen) : [...prev, allergen]
      );
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
      e.preventDefault();
      setOnboardingError('');
      setValidatingCode(true);

      try {
          if (!confirmedSchool) {
              setValidatingCode(false);
              setOnboardingError("Please select a school to proceed.");
              return;
          }

          if (!acceptedTerms) { 
              setValidatingCode(false);
              setOnboardingError("You must accept terms."); 
              return; 
          }

          const studentData: Student = {
              id: viewMode === 'edit-student' ? selectedStudentId : Math.random().toString(36).substr(2, 9),
              name: `${studentFirstName} ${studentLastName}`.trim(),
              schoolId: confirmedSchool.id,
              schoolName: confirmedSchool.name, 
              schoolCode: confirmedSchool.code,
              grade: newStudentGrade,
              allergies: newStudentAllergies,
              strictMode: newStudentStrict,
              defaultOptions: newStudentOptions,
              lunchDays: newStudentLunchDays,
              portionSize: newStudentPortion,
              palette: newStudentPalette,
              birthday: newStudentBirthday
          };

          let updatedStudents = [...students];
          if (viewMode === 'edit-student') {
              // Merge so fields managed outside this form (subscription, favorite/hidden
              // entrées) survive an edit — the form only owns the fields it renders.
              updatedStudents = updatedStudents.map(s => s.id === studentData.id ? { ...s, ...studentData } : s);
          } else {
              updatedStudents.push(studentData);
          }

          onUpdateUser({ students: updatedStudents });
          // New child → fire-and-forget the student.created webhook (skip on edits).
          if (viewMode !== 'edit-student') {
              try {
                  const t = await auth.currentUser?.getIdToken();
                  void fetch('/api/students/new', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ student: studentData }) });
              } catch { /* non-blocking */ }
          }
          setActiveSchoolName(confirmedSchool.name);
          setViewMode('planner');
          setSelectedStudentId(studentData.id);
      } catch (err) {
          console.error(err);
          setOnboardingError("Error saving student. Please try again.");
      } finally {
          setValidatingCode(false);
      }
  };

  const handleSelectEntree = (id: string) => {
      setMealSelection(prev => ({ ...prev, entreeId: id === prev.entreeId ? null : id }));
  };

  // Per-child favorite/hidden entrées — float favorites to the top, drop hidden.
  const updateActiveStudent = (patch: (s: Student) => Student) => {
      if (!activeStudent) return;
      onUpdateUser({ students: students.map(s => s.id === activeStudent.id ? patch(s) : s) });
  };
  const toggleFavoriteEntree = (id: string) => updateActiveStudent(s => {
      const set = new Set(s.favoriteEntrees || []);
      set.has(id) ? set.delete(id) : set.add(id);
      return { ...s, favoriteEntrees: Array.from(set) };
  });
  const toggleHiddenEntree = (id: string) => updateActiveStudent(s => {
      const set = new Set(s.hiddenEntrees || []);
      set.has(id) ? set.delete(id) : set.add(id);
      return { ...s, hiddenEntrees: Array.from(set) };
  });
  const isFav = (id: string) => (activeStudent?.favoriteEntrees || []).includes(id);
  const isHidden = (id: string) => (activeStudent?.hiddenEntrees || []).includes(id);

  // Pick a paid add-on for an item. SINGLE-select: the add-ons are versions of the
  // item (organic milk vs soy milk), so choosing one replaces any other; tapping the
  // selected one clears it.
  const toggleMealOption = (itemId: string, optionId: string) => {
      setMealSelection(prev => {
          const cur = prev.selectedOptions[itemId] || [];
          const next = cur.includes(optionId) ? [] : [optionId];
          return { ...prev, selectedOptions: { ...prev.selectedOptions, [itemId]: next } };
      });
  };
  // Add-on toggle chips for a picked item (e.g. Organic +$0.78 on the milk) — rendered
  // right under each builder section so upgrades are chosen where the item was picked.
  const upgradeChipsFor = (it?: MenuItem | null) => {
      if (!it) return null;
      const opts = availableItemOptions(it, activeSchoolDiet);
      if (!opts.length) return null;
      const chosen = mealSelection.selectedOptions[it.id] || [];
      return (
          <div key={`ups_${it.id}`} className="flex flex-wrap items-center gap-2 -mt-3 mb-6 pl-1">
              <span className="text-[10px] font-black text-amber-500 uppercase tracking-widest">✨ Addons:</span>
              {opts.map(o => {
                  const on = chosen.includes(o.id);
                  return (
                      <button key={o.id} type="button" onClick={() => toggleMealOption(it.id, o.id)}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border-2 text-[12px] font-bold transition-all ${on ? 'border-amber-400 bg-amber-50 text-amber-700' : 'border-stone-100 bg-white text-stone-500 hover:border-stone-200'}`}>
                          {o.image && <img src={o.image} alt="" className="w-5 h-5 rounded object-cover shrink-0" />}
                          {o.label}
                          <span className={`text-[10px] font-black ${on ? 'text-amber-600' : 'text-stone-400'}`}>{(Number(o.priceDelta) || 0) > 0 ? `+$${Number(o.priceDelta).toFixed(2)}` : 'Free'}</span>
                          {on && <span className="w-4 h-4 rounded-full bg-amber-400 text-white text-[9px] flex items-center justify-center shrink-0">✓</span>}
                      </button>
                  );
              })}
          </div>
      );
  };

  const handleUpdateSideQuantity = (id: string, change: number) => {
      setMealSelection(prev => {
          if (change > 0) {
              if (prev.sideIds.length >= 2) return prev; 
              return { ...prev, sideIds: [...prev.sideIds, id as string] };
          } else {
              const index = prev.sideIds.indexOf(id as string);
              if (index === -1) return prev; 
              const newSides = [...prev.sideIds];
              newSides.splice(index, 1);
              return { ...prev, sideIds: newSides };
          }
      });
  };

  const handleSelectDrink = (id: string) => {
      setMealSelection(prev => ({ ...prev, drinkId: id === prev.drinkId ? null : id }));
  };

  const handleSelectFamilyTray = (id: string) => {
      setMealSelection(prev => ({ ...prev, familyTrayId: id === prev.familyTrayId ? null : id }));
  };

  const handleQuickFillChange = (dateStr: string, field: 'entreeId'|'side1Id'|'side2Id'|'drinkId', value: string) => {
      setQuickFillCart(prev => {
          const current = prev[dateStr] || { entreeId: '', side1Id: '', side2Id: '', drinkId: '' };
          return {
              ...prev,
              [dateStr]: {
                  ...current,
                  [field]: value
              }
          };
      });
  };

  const getDailyMenu = (date: Date) => {
      if (!activeStudent) return [];
      const dateStr = formatDateKey(date);
      const globalKey = dateStr;
      const schoolKey = `${dateStr}::${activeStudent.schoolId}`;
      const itemIds = menuSchedule[schoolKey] || menuSchedule[globalKey] || [];
      return itemIds.map(id => menuItems.find(i => i.id === id)).filter(Boolean) as MenuItem[];
  };

  // Scheduled ENTRÉE ids for a specific order's date + school (school-specific menu
  // overrides the global one, matching getDailyMenu).
  const scheduledEntreeIdsForOrder = (o: OrderDetail): string[] => {
      const ids = menuSchedule[`${o.date}::${o.schoolId}`] || menuSchedule[o.date] || [];
      return ids.filter(id => menuItems.find(i => i.id === id)?.category === 'entree');
  };

  // MENU-CHANGE ALERTS: upcoming PAID meals whose entrée we've since swapped off the
  // day's menu (e.g. cheeseburger → pizza). The parent can accept the new dish or
  // cancel for a full credit. Past (already-served) meals are left alone.
  const todayKey = formatDateKey(new Date());
  const menuChangedOrders = useMemo(() => {
      return orders.filter(o => {
          if (o.status !== 'confirmed' || !o.entreeId) return false;
          if (o.date < todayKey) return false; // already served
          const entree = menuItems.find(i => i.id === o.entreeId);
          if (entree?.isEmergency) return false; // emergency bundles aren't day-menu items
          const scheduled = scheduledEntreeIdsForOrder(o);
          if (scheduled.length === 0) return false; // no menu published/loaded — don't false-alarm
          return !scheduled.includes(o.entreeId);
      });
  }, [orders, menuSchedule, menuItems, todayKey]);

  // Accept the day's new entrée for a menu-changed order. Applied SERVER-side
  // (api/orders/edit with menuChange), which verifies the swap is a genuine
  // menu-change replacement and never charges more than was already paid.
  const acceptMenuChange = async (o: OrderDetail) => {
      const scheduled = scheduledEntreeIdsForOrder(o);
      const newEntree = scheduled.length > 0 ? menuItems.find(i => i.id === scheduled[0]) : undefined;
      if (!newEntree) { setSelectedDay(new Date(o.date + 'T00:00:00')); return; }
      if (scheduled.length > 1) { setSelectedDay(new Date(o.date + 'T00:00:00')); return; } // let them pick
      if (!onEditPaidOrder) { setSelectedDay(new Date(o.date + 'T00:00:00')); return; }
      const res = await onEditPaidOrder({ ...o, entreeId: newEntree.id, entreeName: newEntree.name }, { menuChange: true });
      if (res?.configured === false) { setSelectedDay(new Date(o.date + 'T00:00:00')); return; }
      if (res?.error) alert(res.error);
      else if (res?.refund && res.refund > 0) alert(`Meal updated to ${newEntree.name}! $${res.refund.toFixed(2)} was credited to your wallet.`);
  };

  // Open the day's detail for a menu-changed order so the parent can see every
  // option (some days have two or three entrées) before keeping or cancelling.
  const viewMenuChangeDay = (o: OrderDetail) => {
      setSelectedStudentId(o.studentId);
      setSelectedDay(new Date(o.date + 'T00:00:00'));
  };

  const getFamilyTraysForDay = (date: Date | null) => {
      if (!date) return [];
      const dateStr = formatDateKey(date);
      const ftKey = `${dateStr}::FAMILY_TRAY`;
      const itemIds = menuSchedule[ftKey] || [];
      if (itemIds.length > 0) {
          return itemIds.map(id => menuItems.find(i => i.id === id)).filter(Boolean) as MenuItem[];
      }
      return menuItems.filter(i => i.category === 'family_tray');
  };

  const applyGlobalDefaults = (availableDays: string[]) => {
      setQuickFillCart((prev: Record<string, QuickFillItem>) => {
          const next = { ...prev };
          availableDays.forEach(dateStr => {
              const current: QuickFillItem = next[dateStr] || { entreeId: '', side1Id: '', side2Id: '', drinkId: '' };
              next[dateStr] = {
                  ...current,
                  side1Id: globalSide1,
                  side2Id: globalSide2,
                  drinkId: globalDrink
              };
          });
          return next;
      });
  };

  const submitQuickFill = async () => {
      if (!activeStudent) return;
      
      const ordersToSubmit: OrderDetail[] = [];

      for (const [dateStr, selections] of Object.entries(quickFillCart)) {
          const sel = selections as QuickFillItem;
          if (!sel.entreeId) continue;

          // Skip only fully-closed days; emergency-window days are still orderable
          // (as the fixed emergency bundle).
          const dayWindow = getDayWindow(dateStr);
          if (dayWindow === 'closed') {
              console.warn(`Order for ${dateStr} skipped — ordering window closed.`);
              continue;
          }
          const isEmergency = dayWindow === 'emergency';

          // Check if there's an active order (ignore cancelled)
          const existing = orders.find(o => o.studentId === activeStudent.id && o.date === dateStr && o.status !== 'cancelled');

          // Emergency lunches are a fixed bundle (apples, carrots & water); regular days
          // use the parent's chosen sides/drink.
          const sideIds = isEmergency ? [...EMERGENCY_SIDE_IDS] : [sel.side1Id, sel.side2Id].filter(Boolean);
          const drinkId = isEmergency ? EMERGENCY_DRINK_ID : (sel.drinkId || undefined);

          let total = 0;
          const findItem = (id: string) => menuItems.find(i => i.id === id);
          const getPrice = (item: MenuItem) => portionPrice(item, activeStudent.portionSize);
          
          const entreeItem = findItem(sel.entreeId);
          if (entreeItem) total += getPrice(entreeItem);
          sideIds.forEach(id => { const i = findItem(id); if(i) total += getPrice(i); });
          if (drinkId) { const i = findItem(drinkId); if(i) total += getPrice(i); }

          ordersToSubmit.push({
              id: existing ? existing.id : Math.random().toString(36).substr(2, 9),
              studentId: activeStudent.id,
              schoolId: activeStudent.schoolId,
              date: dateStr,
              createdAt: existing ? existing.createdAt : new Date().toISOString(),
              entreeId: sel.entreeId,
              sideIds: sideIds,
              drinkId: drinkId,
              status: 'pending',
              totalPrice: total,
              portionSize: activeStudent.portionSize,
              userId: user.id
          });
      }

      if (ordersToSubmit.length > 0) {
          if (onAddMultipleOrders) {
              await onAddMultipleOrders(ordersToSubmit);
          } else {
              await Promise.all(ordersToSubmit.map(onAddOrder));
          }
      }
      setViewMode('checkout');
  };

  const handleSaveOrder = () => {
      if (!activeStudent || !selectedDay) return;
      
      const dateStr = formatDateKey(selectedDay);
      const orderWindow = getDayWindow(dateStr);

      if (orderWindow === 'closed') {
          alert("Sorry, ordering for this date is closed.");
          return;
      }

      const isEmergency = orderWindow === 'emergency';
      const { entreeId, sideIds, drinkId, familyTrayId, birthdayTreatId, notes } = mealSelection;

      // Allergen guard (defense-in-depth): a strict-allergy child can never have a
      // conflicting meal saved, even if the UI is bypassed.
      if (activeStudent.strictMode && (activeStudent.allergies || []).length > 0) {
          const ids = [entreeId, ...(isEmergency ? EMERGENCY_SIDE_IDS : sideIds), isEmergency ? EMERGENCY_DRINK_ID : drinkId, isEmergency ? null : familyTrayId].filter(Boolean) as string[];
          const conflicts = mealAllergenConflicts(activeStudent.allergies, ids.map(id => menuItems.find(i => i.id === id)));
          if (conflicts.length > 0) {
              alert(`This meal contains ${conflicts.join(', ')}, which ${activeStudent.name?.split(' ')[0] || 'your child'} is allergic to. Strict allergy mode blocks it — please choose a safe option.`);
              return;
          }
      }

      if (isEmergency) {
          if (!entreeId) { alert("Please choose an emergency entrée."); return; }
      } else if (!entreeId && sideIds.length === 0 && !drinkId && !familyTrayId) {
          const existing = orders.find(o => o.studentId === activeStudent.id && o.date === dateStr && o.status !== 'cancelled');
          if (existing) onCancelOrder(existing.id);
          setSelectedDay(null);
          return;
      }

      const findItem = (id: string) => menuItems.find(i => i.id === id);

      // Emergency lunch is a fixed bundle: chosen entree + apples + carrots + water,
      // but priced normally (sum of the actual item prices) — not a flat rate.
      const finalSideIds = isEmergency ? [...EMERGENCY_SIDE_IDS] : sideIds;
      const finalDrinkId = isEmergency ? EMERGENCY_DRINK_ID : (drinkId || undefined);
      const finalFamilyTrayId = isEmergency ? undefined : (familyTrayId || undefined);
      // Birthday treat: only on a non-emergency order, and only for the birthday child
      // (attached to the active student, like the family tray).
      const finalBirthdayTreatId = isEmergency ? undefined : (birthdayTreatId || undefined);

      // Build the identical meal for one student (used for the active kid, and — when
      // "order the same for all my kids" is on — every other eligible student too).
      const buildOrderFor = (student: Student) => {
          // The active student uses the portion toggle; siblings use their own default.
          const portion: PortionSize = student.id === activeStudent.id
              ? (mealSelection.portionSize || student.portionSize)
              : student.portionSize;
          const getPrice = (item: MenuItem) => portionPrice(item, portion);
          // The family tray is ONE per family — only attach it to the active kid's order.
          const trayId = student.id === activeStudent.id ? finalFamilyTrayId : undefined;

          let total = 0;
          let trayPrice = 0; // family tray is an add-on membership never covers
          let optionsTotal = 0; // paid upgrades (Halal/Organic) — always billed, even for members
          const selOpts = mealSelection.selectedOptions || {};
          // Only ever price/persist upgrades that are actually offered at this school.
          const availIds = (id: string) => availableItemOptions(findItem(id), activeSchoolDiet).map(o => o.id);
          const selFor = (id: string) => (selOpts[id] || []).filter(x => availIds(id).includes(x));
          const optDelta = (id?: string) => id ? itemOptionsDelta(findItem(id), selFor(id)) : 0;
          if (entreeId) { const i = findItem(entreeId); if(i) { total += getPrice(i); optionsTotal += optDelta(entreeId); } }
          finalSideIds.forEach(id => { const i = findItem(id); if(i) { total += getPrice(i); optionsTotal += optDelta(id); } });
          if (finalDrinkId) { const i = findItem(finalDrinkId); if(i) { total += getPrice(i); optionsTotal += optDelta(finalDrinkId); } }
          if (trayId) { const i = findItem(trayId); if(i) { trayPrice = i.price; total += i.price; optionsTotal += optDelta(trayId); } }
          // Birthday treat (active/birthday child only). Free for members in their birthday
          // window; billed otherwise. The SERVER re-decides the comp authoritatively.
          const treatId = student.id === activeStudent.id ? finalBirthdayTreatId : undefined;
          let treatPrice = 0;
          if (treatId) {
              const t = findItem(treatId);
              if (t) {
                  const treatComped = (student.subscription?.status === 'active' && !isEmergency) && isWithinBirthdayWindow(student.birthday, dateStr);
                  treatPrice = treatComped ? 0 : getPrice(t);
                  total += treatPrice;
              }
          }
          total += optionsTotal;

          // Persist only the options for items actually in this order.
          const orderItemIds = [entreeId, ...finalSideIds, finalDrinkId, trayId].filter(Boolean) as string[];
          const orderSelectedOptions: Record<string, string[]> = {};
          orderItemIds.forEach(id => { const s = selFor(id); if (s.length) orderSelectedOptions[id] = s; });

          const existing = orders.find(o => o.studentId === student.id && o.date === dateStr && o.status !== 'cancelled');
          const subscribed = student.subscription?.status === 'active' && !isEmergency;
          // Any FINALIZED order (confirmed, delivered, …) must be edited through the
          // server, which reprices and writes with admin rights. A direct client write
          // would be rejected by Firestore rules — owners may only edit a *pending* order
          // (or revert a covered $0 confirmed meal back to pending to add a billable tray).
          // This matters most for same-day EMERGENCY orders, where the student often
          // already has a finalized meal for today and the per-day order id would collide.
          const isCoveredRevert = !!existing && existing.status === 'confirmed' && (existing.totalPrice || 0) === 0;
          const isPaidEdit = !!existing
              && existing.status !== 'pending'
              && existing.status !== 'cancelled'
              && !subscribed
              && !isCoveredRevert;
          const oldTotal = existing?.totalPrice || 0;
          const delta = total - oldTotal; // >0 costs more, <0 cheaper, 0 like-for-like

          const order: OrderDetail = {
              // Deterministic id per student+date so re-saving overwrites instead of duplicating.
              id: existing ? existing.id : (subscribed ? `sub_${student.id}_${dateStr}` : `ord_${student.id}_${dateStr}`),
              studentId: student.id,
              schoolId: student.schoolId,
              date: dateStr,
              createdAt: existing ? existing.createdAt : new Date().toISOString(),
              entreeId: entreeId || '',
              // Snapshot the entrée name now so the order reads correctly later even if
              // the menu item is edited/removed (e.g. cheeseburger → pizza swap).
              entreeName: entreeId ? (findItem(entreeId)?.name || undefined) : undefined,
              sideIds: finalSideIds,
              drinkId: finalDrinkId,
              familyTrayId: trayId,
              birthdayTreatId: treatId,
              selectedOptions: Object.keys(orderSelectedOptions).length ? orderSelectedOptions : undefined,
              // Covered meals are now PENDING too — they go to the bag and confirm via the
              // same $0 no-cost Stripe checkout (so they get a record + receipt + Zapier).
              status: isPaidEdit ? 'confirmed' : 'pending',
              // Like-for-like keeps the paid price; a real edit carries the new total
              // (applied server-side via the secure edit/pay flow).
              // Members pay the (uncovered) family tray + any paid upgrades; others pay full.
              totalPrice: subscribed ? (trayPrice + optionsTotal + treatPrice) : (isPaidEdit && Math.abs(delta) <= 0.005 ? oldTotal : total),
              portionSize: portion,
              notes,
              rating: existing ? existing.rating : undefined,
              itemRatings: existing ? existing.itemRatings : undefined,
              userId: user.id,
              subscription: subscribed || undefined,
              // Preserve "prepared for you" provenance + lock when the parent finalizes
              // a staff-built day — the entrée is now chosen, but it stays traceable.
              staffBuilt: existing?.staffBuilt || undefined,
              locked: existing?.locked || undefined,
              offerEntreeIds: existing?.offerEntreeIds || undefined,
              preparedBy: existing?.preparedBy || undefined,
              preparedByName: existing?.preparedByName || undefined,
              preparedAt: existing?.preparedAt || undefined,
          };
          return { order, student, subscribed, isPaidEdit, oldTotal, newTotal: total, delta };
      };

      // A sibling at a different school can only get this meal if their school's menu
      // actually offers the chosen entrée that day (emergency entrees are global).
      const entreeAvailableForSchool = (schoolId: string): boolean => {
          if (isEmergency || !entreeId) return true;
          const specific = menuSchedule[`${dateStr}::${schoolId}`];
          const ids = (specific && specific.length > 0) ? specific : (menuSchedule[dateStr] || []);
          return ids.includes(entreeId);
      };

      const allTargets = [activeStudent, ...students.filter(s => coOrderIds.includes(s.id))];
      const targets = allTargets.filter(s => s.id === activeStudent.id || entreeAvailableForSchool(s.schoolId));
      const skipped = allTargets.filter(s => s.id !== activeStudent.id && !entreeAvailableForSchool(s.schoolId));

      const infos = targets.map(buildOrderFor);
      const active = infos.find(i => i.student.id === activeStudent.id);

      // Editing an ALREADY-PAID meal goes through the SERVER (it reprices from the
      // live menu): a same-price/cheaper swap is applied (+refund), a pricier one
      // sends the parent to Stripe for the difference. The browser never rewrites a
      // paid order directly. We support this for the active student's order; for
      // siblings, co-ordering is for creating identical NEW meals.
      if (active && active.isPaidEdit) {
          runPaidEditDelta(active.order, active.oldTotal, active.newTotal);
          return;
      }

      // A sibling that already has a paid meal that day is edited from their own day —
      // not changed inline here (avoids surprise charges/refunds on the active flow).
      const siblingPaidEdits = infos.filter(i => i.isPaidEdit);
      // Covered (subscription) meals are now pending too — they join the bag like any
      // other new order and confirm through the $0 no-cost checkout.
      const newOrders = infos.filter(i => !i.isPaidEdit).map(i => i.order);

      if (newOrders.length > 0) {
          if (newOrders.length > 1 && onAddMultipleOrders) onAddMultipleOrders(newOrders);
          else newOrders.forEach(onAddOrder);
      }

      if (skipped.length > 0) {
          const names = skipped.map(s => s.name?.split(' ')[0]).join(', ');
          alert(`${names} ${skipped.length === 1 ? "isn't" : "aren't"} offered "${findItem(entreeId)?.name || 'this meal'}" at their school that day, so they were skipped — order for them from their own menu.`);
      }
      if (siblingPaidEdits.length > 0) {
          const names = siblingPaidEdits.map(i => i.student.name?.split(' ')[0]).join(', ');
          alert(`${names} already ${siblingPaidEdits.length === 1 ? 'has a paid meal' : 'have paid meals'} that day — edit ${siblingPaidEdits.length === 1 ? 'that meal' : 'those meals'} from their own day to change it.`);
      }

      setCoOrderIds([]);
      setCoDropdownOpen(false);
      setSelectedDay(null);
  };

  // Apply a price-changing edit to an already-paid meal. Cheaper/equal is applied
  // server-side (with any savings refunded to the wallet); a pricier swap sends the
  // parent to Stripe to pay just the difference, after which the server applies it.
  const runPaidEditDelta = async (order: OrderDetail, oldTotal: number, newTotal: number) => {
      const delta = Math.round((newTotal - oldTotal) * 100) / 100;

      if (delta <= 0) {
          if (!onEditPaidOrder) { alert("Editing paid meals isn't available right now."); return; }
          const res = await onEditPaidOrder(order);
          if (res?.configured === false) {
              alert("Changing a paid meal needs the server to be set up. Please try again shortly.");
              return;
          }
          if (res?.requiresPayment && res.delta) { await startUpgradePayment(order, res.delta); return; }
          if (res?.error) { alert(res.error); return; }
          if (res?.ok) {
              setCoOrderIds([]); setCoDropdownOpen(false); setSelectedDay(null);
              if (res.refund && res.refund > 0) alert(`Meal updated! $${res.refund.toFixed(2)} was credited to your wallet.`);
          }
          return;
      }

      // Costs more → pay the difference.
      await startUpgradePayment(order, delta);
  };

  // Start a Stripe Checkout for just the upgrade difference on a paid meal.
  const startUpgradePayment = async (order: OrderDetail, delta: number) => {
      const entree = menuItems.find(i => i.id === order.entreeId);
      const stu = students.find(s => s.id === order.studentId);
      const when = new Date(order.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      setIsProcessingPayment(true);
      const successUrl = `${window.location.origin}/?redirect_status=succeeded&session_id={CHECKOUT_SESSION_ID}`;
      const cancelUrl = `${window.location.origin}/?redirect_status=cancelled`;
      const res = await stripeService.createCheckoutSession({
          lineItems: [{
              name: `Meal change — ${entree?.name || 'Lunch'}`,
              description: `${stu?.name || 'Student'} · ${when} · balance for your updated meal`,
              amount: delta,
              image: entree?.image,
          }],
          orderIds: [],
          successUrl,
          cancelUrl,
          metadata: {
              uid: user.id,
              editOrderId: order.id,
              edit_entreeId: order.entreeId || '',
              edit_sideIds: (order.sideIds || []).join(','),
              edit_drinkId: order.drinkId || '',
              edit_trayId: order.familyTrayId || '',
              edit_portion: order.portionSize,
          },
      });
      if (res.url) {
          window.location.href = res.url;
      } else {
          setIsProcessingPayment(false);
          alert(res.error || 'Could not start checkout for the difference. Please try again.');
      }
  };

  // Change a cart line's portion (Jr/Reg) and re-price it. The deterministic id means
  // onAddOrder overwrites the same document; submitOrder re-computes the stored price.
  const handleChangeOrderPortion = (order: OrderDetail, newPortion: PortionSize) => {
      if (order.portionSize === newPortion) return;
      const priceOf = (id?: string, flatTray = false) => {
          if (!id) return 0;
          const item = menuItems.find(i => i.id === id);
          if (!item) return 0;
          if (flatTray) return item.price;
          return portionPrice(item, newPortion);
      };
      let total = priceOf(order.entreeId);
      (order.sideIds || []).forEach(id => { total += priceOf(id); });
      total += priceOf(order.drinkId);
      total += priceOf(order.familyTrayId, true);
      onAddOrder({ ...order, portionSize: newPortion, totalPrice: total });
  };

  // Remove just the family tray from an order (keeps the kid's meal), re-pricing it.
  const handleRemoveTray = (order: OrderDetail) => {
      const tray = menuItems.find(i => i.id === order.familyTrayId);
      const newTotal = Math.max(0, order.totalPrice - (tray?.price || 0));
      onAddOrder({ ...order, familyTrayId: undefined, totalPrice: newTotal });
  };

  const isPrevDisabled = useMemo(() => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      // Parents can look back up to one year.
      const earliestDay = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate());
      const earliestMonth = new Date(today.getFullYear() - 1, today.getMonth(), 1);
      if (calendarView === 'week') {
          const prevWeek = new Date(currentMonth);
          prevWeek.setDate(prevWeek.getDate() - 7);
          prevWeek.setHours(0, 0, 0, 0);
          return prevWeek < earliestDay;
      }
      const prevMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1);
      return prevMonth < earliestMonth;
  }, [calendarView, currentMonth]);

  const handlePrevDate = () => {
      if (isPrevDisabled) return;
      const newDate = new Date(currentMonth);
      if (calendarView === 'week') {
          newDate.setDate(newDate.getDate() - 7);
      } else {
          newDate.setMonth(newDate.getMonth() - 1);
      }
      setCurrentMonth(newDate);
  };

  const handleNextDate = () => {
      const newDate = new Date(currentMonth);
      if (calendarView === 'week') {
          newDate.setDate(newDate.getDate() + 7);
      } else {
          newDate.setMonth(newDate.getMonth() + 1);
      }
      setCurrentMonth(newDate);
  };

  const toggleMonthExpansion = (monthKey: string) => {
      const newSet = new Set(expandedMonths);
      if (newSet.has(monthKey)) {
          newSet.delete(monthKey);
      } else {
          newSet.add(monthKey);
      }
      setExpandedMonths(newSet);
  };

  const daysInMonth = useMemo(() => {
      const days = [];
      const year = currentMonth.getFullYear();
      const month = currentMonth.getMonth();
      const date = new Date(year, month, 1);
      // Show every weekday of the month (past days included, for reviewing/rating).
      while(date.getMonth() === month) {
          if (date.getDay() !== 0 && date.getDay() !== 6) {
              days.push(new Date(date));
          }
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
      const today = new Date();
      today.setHours(0,0,0,0);

      for(let i=0; i<7; i++) {
          const d = new Date(sunday);
          d.setDate(sunday.getDate() + i);
          if (d.getDay() !== 0 && d.getDay() !== 6) {
              if (d >= today) {
                  days.push(d);
              }
          }
      }
      return days;
  }, [currentMonth]);

  // The planner always has a day open (three-pane). Auto-select the first available weekday.
  useEffect(() => {
      if (viewMode === 'planner' && !selectedDay && daysInWeek.length) setSelectedDay(daysInWeek[0]);
  }, [viewMode, selectedDay, daysInWeek]);

  // Synchronize mobileFocusedDay with the first available day in the current week/month
  useEffect(() => {
      const daysSource = calendarView === 'week' ? daysInWeek : daysInMonth;
      if (daysSource && daysSource.length > 0) {
          const hasSelected = mobileFocusedDay && daysSource.some(d => d.getTime() === mobileFocusedDay.getTime());
          if (!hasSelected) {
              setMobileFocusedDay(daysSource[0]);
          }
      } else {
          setMobileFocusedDay(null);
      }
  }, [calendarView, daysInWeek, daysInMonth, mobileFocusedDay]);

  const viewTitle = useMemo(() => {
      if (calendarView === 'week') {
          // Derive the Mon–Fri range straight from the displayed week so it's always
          // correct — NOT from daysInWeek, which drops past days (a previous week would
          // be empty and wrongly fall back to "Current Week").
          const sunday = new Date(currentMonth);
          sunday.setDate(currentMonth.getDate() - currentMonth.getDay());
          const start = new Date(sunday); start.setDate(sunday.getDate() + 1); // Monday
          const end = new Date(sunday); end.setDate(sunday.getDate() + 5);     // Friday
          const sM = start.toLocaleDateString('en-US', { month: 'short' });
          const eM = end.toLocaleDateString('en-US', { month: 'short' });
          // Same month → "Jun 22-26"; spanning months → "Jun 28 – Jul 2". Compact so
          // the nav arrows don't crowd the title.
          return sM === eM ? `${sM} ${start.getDate()}-${end.getDate()}` : `${sM} ${start.getDate()} – ${eM} ${end.getDate()}`;
      }
      return currentMonth.toLocaleDateString('en-US', { month: 'long' });
  }, [calendarView, currentMonth]);


  // ... rest of the file (membership, onboarding, etc.) ...

  // --- FULL MENU VIEW (the month's menu for the student's school) ---
  if (viewMode === 'menu-view') {
      // Always show the month we're currently in.
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth();
      const days: Date[] = [];
      const d = new Date(year, month, 1);
      while (d.getMonth() === month) {
          if (d.getDay() !== 0 && d.getDay() !== 6) days.push(new Date(d));
          d.setDate(d.getDate() + 1);
      }

      return (
          <div className="max-w-6xl mx-auto animate-in fade-in slide-in-from-bottom-4 pt-4 pb-20">
              {/* Header */}
              <div className="flex items-center gap-3 mb-8">
                  <button onClick={() => setViewMode('planner')} className="w-10 h-10 rounded-full bg-white border border-stone-100 shadow-sm flex items-center justify-center text-stone-500 hover:text-brand-red hover:border-red-100 transition-colors shrink-0" title="Back">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
                  </button>
                  <div>
                      <h2 className="text-2xl sm:text-3xl font-black text-stone-800 uppercase tracking-tighter font-display leading-none">{now.toLocaleDateString('en-US', { month: 'long' })} Menu</h2>
                      <p className="text-[11px] font-bold text-stone-400 uppercase tracking-widest mt-1">{activeSchoolName ? `${activeSchoolName} · ${year}` : year}</p>
                  </div>
              </div>

              {/* Menu grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 items-start">
                  {days.map((day, idx) => {
                      const items = getDailyMenu(day);
                      // Hide what they've hidden, order by taste profile, then float favorites up.
                      const hiddenSet = new Set(activeStudent?.hiddenEntrees || []);
                      const favSet = new Set(activeStudent?.favoriteEntrees || []);
                      const sortedEntrees = sortMenuForPalette(items.filter(i => i.category === 'entree' && !hiddenSet.has(i.id)), activeStudent?.palette);
                      const entrees = [...sortedEntrees.filter(e => favSet.has(e.id)), ...sortedEntrees.filter(e => !favSet.has(e.id))];
                      const extras = items.filter(i => i.category === 'side' || i.category === 'snack' || i.category === 'drink');
                      const isToday = new Date().toISOString().split('T')[0] === formatDateKey(day);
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
                                              <div key={en.id} className="relative group/entree">
                                                  <button
                                                      onClick={() => setViewItemDetails(en)}
                                                      className="w-full flex items-center gap-2.5 text-left rounded-2xl p-1.5 pr-7 hover:bg-orange-50 transition-colors"
                                                  >
                                                      <img src={en.image} className="w-11 h-11 rounded-xl object-cover shadow-sm bg-stone-100 shrink-0" />
                                                      <span className="text-xs font-bold text-stone-800 leading-tight line-clamp-2 group-hover/entree:text-orange-700">{en.name}</span>
                                                  </button>
                                                  {activeStudent && (
                                                      <button
                                                          onClick={(e) => { e.stopPropagation(); toggleFavoriteEntree(en.id); }}
                                                          title={isFav(en.id) ? 'Remove favorite' : 'Mark favorite'}
                                                          className={`absolute top-1 right-1 w-5 h-5 flex items-center justify-center text-sm transition-all ${isFav(en.id) ? 'text-rose-500' : 'text-stone-300 opacity-0 group-hover/entree:opacity-100 hover:text-rose-400'}`}
                                                      >{isFav(en.id) ? '♥' : '♡'}</button>
                                                  )}
                                              </div>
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

              {/* Meal detail modal */}
              {viewItemDetails && (
                  <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-md animate-in fade-in duration-200" onClick={() => setViewItemDetails(null)}>
                      <div onClick={e => e.stopPropagation()} className="bg-white w-full max-w-lg rounded-[2.5rem] shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 relative flex flex-col max-h-[90vh]">
                          <button onClick={() => setViewItemDetails(null)} className="absolute top-4 right-4 z-10 w-10 h-10 rounded-full bg-black/20 hover:bg-black/40 text-white backdrop-blur-sm flex items-center justify-center transition-colors">✕</button>
                          <div className="h-56 w-full relative shrink-0">
                              <img src={viewItemDetails.image} className="w-full h-full object-cover" />
                              <div className="absolute bottom-0 left-0 w-full h-32 bg-gradient-to-t from-black/80 to-transparent"></div>
                              <div className="absolute bottom-6 left-6 right-6 text-white">
                                  <span className="px-2 py-1 bg-white/20 backdrop-blur-md rounded-lg text-[10px] font-black uppercase tracking-widest border border-white/30 mb-2 inline-block">{viewItemDetails.category}</span>
                                  <h2 className="text-3xl font-black font-display leading-none">{viewItemDetails.name}</h2>
                              </div>
                          </div>
                          <div className="p-8 overflow-y-auto custom-scrollbar">
                              {activeStudent && viewItemDetails.category === 'entree' && (
                                  <div className="flex gap-2 mb-6">
                                      <button onClick={() => toggleFavoriteEntree(viewItemDetails.id)} className={`flex-1 py-2.5 rounded-xl text-xs font-black uppercase tracking-wide border transition-colors flex items-center justify-center gap-1.5 ${isFav(viewItemDetails.id) ? 'bg-rose-50 border-rose-200 text-rose-600' : 'bg-white border-stone-200 text-stone-500 hover:border-rose-200 hover:text-rose-500'}`}>
                                          {isFav(viewItemDetails.id) ? '♥ Favorited' : '♡ Favorite'}
                                      </button>
                                      <button onClick={() => { toggleHiddenEntree(viewItemDetails.id); setViewItemDetails(null); }} className="flex-1 py-2.5 rounded-xl text-xs font-black uppercase tracking-wide border bg-white border-stone-200 text-stone-500 hover:border-stone-400 hover:text-stone-700 transition-colors flex items-center justify-center gap-1.5">
                                          🙈 Hide from {activeStudent.name?.split(' ')[0] || 'menu'}
                                      </button>
                                  </div>
                              )}
                              {viewItemDetails.description && <p className="text-stone-600 font-medium mb-8 leading-relaxed">{viewItemDetails.description}</p>}
                              <h4 className="text-xs font-black uppercase tracking-widest text-stone-400 mb-4">Nutrition</h4>
                              <div className="grid grid-cols-2 gap-4 mb-8">
                                  {([['Calories', viewItemDetails.nutrition?.calories], ['Protein', viewItemDetails.nutrition?.protein], ['Carbs', viewItemDetails.nutrition?.carbs], ['Fat', viewItemDetails.nutrition?.fat]] as [string, any][]).map(([label, val]) => (
                                      <div key={label} className="bg-stone-50 p-4 rounded-2xl border border-stone-100 flex flex-col items-center">
                                          <span className="text-2xl font-black text-stone-800">{val ?? '-'}</span>
                                          <span className="text-[10px] font-bold uppercase text-stone-400">{label}</span>
                                      </div>
                                  ))}
                              </div>
                              {viewItemDetails.nutrition?.allergens && viewItemDetails.nutrition.allergens.length > 0 && (
                                  <div className="mb-6">
                                      <h4 className="text-xs font-black uppercase tracking-widest text-stone-400 mb-3">Allergens</h4>
                                      <div className="flex flex-wrap gap-2">
                                          {viewItemDetails.nutrition.allergens.map(a => (
                                              <span key={a} className="px-3 py-1 bg-amber-50 text-amber-700 rounded-lg text-xs font-bold border border-amber-100 uppercase tracking-wide">⚠️ {a}</span>
                                          ))}
                                      </div>
                                  </div>
                              )}
                              {viewItemDetails.tags && viewItemDetails.tags.length > 0 && (
                                  <div>
                                      <h4 className="text-xs font-black uppercase tracking-widest text-stone-400 mb-3">Tags</h4>
                                      <div className="flex flex-wrap gap-2">
                                          {viewItemDetails.tags.map(t => (
                                              <span key={t} className="px-3 py-1 bg-orange-50 text-orange-700 rounded-lg text-xs font-bold border border-orange-100 uppercase tracking-wide">{t}</span>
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

  if (viewMode === 'membership') {
      return (
          <MembershipPage
             activeStudentId={selectedStudentId}
             email={user.email}
             userId={user.id}
             students={students}
             onCancel={() => setViewMode('planner')}
          />
      );
  }

  if (viewMode === 'nutrition') {
      if (!activeStudent) {
          return (
              <div className="max-w-lg mx-auto w-full pt-16 text-center animate-in fade-in">
                  <div className="text-4xl mb-3">🥦</div>
                  <p className="font-black text-stone-500">Add a child to see their nutrition report.</p>
                  <button onClick={() => setViewMode('planner')} className="mt-5 px-5 py-2.5 rounded-xl bg-stone-800 text-white text-xs font-black uppercase tracking-widest hover:bg-stone-900 transition-colors">Back to calendar</button>
              </div>
          );
      }
      return (
          <NutritionReport
              student={activeStudent}
              orders={orders}
              menuItems={menuItems}
              onClose={() => setViewMode('planner')}
          />
      );
  }

  if (viewMode === 'rewards') {
      const refLink = `${window.location.origin}/?ref=${user.id}`;
      return (
          <div className="max-w-2xl mx-auto w-full pt-6 pb-16 px-1 space-y-6 animate-in fade-in slide-in-from-bottom-4">
              <div className="flex items-center gap-3">
                  <button onClick={() => setViewMode('planner')} className="w-10 h-10 rounded-full bg-white dark:bg-stone-850 border border-stone-100 dark:border-stone-800 shadow-sm flex items-center justify-center text-stone-500 hover:text-brand-red hover:border-red-100 transition-colors shrink-0" title="Back">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
                  </button>
                  <h1 className="text-2xl font-black text-stone-800 dark:text-white font-display">Rewards &amp; Wallet</h1>
              </div>

              {/* Loyalty rewards */}
              <RewardsCard points={user.points || 0} streak={user.streakCount || 0} lifetime={user.pointsLifetime || 0} />

              {/* Wallet credit — styled as a dark "credit card" so it reads distinctly from the green Rewards card */}
              <div className="bg-gradient-to-br from-stone-900 via-stone-800 to-stone-900 rounded-[2rem] p-6 shadow-xl shadow-stone-900/30 text-white relative overflow-hidden">
                  <div className="absolute -top-10 -right-10 w-44 h-44 bg-lime-400/10 rounded-full blur-xl"></div>
                  <div className="absolute -bottom-12 -left-8 w-40 h-40 bg-brand-green/15 rounded-full blur-xl"></div>
                  <div className="relative z-10">
                      <div className="flex items-center justify-between">
                          <p className="text-[10px] font-black uppercase tracking-widest text-lime-300/90">💎 Wallet Credit</p>
                          <span className="text-[9px] font-black uppercase tracking-widest text-white/40">CaterTots</span>
                      </div>
                      <p className="text-4xl font-black font-display leading-none mt-1">${(user.creditBalance || 0).toFixed(2)}</p>
                      <p className="text-[11px] font-medium text-white/60 mt-1.5">Applied automatically at checkout</p>
                      <WalletTopUp userId={user.id} />
                      <RedeemGiftCard />
                      <button onClick={() => setViewMode('history')} className="mt-4 text-[11px] font-black uppercase tracking-widest text-white/80 hover:text-white transition-colors">View wallet history →</button>
                  </div>
              </div>

              {/* Affiliate / referral invites */}
              <div className="bg-white dark:bg-stone-850 rounded-[2rem] border border-stone-100 dark:border-stone-800 shadow-sm p-6">
                  <div className="flex items-center gap-2 mb-1">
                      <span className="text-2xl">🤝</span>
                      <h3 className="text-sm font-black text-stone-800 dark:text-stone-200 uppercase tracking-widest">Invite friends</h3>
                  </div>
                  <p className="text-sm text-stone-500 dark:text-stone-400 font-medium mb-4">Share your link — your friend gets <b className="text-brand-green">$5</b> off their first order, and you get <b className="text-brand-green">$10</b> in wallet credit once they order.</p>
                  <div className="flex items-center gap-2">
                      <input readOnly value={refLink} onFocus={e => e.currentTarget.select()} className="flex-1 min-w-0 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl py-2.5 px-3 font-bold text-stone-700 dark:text-stone-300 text-sm outline-none" />
                      <button onClick={() => { navigator.clipboard?.writeText(refLink).catch(() => {}); setRefCopied(true); setTimeout(() => setRefCopied(false), 2000); }} className="shrink-0 px-4 py-2.5 bg-brand-green hover:bg-brand-greenDark text-white font-black rounded-xl uppercase text-[11px] tracking-widest transition-colors">{refCopied ? 'Copied!' : 'Copy'}</button>
                      {typeof navigator !== 'undefined' && (navigator as any).share && (
                          <button onClick={() => (navigator as any).share({ title: 'CaterTots', text: 'Get $5 off school lunches with CaterTots!', url: refLink }).catch(() => {})} className="shrink-0 px-4 py-2.5 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-600 dark:text-stone-300 font-black rounded-xl uppercase text-[11px] tracking-widest transition-colors">Share</button>
                      )}
                  </div>
              </div>

              {/* Pay it forward — community Lunch Fund */}
              <LunchFundCard />
          </div>
      );
  }

  if (viewMode === 'help') {
      return (
          <HelpCenter
              audience="parent"
              onBack={() => setViewMode('planner')}
              onContactSupport={() => window.dispatchEvent(new CustomEvent('catertots:open-support-chat'))}
          />
      );
  }

  if (viewMode === 'onboarding' || viewMode === 'edit-student') {
      const isEdit = viewMode === 'edit-student';
      const isFirstChild = !isEdit && students.length === 0;
      return (
          <div className="max-w-2xl mx-auto py-12 px-4 animate-in fade-in slide-in-from-bottom-4">
              <div className="text-center mb-12 flex flex-col items-center">
                  {isFirstChild
                    ? <Mascot pose="welcome" size={150} bob className="mb-3" alt="CaterTots chef" />
                    : <img src={logo} alt="CaterTots" className="h-20 w-auto max-w-[260px] object-contain mb-4" referrerPolicy="no-referrer" />}
                  {!isEdit && (
                      <span className="text-[11px] font-black uppercase tracking-widest text-orange-500 bg-orange-50 px-3 py-1 rounded-full mb-3">{isFirstChild ? "Step 1 — Let's get started" : 'Add a child'}</span>
                  )}
                  <h1 className="text-4xl font-black text-stone-800 font-display mb-3">{isEdit ? 'Update your child' : isFirstChild ? "Welcome! Let's add your child 👋" : 'Add another child'}</h1>
                  <p className="text-stone-500 font-medium text-lg">{isEdit ? 'Update the details below.' : isFirstChild ? "Just a few quick details and you're ready to order lunch." : 'Add this child to start ordering for them too.'}</p>
              </div>
              
              <form onSubmit={handleSaveStudent} className="bg-white p-8 md:p-10 rounded-[2.5rem] shadow-xl shadow-stone-200/50 border border-stone-100 relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-orange-400 to-lime-400"></div>
                
                {onboardingError && <div className="bg-rose-50 text-rose-600 p-4 rounded-xl text-center font-bold text-sm mb-6">{onboardingError}</div>}
                
                <div className="space-y-6">
                    <div className="grid grid-cols-2 gap-4">
                        <input required value={studentFirstName} onChange={e => setStudentFirstName(e.target.value)} className="w-full bg-stone-50 border-none rounded-2xl py-4 px-6 font-bold text-stone-800 placeholder:text-stone-400 focus:ring-2 focus:ring-orange-200" placeholder="First Name" />
                        <input required value={studentLastName} onChange={e => setStudentLastName(e.target.value)} className="w-full bg-stone-50 border-none rounded-2xl py-4 px-6 font-bold text-stone-800 placeholder:text-stone-400 focus:ring-2 focus:ring-orange-200" placeholder="Last Name" />
                    </div>


                    <div className="space-y-2">
                        {confirmedSchool ? (
                            <div className="flex items-center justify-between p-4 bg-white border-2 border-emerald-100 rounded-2xl shadow-sm animate-in fade-in zoom-in-95 group">
                                <div className="flex items-center gap-4">
                                    <div className="w-12 h-12 rounded-xl bg-emerald-100 flex items-center justify-center text-2xl shadow-sm">🏫</div>
                                    <div>
                                        <p className="font-black text-stone-800 text-sm leading-tight">{confirmedSchool.name}</p>
                                        <div className="flex items-center gap-2 mt-0.5">
                                            <span className="text-[10px] font-bold bg-stone-100 text-stone-500 px-2 py-0.5 rounded uppercase tracking-wider">{confirmedSchool.code}</span>
                                            <span className="text-[10px] text-emerald-600 font-bold flex items-center gap-1">
                                                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" /></svg>
                                                Verified
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <button 
                                    type="button" 
                                    onClick={() => {
                                        setConfirmedSchool(null);
                                        setSchoolCode('');
                                        setMatchedSchool(null);
                                    }}
                                    className="w-10 h-10 flex items-center justify-center rounded-xl bg-stone-50 text-stone-400 hover:bg-rose-100 hover:text-rose-500 transition-all border border-transparent hover:border-rose-200"
                                    title="Change School"
                                >
                                    ✕
                                </button>
                            </div>
                        ) : (
                            <div className="space-y-2 relative">
                                <input 
                                    required 
                                    value={schoolCode} 
                                    onChange={e => setSchoolCode(e.target.value)}
                                    className="w-full bg-stone-50 border-none rounded-2xl py-4 px-6 font-bold text-stone-800 placeholder:text-stone-400 uppercase tracking-widest text-sm focus:ring-2 focus:ring-orange-200" 
                                    placeholder="SCHOOL CODE (e.g. SUNNY30)" 
                                />
                                {matchedSchool && (
                                    <div 
                                        onClick={() => {
                                            setConfirmedSchool(matchedSchool);
                                            setSchoolCode(matchedSchool.code);
                                        }}
                                        className="flex items-center justify-between p-3 bg-orange-50 border border-orange-100 rounded-xl cursor-pointer hover:bg-orange-100 transition-all animate-in slide-in-from-top-2 absolute top-full left-0 right-0 z-10 shadow-lg"
                                    >
                                        <div className="flex items-center gap-3">
                                            <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-lg shadow-sm">🔎</div>
                                            <div>
                                                <p className="text-stone-800 font-bold text-sm">Found: {matchedSchool.name}</p>
                                                <p className="text-orange-600 text-[10px] font-black uppercase tracking-widest">Tap to select</p>
                                            </div>
                                        </div>
                                        <div className="bg-white rounded-full p-1 shadow-sm">
                                            <svg className="w-4 h-4 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" /></svg>
                                        </div>
                                    </div>
                                )}
                                {!matchedSchool && schoolCode.length > 3 && (
                                    <p className="text-xs text-stone-400 font-medium pl-2">Enter exact code to verify school.</p>
                                )}
                            </div>
                        )}
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4">
                        <select required value={newStudentGrade} onChange={e => setNewStudentGrade(e.target.value)} className={`w-full bg-stone-50 border-none rounded-2xl py-4 px-6 font-bold ${newStudentGrade ? 'text-stone-800' : 'text-stone-400'}`}>
                            <option value="" disabled>Grade</option>
                            {GRADE_OPTIONS.map(g => (
                                <option key={g} value={g} className="text-stone-800">{g === 'Pre-K' || g === 'K' ? g : `${g} Grade`}</option>
                            ))}
                        </select>
                        <input type="date" value={newStudentBirthday} onChange={e => setNewStudentBirthday(e.target.value)} className="w-full bg-stone-50 border-none rounded-2xl py-4 px-6 font-bold text-stone-800" />
                    </div>

                    <div>
                        <label className="text-xs font-bold text-stone-400 uppercase tracking-widest mb-3 block ml-1">Meal Size</label>
                        <div className="flex gap-2 p-1 bg-stone-50 rounded-2xl border border-stone-100">
                            {(['Junior', 'Regular', 'Super'] as PortionSize[]).map(size => (
                                <button key={size} type="button" onClick={() => setNewStudentPortion(size)} className={`flex-1 py-3 rounded-xl font-bold uppercase text-xs transition-all ${newStudentPortion === size ? 'bg-white shadow-md text-orange-600 ring-1 ring-orange-100' : 'text-stone-400 hover:text-stone-600'}`}>{size}</button>
                            ))}
                        </div>
                        <p className="text-[11px] text-stone-400 mt-1.5 ml-1">Junior = smaller, Super = larger (great for big appetites or adults). Pricing adjusts per portion.</p>
                    </div>

                    <div>
                        <label className="text-xs font-bold text-stone-400 uppercase tracking-widest mb-3 block ml-1">Taste profile <span className="normal-case tracking-normal text-stone-300">(optional)</span></label>
                        <div className="grid grid-cols-3 gap-2">
                            {PALETTE_OPTIONS.map(p => (
                                <button key={p.id} type="button" onClick={() => setNewStudentPalette(prev => prev === p.id ? undefined : p.id)} className={`rounded-2xl p-3 text-center border transition-all ${newStudentPalette === p.id ? 'bg-emerald-50 border-emerald-200 ring-1 ring-emerald-100' : 'bg-white border-stone-200 hover:border-stone-300'}`}>
                                    <div className="text-2xl">{p.emoji}</div>
                                    <p className="text-xs font-black text-stone-700 mt-1 leading-tight">{p.label}</p>
                                    <p className="text-[10px] font-medium text-stone-400 leading-tight mt-0.5">{p.desc}</p>
                                </button>
                            ))}
                        </div>
                        <p className="text-[11px] text-stone-400 mt-1.5 ml-1">We'll order the menu to match — familiar favorites first for picky eaters, more variety for adventurous ones.</p>
                    </div>

                    {viewMode === 'edit-student' && ((activeStudent?.favoriteEntrees?.length || 0) + (activeStudent?.hiddenEntrees?.length || 0) > 0) && (
                        <div>
                            <label className="text-xs font-bold text-stone-400 uppercase tracking-widest mb-3 block ml-1">Favorite &amp; hidden entrées</label>
                            {(activeStudent?.favoriteEntrees || []).length > 0 && (
                                <div className="mb-3">
                                    <p className="text-[11px] font-black text-rose-500 uppercase tracking-wide mb-1.5 ml-1">♥ Favorites</p>
                                    <div className="flex flex-wrap gap-1.5">
                                        {(activeStudent!.favoriteEntrees || []).map(id => (
                                            <span key={id} className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-100 text-rose-600 rounded-lg px-2.5 py-1 text-xs font-bold">
                                                {menuItems.find(i => i.id === id)?.name || id}
                                                <button type="button" onClick={() => toggleFavoriteEntree(id)} className="text-rose-300 hover:text-rose-600">✕</button>
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            )}
                            {(activeStudent?.hiddenEntrees || []).length > 0 && (
                                <div>
                                    <p className="text-[11px] font-black text-stone-400 uppercase tracking-wide mb-1.5 ml-1">🙈 Hidden</p>
                                    <div className="flex flex-wrap gap-1.5">
                                        {(activeStudent!.hiddenEntrees || []).map(id => (
                                            <span key={id} className="inline-flex items-center gap-1.5 bg-stone-100 border border-stone-200 text-stone-500 rounded-lg px-2.5 py-1 text-xs font-bold">
                                                {menuItems.find(i => i.id === id)?.name || id}
                                                <button type="button" onClick={() => toggleHiddenEntree(id)} className="text-stone-400 hover:text-stone-700" title="Show again">✕</button>
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    <div>
                        <label className="text-xs font-bold text-stone-400 uppercase tracking-widest mb-3 block ml-1">Lunch Reminders</label>
                        <div className="flex gap-2">
                            {[{ d: 1, l: 'Mon' }, { d: 2, l: 'Tue' }, { d: 3, l: 'Wed' }, { d: 4, l: 'Thu' }, { d: 5, l: 'Fri' }].map(({ d, l }) => {
                                const on = newStudentLunchDays.includes(d);
                                return (
                                    <button
                                        key={d}
                                        type="button"
                                        onClick={() => setNewStudentLunchDays(prev => on ? prev.filter(x => x !== d) : [...prev, d].sort())}
                                        className={`flex-1 py-3 rounded-xl font-black uppercase text-xs transition-all border ${on ? 'bg-emerald-50 border-emerald-300 text-emerald-700 shadow-sm' : 'bg-white border-stone-200 text-stone-400 hover:border-stone-300'}`}
                                    >{l}</button>
                                );
                            })}
                        </div>
                        <p className="text-[11px] text-stone-400 mt-1.5 ml-1">Days we'll remind you to order {studentFirstName || 'your child'}'s lunch — keep them all on so you never miss one.</p>
                    </div>

                    <div>
                        <label className="text-xs font-bold text-stone-400 uppercase tracking-widest mb-3 block ml-1">Dietary Restrictions</label>
                        <div className="flex flex-wrap gap-2">
                            {ALLERGEN_LIST.map(a => (
                                <button key={a} type="button" onClick={() => toggleAllergy(a)} className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all border ${newStudentAllergies.includes(a) ? 'bg-rose-50 border-rose-200 text-rose-600 shadow-sm' : 'bg-white border-stone-200 text-stone-400 hover:border-stone-300'}`}>{a}</button>
                            ))}
                        </div>
                        {newStudentAllergies.length > 0 && (
                            <label className="flex items-start gap-3 cursor-pointer mt-3 p-4 rounded-2xl bg-rose-50/60 border border-rose-100">
                                <input type="checkbox" checked={newStudentStrict} onChange={e => setNewStudentStrict(e.target.checked)} className="w-5 h-5 rounded text-brand-red border-rose-300 focus:ring-brand-red mt-0.5" />
                                <span className="text-xs font-medium text-rose-700 leading-snug">
                                    <b className="font-black">Strict allergy mode</b> — block any meal that contains {newStudentAllergies.join(', ')}. Leave off to allow ordering with a warning (for mild intolerances or preferences).
                                </span>
                            </label>
                        )}
                        <div className="mt-4">
                            <label className="text-xs font-bold text-stone-400 uppercase tracking-widest mb-2 block ml-1">Always prefer (auto-applied when offered)</label>
                            <div className="flex flex-wrap gap-2">
                                {UPGRADE_PRESETS.map(p => {
                                    const id = slugifyOption(p);
                                    const on = newStudentOptions.includes(id);
                                    return (
                                        <button key={id} type="button" onClick={() => setNewStudentOptions(prev => on ? prev.filter(x => x !== id) : [...prev, id])} className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all border flex items-center gap-1.5 ${on ? 'bg-emerald-50 border-emerald-200 text-emerald-700 shadow-sm' : 'bg-white border-stone-200 text-stone-400 hover:border-stone-300'}`}>{renderPresetBadge(p)} {p}</button>
                                    );
                                })}
                            </div>
                            <p className="text-[11px] text-stone-400 mt-1.5 ml-1">We'll auto-select these upgrades (e.g. Halal) on any meal that offers them — extra cost applies.</p>
                        </div>
                    </div>

                    <label className="flex items-center gap-3 cursor-pointer p-4 rounded-xl hover:bg-stone-50 transition-colors">
                        <input type="checkbox" required checked={acceptedTerms} onChange={e => setAcceptedTerms(e.target.checked)} className="w-5 h-5 rounded text-orange-500 border-stone-300 focus:ring-orange-500" />
                        <span className="text-sm font-medium text-stone-500">I confirm these details are accurate.</span>
                    </label>

                    <div className="flex gap-4 pt-4">
                        {(students.length > 0 || isEdit) && <button type="button" onClick={() => setViewMode('planner')} className="flex-1 py-4 bg-stone-100 text-stone-500 font-bold rounded-2xl uppercase text-xs hover:bg-stone-200 transition-colors">Cancel</button>}
                        <button type="submit" disabled={validatingCode} className="flex-[2] py-4 bg-orange-500 text-white font-bold rounded-2xl uppercase text-xs hover:bg-orange-600 disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-orange-500/20">
                            {validatingCode && <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>}
                            {isEdit ? 'Update Profile' : 'Start Ordering'}
                        </button>
                    </div>
                </div>
              </form>
          </div>
      );
  }

  // ... (Quick Fill & Checkout logic truncated for brevity, no changes needed there) ...
  if (viewMode === 'quick-fill') {
      const availableSides = menuItems.filter(i => i.category === 'side' || i.category === 'snack');
      const availableDrinks = menuItems.filter(i => i.category === 'drink');
      
      const monthDaysData = daysInMonth.map(d => {
          const isPast = d < new Date(new Date().setHours(0,0,0,0));
          const dateStr = formatDateKey(d);
          const dayWindow = getDayWindow(dateStr); // normal | emergency | closed
          const isEmergency = dayWindow === 'emergency';
          // A day is fillable while its window is open (normal OR emergency). Emergency
          // days offer the fixed emergency entrées instead of the regular menu.
          const isClosed = d.getDay() === 0 || d.getDay() === 6 || dayWindow === 'closed';
          const menu = getDailyMenu(d);
          const dailyEntrees = isEmergency ? emergencyEntrees : menu.filter(i => i.category === 'entree');
          return {
              date: d,
              isPast,
              isClosed,
              isEmergency,
              entrees: dailyEntrees,
              dateStr
          };
      }).filter(d => !d.isPast && !d.isClosed && d.entrees.length > 0);

      const allDateStrings = monthDaysData.map(d => d.dateStr);
      const emergencyDates = new Set(monthDaysData.filter(d => d.isEmergency).map(d => d.dateStr));

      let grandTotal = 0;
      let totalSelectedDays = 0;

      Object.entries(quickFillCart).forEach(([dateStr, selections]) => {
          const sel = selections as QuickFillItem;
          if (!sel.entreeId) return;
          totalSelectedDays++;
          const isEmergency = emergencyDates.has(dateStr);
          const entree = menuItems.find(i => i.id === sel.entreeId);
          // Emergency days are billed as the fixed bundle, not the carried-over defaults.
          const side1 = menuItems.find(i => i.id === (isEmergency ? EMERGENCY_SIDE_IDS[0] : sel.side1Id));
          const side2 = menuItems.find(i => i.id === (isEmergency ? EMERGENCY_SIDE_IDS[1] : sel.side2Id));
          const drink = menuItems.find(i => i.id === (isEmergency ? EMERGENCY_DRINK_ID : sel.drinkId));

          const getPrice = (item: MenuItem) => portionPrice(item, activeStudent.portionSize);

          if (entree) grandTotal += getPrice(entree);
          if (side1) grandTotal += getPrice(side1);
          if (side2) grandTotal += getPrice(side2);
          if (drink) grandTotal += getPrice(drink);
      });

      const openDays = monthDaysData.length;
      return (
          <div className="max-w-2xl mx-auto pb-40 animate-in fade-in slide-in-from-bottom-4 pt-4 px-1">
              {/* Header */}
              <div className="flex items-center gap-3 mb-6 px-1">
                  <button onClick={() => setViewMode('planner')} className="w-10 h-10 rounded-full bg-white border border-stone-100 shadow-sm flex items-center justify-center text-stone-500 hover:text-brand-red hover:border-red-100 transition-colors shrink-0" title="Back to calendar">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
                  </button>
                  <div className="w-9 h-9 rounded-xl bg-rose-100 flex items-center justify-center text-brand-red font-bold text-lg shadow-sm border border-rose-200 shrink-0">⚡</div>
                  <div className="min-w-0">
                      <p className="font-black text-stone-800 text-lg leading-none font-display">Easy Fill</p>
                      {/* Month switcher — arrows flank the month so it's clearly a month picker.
                          Changing month jumps back to step 1 so the defaults re-apply. */}
                      <div className="flex items-center gap-1 mt-0.5">
                          <button onClick={() => { setCurrentMonth(p => { const n = new Date(p); n.setMonth(n.getMonth() - 1); return n; }); setQfStep(1); }} disabled={isPrevDisabled} title="Previous month" className="w-5 h-5 rounded-full bg-stone-100 text-stone-500 font-black flex items-center justify-center hover:bg-stone-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-xs leading-none">‹</button>
                          <p className="text-[10px] font-bold text-stone-400 uppercase tracking-widest truncate">{currentMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} · {activeStudent?.name?.split(' ')[0] || 'your child'}</p>
                          <button onClick={() => { setCurrentMonth(p => { const n = new Date(p); n.setMonth(n.getMonth() + 1); return n; }); setQfStep(1); }} title="Next month" className="w-5 h-5 rounded-full bg-stone-100 text-stone-500 font-black flex items-center justify-center hover:bg-stone-200 transition-colors text-xs leading-none">›</button>
                      </div>
                  </div>
              </div>

              {/* Step indicator */}
              <div className="flex items-center gap-2 mb-6 px-1">
                  {[{ n: 1, l: 'Defaults' }, { n: 2, l: 'Entrées' }, { n: 3, l: 'Review' }].map((s, i) => (
                      <React.Fragment key={s.n}>
                          <div className={`flex items-center gap-2 ${qfStep === s.n ? '' : 'opacity-50'}`}>
                              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-black ${qfStep > s.n ? 'bg-brand-green text-white' : qfStep === s.n ? 'bg-stone-900 text-white' : 'bg-stone-200 text-stone-500'}`}>{qfStep > s.n ? '✓' : s.n}</span>
                              <span className="text-[11px] font-black uppercase tracking-widest text-stone-500 hidden sm:inline">{s.l}</span>
                          </div>
                          {i < 2 && <div className="flex-1 h-0.5 bg-stone-200 rounded-full" />}
                      </React.Fragment>
                  ))}
              </div>

              {monthDaysData.length === 0 ? (
                  <div className="bg-white rounded-[2.5rem] p-12 text-center shadow-xl shadow-stone-200/50 border border-stone-100">
                      <div className="text-3xl mb-2">📅</div>
                      <p className="font-black text-stone-500">No open ordering days left this month</p>
                      <p className="text-sm text-stone-400 font-medium mt-1">Use the <b>›</b> arrow above to plan a future month.</p>
                  </div>
              ) : (
              <>
                  {/* STEP 1 — defaults */}
                  {qfStep === 1 && (
                      <div className="bg-white rounded-[2.5rem] shadow-xl shadow-stone-200/50 border border-stone-100 p-6 sm:p-8 animate-in fade-in">
                          <h3 className="font-black text-stone-800 text-xl font-display">Your usual sides &amp; drink</h3>
                          <p className="text-sm text-stone-500 font-medium mt-1 mb-6">We'll pre-fill these on every open day ({openDays} {openDays === 1 ? 'day' : 'days'}). You can change any day in the next step.</p>
                          <div className="space-y-3">
                              <div><label className="text-[10px] font-black uppercase tracking-widest text-stone-400 ml-1 mb-1 block">Side 1</label><CustomFoodSelect value={globalSide1} onChange={setGlobalSide1} options={availableSides} placeholder="(None)" allowNone={true} activeStudent={activeStudent} className="w-full" /></div>
                              <div><label className="text-[10px] font-black uppercase tracking-widest text-stone-400 ml-1 mb-1 block">Side 2</label><CustomFoodSelect value={globalSide2} onChange={setGlobalSide2} options={availableSides} placeholder="(None)" allowNone={true} activeStudent={activeStudent} className="w-full" /></div>
                              <div><label className="text-[10px] font-black uppercase tracking-widest text-stone-400 ml-1 mb-1 block">Drink</label><CustomFoodSelect value={globalDrink} onChange={setGlobalDrink} options={availableDrinks} placeholder="(None)" allowNone={true} activeStudent={activeStudent} className="w-full" /></div>
                          </div>
                      </div>
                  )}

                  {/* STEP 2 — pick an entrée for each day (single scrollable list) */}
                  {qfStep === 2 && (
                      <div className="space-y-3 animate-in fade-in">
                          <p className="text-sm text-stone-500 font-medium px-1">Pick an entrée for each day. Sides &amp; drink are pre-filled from your defaults — tap “Sides &amp; drink” on a day to tweak.</p>
                          {monthDaysData.map(dayData => {
                              const { dateStr, date, entrees, isEmergency } = dayData;
                              const selection: QuickFillItem = quickFillCart[dateStr] || { entreeId: '', side1Id: '', side2Id: '', drinkId: '' };
                              const isSelected = !!selection.entreeId;
                              const expanded = qfExpandedDay === dateStr;
                              return (
                                  <div key={dateStr} className={`bg-white rounded-3xl border shadow-sm p-4 transition-colors ${isEmergency ? 'border-rose-200' : isSelected ? 'border-emerald-200' : 'border-stone-100'}`}>
                                      <div className="flex items-center gap-3">
                                          <div className={`w-12 h-14 rounded-2xl flex flex-col items-center justify-center shrink-0 border ${isEmergency ? 'bg-rose-50 border-rose-100' : isSelected ? 'bg-emerald-50 border-emerald-100' : 'bg-stone-50 border-stone-100'}`}>
                                              <span className="text-[9px] font-black uppercase tracking-widest text-stone-400">{date.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                                              <span className={`text-xl font-black font-display leading-none ${isEmergency ? 'text-brand-red' : isSelected ? 'text-brand-greenDark' : 'text-stone-800'}`}>{date.getDate()}</span>
                                          </div>
                                          <div className="flex-1 min-w-0">
                                              {isEmergency && <p className="text-[9px] font-black uppercase tracking-widest text-brand-red mb-1">🚨 Emergency lunch</p>}
                                              <CustomFoodSelect value={selection.entreeId} onChange={(val) => handleQuickFillChange(dateStr, 'entreeId', val)} options={entrees} placeholder={isEmergency ? 'Pick an emergency entrée…' : 'Pick an entrée…'} activeStudent={activeStudent} className="w-full" />
                                          </div>
                                      </div>
                                      {isEmergency ? (
                                          // Emergency lunches are a fixed bundle — no side/drink choices.
                                          <p className="mt-2 text-[10px] font-bold text-stone-400 tracking-wide">Includes apples, carrots &amp; water.</p>
                                      ) : (
                                          <>
                                              <button onClick={() => setQfExpandedDay(expanded ? null : dateStr)} className="mt-2 text-[10px] font-black uppercase tracking-widest text-stone-400 hover:text-stone-600">
                                                  {expanded ? '▾ Hide sides' : '▸ Sides & drink'}
                                              </button>
                                              {expanded && (
                                                  <div className="mt-3 space-y-2 border-t border-stone-100 pt-3">
                                                      <CustomFoodSelect value={selection.side1Id} onChange={(val) => handleQuickFillChange(dateStr, 'side1Id', val)} options={availableSides} placeholder="Side 1 (None)" allowNone={true} activeStudent={activeStudent} />
                                                      <CustomFoodSelect value={selection.side2Id} onChange={(val) => handleQuickFillChange(dateStr, 'side2Id', val)} options={availableSides} placeholder="Side 2 (None)" allowNone={true} activeStudent={activeStudent} />
                                                      <CustomFoodSelect value={selection.drinkId} onChange={(val) => handleQuickFillChange(dateStr, 'drinkId', val)} options={availableDrinks} placeholder="Drink (None)" allowNone={true} activeStudent={activeStudent} />
                                                  </div>
                                              )}
                                          </>
                                      )}
                                  </div>
                              );
                          })}
                      </div>
                  )}

                  {/* STEP 3 — review & add */}
                  {qfStep === 3 && (
                      <div className="animate-in fade-in">
                          {totalSelectedDays === 0 ? (
                              <div className="bg-white rounded-[2.5rem] p-10 text-center shadow-xl shadow-stone-200/50 border border-stone-100">
                                  <div className="text-3xl mb-2">🍽️</div>
                                  <p className="font-black text-stone-500">No entrées picked yet</p>
                                  <p className="text-sm text-stone-400 font-medium mt-1">Go back and choose an entrée for the days you want.</p>
                              </div>
                          ) : (
                              <div className="space-y-3">
                                  {monthDaysData.filter(d => quickFillCart[d.dateStr]?.entreeId).map(dayData => {
                                      const sel = quickFillCart[dayData.dateStr];
                                      const nm = (id: string) => menuItems.find(i => i.id === id)?.name;
                                      const parts = dayData.isEmergency
                                          ? [...EMERGENCY_SIDE_IDS, EMERGENCY_DRINK_ID].map(nm).filter(Boolean)
                                          : [nm(sel.side1Id), nm(sel.side2Id), nm(sel.drinkId)].filter(Boolean);
                                      return (
                                          <div key={dayData.dateStr} className={`bg-white rounded-3xl border shadow-sm p-4 flex items-center gap-3 ${dayData.isEmergency ? 'border-rose-200' : 'border-stone-100'}`}>
                                              <div className={`w-12 h-14 rounded-2xl border flex flex-col items-center justify-center shrink-0 ${dayData.isEmergency ? 'bg-rose-50 border-rose-100' : 'bg-emerald-50 border-emerald-100'}`}>
                                                  <span className="text-[9px] font-black uppercase tracking-widest text-stone-400">{dayData.date.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                                                  <span className={`text-xl font-black font-display leading-none ${dayData.isEmergency ? 'text-brand-red' : 'text-brand-greenDark'}`}>{dayData.date.getDate()}</span>
                                              </div>
                                              <div className="min-w-0 flex-1">
                                                  <p className="font-black text-stone-800 text-sm break-words">{dayData.isEmergency && '🚨 '}{nm(sel.entreeId)}</p>
                                                  {parts.length > 0 && <p className="text-[11px] text-stone-400 font-medium">{parts.join(' · ')}</p>}
                                              </div>
                                          </div>
                                      );
                                  })}
                              </div>
                          )}
                      </div>
                  )}
              </>
              )}

              {/* Sticky step bar */}
              {monthDaysData.length > 0 && (
                  <div className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-stone-200 p-4 z-40 shadow-[0_-10px_40px_rgba(0,0,0,0.1)]">
                      <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
                          {qfStep > 1 ? (
                              <button onClick={() => setQfStep((qfStep - 1) as 1 | 2 | 3)} className="px-4 py-3.5 rounded-2xl border border-stone-200 text-stone-600 font-black uppercase text-[11px] tracking-widest hover:bg-stone-50 transition-colors">← Back</button>
                          ) : <span />}
                          <div className="flex items-center gap-3">
                              {qfStep >= 2 && <div className="text-right"><p className="text-[10px] font-black text-stone-400 uppercase tracking-widest leading-none">{totalSelectedDays} {totalSelectedDays === 1 ? 'day' : 'days'}</p><p className="text-xl font-black text-stone-800 font-display leading-tight">${grandTotal.toFixed(2)}</p></div>}
                              {qfStep === 1 && (
                                  <button onClick={() => { applyGlobalDefaults(allDateStrings); setQfStep(2); }} className="px-6 py-3.5 bg-brand-green text-white font-black rounded-2xl uppercase tracking-widest text-xs hover:bg-brand-greenDark shadow-xl shadow-brand-green/25 transition-all">Next: pick entrées →</button>
                              )}
                              {qfStep === 2 && (
                                  <button onClick={() => setQfStep(3)} disabled={totalSelectedDays === 0} className="px-6 py-3.5 bg-stone-900 text-white font-black rounded-2xl uppercase tracking-widest text-xs hover:bg-black disabled:opacity-40 shadow-xl transition-all">Review →</button>
                              )}
                              {qfStep === 3 && (
                                  <button onClick={submitQuickFill} disabled={totalSelectedDays === 0} className="px-6 py-3.5 bg-brand-green text-white font-black rounded-2xl uppercase tracking-widest text-xs hover:bg-brand-greenDark disabled:opacity-40 shadow-xl shadow-brand-green/25 transition-all">Add {totalSelectedDays > 0 ? `${totalSelectedDays} ` : ''}to bag →</button>
                              )}
                          </div>
                      </div>
                  </div>
              )}
          </div>
      );
  }

  // ... (rest of the render methods) ...
  if (viewMode === 'checkout') {
      const pendingOrders = orders.filter(o => o.status === 'pending');
      const ordersTotal = pendingOrders.reduce((a, b) => a + b.totalPrice, 0);
      const couponDiscount = couponDiscountFor(ordersTotal);
      const discountedSubtotal = Math.max(0, ordersTotal - couponDiscount);
      const creditApplied = useCredits ? Math.min(user.creditBalance || 0, discountedSubtotal + donationAmount) : 0;
      const totalDue = Math.max(0, discountedSubtotal + donationAmount - creditApplied);
      // The bag is empty whenever there are no lunches to confirm — show the friendly
      // empty state even if the parent has wallet credit (there's nothing to apply it to yet).
      const isEmpty = pendingOrders.length === 0;

      // --- Tots Club upsell: estimate monthly savings for non-member families ---
      // Only meals that are actually being billed (not already covered) count. We take
      // the average base-meal price (excluding the family tray) and project a typical
      // month of lunches against the flat membership price.
      const billedBagOrders = pendingOrders.filter(o => !o.subscription);
      const billedStudentIds = Array.from(new Set(billedBagOrders.map(o => o.studentId)));
      const hasNonMemberInBag = billedStudentIds.some(sid => user.students?.find(s => s.id === sid)?.subscription?.status !== 'active');
      const bagBasePrices = billedBagOrders
          .map(o => Math.max(0, o.totalPrice - (menuItems.find(i => i.id === o.familyTrayId)?.price || 0)))
          .filter(p => p > 0);
      const avgBagMeal = bagBasePrices.length ? bagBasePrices.reduce((a, b) => a + b, 0) / bagBasePrices.length : 0;
      const clubMonthlySavings = Math.round(avgBagMeal * LUNCHES_PER_MONTH - MEMBERSHIP_MONTHLY_PRICE);
      const showClubUpsell = hasNonMemberInBag && clubMonthlySavings >= 10;

      return (
          <div className="max-w-6xl mx-auto animate-in fade-in slide-in-from-bottom-4 pt-4 pb-24">
              {/* Marketing banners — handy here for any coupon code to use below */}
              <Announcements announcements={announcements} audience="parent" viewerSchoolIds={students.map(s => s.schoolId)} />
              {/* Header */}
              <div className="flex items-center gap-3 mb-6 px-1">
                  <button onClick={() => setViewMode('planner')} className="w-10 h-10 rounded-full bg-white border border-stone-100 shadow-sm flex items-center justify-center text-stone-500 hover:text-brand-red hover:border-red-100 transition-colors shrink-0" title="Back to planner">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
                  </button>
                  <div>
                      <h2 className="text-2xl sm:text-3xl font-black text-stone-800 uppercase tracking-tighter font-display leading-none">Your Bag</h2>
                      <p className="text-[11px] font-bold text-stone-400 uppercase tracking-widest mt-1">{pendingOrders.length} {pendingOrders.length === 1 ? 'lunch' : 'lunches'} ready to confirm</p>
                  </div>
              </div>

              {/* Tots Club upsell — dismissible badge, re-appears at most once a month until they join */}
              {showClubUpsell && !clubUpsellClosed && (
                  <div className="mb-6 flex items-center gap-3 p-3 pr-2 rounded-2xl bg-gradient-to-r from-brand-red to-red-500 text-white shadow-md shadow-brand-red/20 animate-in fade-in slide-in-from-top-2">
                      <span className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                          <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" /></svg>
                      </span>
                      <button onClick={() => setViewMode('membership')} className="min-w-0 flex-1 text-left">
                          <span className="block text-sm font-black leading-tight">Join Tots Club &amp; save ~${clubMonthlySavings}/mo</span>
                          <span className="block text-[11px] font-bold text-white/85 leading-tight">Cover every lunch for one flat monthly price.</span>
                      </button>
                      <button onClick={dismissClubUpsell} aria-label="Dismiss" className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/15 transition-colors">
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                      </button>
                  </div>
              )}

              {isEmpty ? (
                  <div className="bg-white rounded-[2.5rem] p-12 text-center shadow-xl shadow-stone-200/50 border border-stone-100">
                      <Mascot pose="empty" size={150} className="mx-auto mb-4" alt="" />
                      <p className="text-stone-500 font-black text-lg font-display mb-1">Your bag is empty</p>
                      <p className="text-stone-400 text-sm font-medium mb-6">Let's pack this week's lunches!</p>
                      <button onClick={() => setViewMode('planner')} className="px-6 py-3 bg-brand-red text-white rounded-xl font-black uppercase text-xs tracking-widest hover:bg-red-600 shadow-lg shadow-red-500/20 transition-colors">Start Ordering</button>
                  </div>
              ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_22rem] gap-6 items-start">
                      {/* LEFT: items + donation */}
                      <div className="space-y-4 min-w-0">
                          {pendingOrders.map(order => {
                              const student = user.students?.find(s => s.id === order.studentId);
                              const entree = menuItems.find(i => i.id === order.entreeId);
                              const sides = order.sideIds.map(id => menuItems.find(i => i.id === id)).filter(Boolean);
                              const drink = menuItems.find(i => i.id === order.drinkId);
                              const familyTray = menuItems.find(i => i.id === order.familyTrayId);
                              const isEmergencyMeal = !!entree?.isEmergency;
                              // Family tray is shown as its own line, so the meal price excludes it.
                              const mealPrice = Math.max(0, order.totalPrice - (familyTray?.price || 0));
                              // Reopen the build page for this exact child + day to edit the order.
                              const openEditor = () => {
                                  const [y, m, d] = order.date.split('-').map(Number);
                                  setSelectedStudentId(order.studentId);
                                  setSelectedDay(new Date(y, m - 1, d));
                                  setViewMode('planner');
                              };

                              return (
                                  <React.Fragment key={order.id}>
                                  <div
                                    onClick={openEditor}
                                    title="Tap to edit this lunch"
                                    className={`group p-4 sm:p-5 bg-white rounded-3xl border shadow-sm transition-colors cursor-pointer ${isEmergencyMeal ? 'border-red-100 hover:border-red-200' : 'border-stone-100 hover:border-orange-200'}`}
                                  >
                                    <div className="flex items-start gap-3 sm:gap-4">
                                      {/* Date chip */}
                                      <div className="w-14 h-16 sm:w-16 sm:h-[4.5rem] bg-stone-50 rounded-2xl flex flex-col items-center justify-center border border-stone-100 shrink-0">
                                          <span className="text-[9px] text-stone-400 font-black uppercase tracking-wider">{new Date(order.date).toLocaleDateString('en-US', { month: 'short' })}</span>
                                          <span className="text-2xl font-black text-brand-red font-display leading-none">{new Date(order.date).getDate()}</span>
                                          <span className="text-[8px] text-stone-400 font-bold uppercase tracking-wider mt-0.5">{new Date(order.date).toLocaleDateString('en-US', { weekday: 'short' })}</span>
                                      </div>
                                      {entree?.image && (
                                          <img src={entree.image} className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover border border-stone-100 shadow-sm bg-stone-50 shrink-0" alt={entree?.name || 'Meal'} />
                                      )}
                                      <div className="min-w-0 flex-1">
                                          {/* Child + editable portion on the left; edit + remove on the right */}
                                          <div className="flex items-start justify-between gap-2">
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                  <span className="bg-orange-100 text-orange-700 text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wide">{student?.name?.split(' ')[0] || 'Student'}</span>
                                                  {isEmergencyMeal && <span className="bg-rose-100 text-brand-red text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wide">🚨 Emergency</span>}
                                                  {/* Portion — tap to change (compact custom dropdown) */}
                                                  <div className="relative">
                                                      <button
                                                          onClick={(e) => { e.stopPropagation(); setPortionMenuId(id => id === order.id ? null : order.id); }}
                                                          className="flex items-center gap-1 bg-stone-100 hover:bg-stone-200 text-stone-500 text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wide transition-colors"
                                                          title="Change portion"
                                                      >
                                                          {order.portionSize}
                                                          <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
                                                      </button>
                                                      {portionMenuId === order.id && (
                                                          <div className="absolute z-20 left-0 mt-1 bg-white rounded-xl shadow-xl border border-stone-100 p-1 w-28" onClick={(e) => e.stopPropagation()}>
                                                              {(['Junior', 'Regular', 'Super'] as PortionSize[]).map(p => (
                                                                  <button
                                                                      key={p}
                                                                      onClick={(e) => { e.stopPropagation(); handleChangeOrderPortion(order, p); setPortionMenuId(null); }}
                                                                      className={`w-full text-left px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wide transition-colors ${order.portionSize === p ? 'bg-orange-500 text-white' : 'text-stone-600 hover:bg-stone-100'}`}
                                                                  >{p}</button>
                                                              ))}
                                                          </div>
                                                      )}
                                                  </div>
                                              </div>
                                              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 -mt-1 -mr-1 sm:mt-0 sm:mr-0">
                                                  {/* Mobile: compact icon buttons */}
                                                  <button
                                                      onClick={(e) => { e.stopPropagation(); openEditor(); }}
                                                      className="sm:hidden w-7 h-7 rounded-full flex items-center justify-center text-orange-600 hover:text-white bg-orange-50 hover:bg-orange-500 transition-colors"
                                                      title="Edit this lunch"
                                                      aria-label="Edit this lunch"
                                                  >
                                                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                                                  </button>
                                                  <button
                                                      onClick={(e) => { e.stopPropagation(); onCancelOrder(order.id); }}
                                                      className="sm:hidden w-7 h-7 rounded-full flex items-center justify-center text-brand-red hover:text-white bg-rose-50 hover:bg-brand-red transition-colors"
                                                      title="Remove from bag"
                                                      aria-label="Remove from bag"
                                                  >
                                                      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                                                  </button>
                                                  {/* Tablet / desktop: text buttons */}
                                                  <button
                                                      onClick={(e) => { e.stopPropagation(); openEditor(); }}
                                                      className="hidden sm:inline-flex text-[10px] font-black uppercase tracking-wider text-orange-600 hover:text-white bg-orange-50 hover:bg-orange-500 px-2.5 py-1 rounded-full transition-colors"
                                                      title="Edit this lunch"
                                                  >Edit</button>
                                                  <button
                                                      onClick={(e) => { e.stopPropagation(); onCancelOrder(order.id); }}
                                                      className="hidden sm:inline-flex text-[10px] font-black uppercase tracking-wider text-brand-red hover:text-white bg-rose-50 hover:bg-brand-red px-2.5 py-1 rounded-full transition-colors"
                                                      title="Remove from bag"
                                                  >Remove</button>
                                              </div>
                                          </div>
                                          <p className="font-black text-stone-800 text-sm leading-tight break-words mt-1.5">{order.entreeName || entree?.name || 'Meal'}{(() => { const u = itemOptionLabels(entree, (order.selectedOptions?.[order.entreeId]) || []); return u.length ? ` · ${u.join(', ')}` : ''; })()}</p>
                                          <span className="block font-black text-stone-800 text-base sm:text-lg font-display mt-1">${mealPrice.toFixed(2)}</span>
                                      </div>
                                    </div>
                                    {/* Sides + drink — full-width chips so the names are readable on mobile */}
                                    {(() => {
                                        const parts = [...sides, drink].filter(Boolean) as MenuItem[];
                                        if (parts.length === 0) return <p className="text-[11px] text-stone-400 font-medium mt-2.5 pl-1">No sides added</p>;
                                        return (
                                            <div className="mt-3 flex flex-wrap gap-2">
                                                {parts.map((it, idx) => {
                                                    // Category colour — drinks blue, sides lime (matches the meal page).
                                                    const c = it.id === order.drinkId
                                                        ? 'bg-sky-50 border-sky-100 text-sky-700'
                                                        : 'bg-lime-50 border-lime-100 text-lime-700';
                                                    return (
                                                        <span key={idx} className={`flex items-center gap-2 border rounded-2xl pl-1.5 pr-3 py-1.5 ${c}`}>
                                                            <img src={it.image} alt="" className="w-8 h-8 rounded-xl object-cover bg-white/60 shrink-0" />
                                                            <span className="text-xs font-bold">{it.name}</span>
                                                        </span>
                                                    );
                                                })}
                                            </div>
                                        );
                                    })()}
                                  </div>

                                  {/* Family tray — its own line item */}
                                  {familyTray && (
                                      <div className="flex items-center gap-3 sm:gap-4 p-4 sm:p-5 bg-white rounded-3xl border border-rose-100 shadow-sm">
                                          {/* Date chip — same as the meal rows */}
                                          <div className="w-14 h-16 sm:w-16 sm:h-[4.5rem] bg-stone-50 rounded-2xl flex flex-col items-center justify-center border border-stone-100 shrink-0">
                                              <span className="text-[9px] text-stone-400 font-black uppercase tracking-wider">{new Date(order.date).toLocaleDateString('en-US', { month: 'short' })}</span>
                                              <span className="text-2xl font-black text-brand-red font-display leading-none">{new Date(order.date).getDate()}</span>
                                              <span className="text-[8px] text-stone-400 font-bold uppercase tracking-wider mt-0.5">{new Date(order.date).toLocaleDateString('en-US', { weekday: 'short' })}</span>
                                          </div>
                                          {familyTray.image && (
                                              <img src={familyTray.image} className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover border border-stone-100 shadow-sm bg-stone-50 shrink-0" alt={familyTray.name} />
                                          )}
                                          <div className="min-w-0 flex-1">
                                              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                                  <span className="bg-rose-100 text-brand-red text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wide">Family Tray</span>
                                              </div>
                                              <p className="font-black text-stone-800 text-sm leading-tight break-words">{familyTray.name}</p>
                                              <p className="text-[11px] text-stone-400 font-medium truncate mt-0.5">Feeds 4–6 · pick up with {student?.name?.split(' ')[0] || 'your child'}</p>
                                          </div>
                                          <div className="flex flex-col items-end gap-2 shrink-0">
                                              <span className="font-black text-stone-800 text-base sm:text-lg font-display">${familyTray.price.toFixed(2)}</span>
                                              <button onClick={() => handleRemoveTray(order)} className="text-[10px] font-black uppercase tracking-wider text-stone-400 hover:text-white bg-stone-100 hover:bg-brand-red px-2.5 py-1 rounded-full transition-colors" title="Remove tray">Remove</button>
                                          </div>
                                      </div>
                                  )}
                                  </React.Fragment>
                              )
                          })}
                      </div>

                      {/* RIGHT: order summary (sticky on desktop) */}
                      <div className="min-w-0 bg-white rounded-[2rem] p-6 shadow-xl shadow-stone-200/50 border border-stone-100 lg:sticky lg:top-6">
                          <h3 className="text-sm font-black text-stone-400 uppercase tracking-widest mb-5">Order Summary</h3>

                          {/* Pay It Forward — compact, so parents with long lists still see it */}
                          <div className="mb-5 p-3 bg-rose-50 rounded-2xl border border-rose-100">
                              <p className="text-[10px] font-black text-rose-500 uppercase tracking-widest mb-1">❤️ Pay It Forward</p>
                              <p className="text-[11px] text-rose-700/80 font-medium leading-snug mb-2.5">Add a little to feed a student in need.</p>
                              <div className="flex flex-wrap items-center gap-1.5">
                                  {[2, 5, 10].map(amount => (
                                      <button
                                          key={amount}
                                          onClick={() => { setDonationAmount(amount); setCustomDonation(''); }}
                                          className={`px-3 py-1.5 rounded-lg font-black text-xs transition-all border ${donationAmount === amount && !customDonation ? 'bg-rose-500 text-white border-rose-500' : 'bg-white text-rose-500 border-rose-200 hover:border-rose-300'}`}
                                      >
                                          ${amount}
                                      </button>
                                  ))}
                                  <div className="relative">
                                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-rose-400 font-bold text-xs">$</span>
                                      <input
                                          type="number"
                                          min="0"
                                          placeholder="Other"
                                          value={customDonation}
                                          onChange={(e) => {
                                              const val = parseFloat(e.target.value);
                                              setCustomDonation(e.target.value);
                                              setDonationAmount(isNaN(val) || val < 0 ? 0 : val);
                                          }}
                                          className={`w-20 pl-5 pr-2 py-1.5 rounded-lg font-bold text-xs outline-none border transition-all ${customDonation ? 'border-rose-500 text-rose-600 bg-white ring-1 ring-rose-100' : 'border-rose-200 text-rose-800 bg-white focus:border-rose-300'}`}
                                      />
                                  </div>
                                  {donationAmount > 0 && (
                                      <button onClick={() => { setDonationAmount(0); setCustomDonation(''); }} className="text-[10px] font-black uppercase tracking-wide text-rose-400 hover:text-brand-red px-1">Clear</button>
                                  )}
                              </div>
                              <div className="flex items-center gap-2 mt-3 pt-2.5 border-t border-rose-100">
                                  <span className="text-[9px] font-black text-rose-400 uppercase tracking-widest shrink-0">Supporting</span>
                                  <img src="https://crescentfoodbank.org/wp-content/uploads/2025/06/logo-cfb-2019-5.png" alt="Crescent Food Bank" className="h-6 w-auto object-contain dark:bg-white dark:rounded dark:px-1" />
                              </div>
                          </div>

                          {/* Wallet credit */}
                          {(user.creditBalance || 0) > 0 && (
                              <div className="flex items-center justify-between mb-5 p-3 bg-emerald-50 rounded-2xl border border-emerald-100">
                                  <div className="flex items-center gap-2.5">
                                      <div className="w-9 h-9 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600 shrink-0">💎</div>
                                      <div>
                                          <p className="text-[9px] font-black text-emerald-600 uppercase tracking-widest leading-none">Wallet Credit</p>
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

                          {/* Breakdown */}
                          <div className="space-y-2.5 text-sm">
                              <div className="flex justify-between text-stone-500 font-bold">
                                  <span>Subtotal ({pendingOrders.length})</span>
                                  <span className="text-stone-800">${ordersTotal.toFixed(2)}</span>
                              </div>
                              {couponDiscount > 0 && (
                                  <div className="flex justify-between text-orange-600 font-bold">
                                      <span>Promo ({appliedCoupon?.code})</span>
                                      <span>−${couponDiscount.toFixed(2)}</span>
                                  </div>
                              )}
                              {donationAmount > 0 && (
                                  <div className="flex justify-between text-rose-500 font-bold">
                                      <span>Donation ❤️</span>
                                      <span>+${donationAmount.toFixed(2)}</span>
                                  </div>
                              )}
                              {creditApplied > 0 && (
                                  <div className="flex justify-between text-emerald-600 font-bold">
                                      <span>Wallet credit</span>
                                      <span>−${creditApplied.toFixed(2)}</span>
                                  </div>
                              )}
                          </div>

                          <div className="flex justify-between items-end pt-4 mt-4 border-t border-stone-100">
                              <span className="text-xs text-stone-400 font-black uppercase tracking-widest">Total Due</span>
                              <span className="text-3xl font-black text-stone-800 font-display leading-none">${totalDue.toFixed(2)}</span>
                          </div>

                          {totalDue <= 0 && pendingOrders.length > 0 && (
                              <div className="mt-4 bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 text-center">
                                  <p className="text-emerald-700 font-black text-sm">🎉 Nothing to pay — it's covered!</p>
                                  <p className="text-emerald-600 text-[11px] font-bold mt-0.5">Just tap <b>Confirm Order</b> to schedule {pendingOrders.length === 1 ? 'this lunch' : 'these lunches'}.</p>
                              </div>
                          )}

                          <button
                            onClick={handlePaymentProcessing}
                            disabled={isProcessingPayment || (pendingOrders.length === 0 && donationAmount === 0)}
                            className="w-full mt-5 px-6 py-4 bg-emerald-500 text-white font-black rounded-2xl uppercase tracking-widest text-xs hover:bg-emerald-600 shadow-xl shadow-emerald-500/20 hover:-translate-y-0.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 flex items-center justify-center gap-3"
                          >
                              {isProcessingPayment && <svg className="animate-spin h-4 w-4 text-white" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>}
                              {isProcessingPayment ? 'Processing...' : (totalDue <= 0 ? 'Confirm Order' : `Pay $${totalDue.toFixed(2)}`)}
                          </button>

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

  // --- HISTORY VIEW ---
  if (viewMode === 'history') {
      const pastOrders = orders
        .filter(o => o.status !== 'pending' && students.some(s => s.id === o.studentId))
        .sort((a,b) => b.date.localeCompare(a.date));

      // Group orders by Month-Year
      const groupedOrders = pastOrders.reduce((acc, order) => {
          const date = new Date(order.date);
          const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
          if (!acc[key]) acc[key] = [];
          acc[key].push(order);
          return acc;
      }, {} as Record<string, OrderDetail[]>);

      const sortedMonthKeys = Object.keys(groupedOrders).sort().reverse();

      return (
          <div className="max-w-4xl mx-auto animate-in fade-in slide-in-from-bottom-4 pt-6">
              {/* Meal page (opened by "Meal & nutrition" on a past meal) */}
              {renderMealPage()}

              {/* WALLET */}
              <div className="bg-gradient-to-br from-brand-greenDark to-brand-green rounded-[2rem] p-6 mb-8 shadow-xl shadow-green-900/20 text-white relative overflow-hidden">
                  <div className="absolute -top-8 -right-8 w-40 h-40 bg-white/10 rounded-full"></div>
                  <div className="relative z-10">
                      <div className="flex items-start justify-between">
                          <div>
                              <p className="text-[10px] font-black uppercase tracking-widest text-white/70">💎 Wallet Credit</p>
                              <p className="text-4xl font-black font-display leading-none mt-1">${(user.creditBalance || 0).toFixed(2)}</p>
                              <p className="text-[11px] font-medium text-white/70 mt-1.5">Applied automatically at checkout</p>
                          </div>
                          {walletTxns.length > 0 && (
                              <button
                                  onClick={() => setWalletOpen(o => !o)}
                                  className="bg-white/20 hover:bg-white/30 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors flex items-center gap-1.5"
                              >
                                  History
                                  <svg className={`w-3 h-3 transition-transform ${walletOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
                              </button>
                          )}
                      </div>

                      {/* Top-up & gift-card redemption live on the Rewards & Wallet page now;
                          History stays a clean ledger. */}
                      <button
                          onClick={() => setViewMode('rewards')}
                          className="mt-4 w-full bg-white/15 hover:bg-white/25 text-white font-black rounded-xl py-2.5 uppercase text-[11px] tracking-widest transition-colors"
                      >
                          + Add money &amp; gift cards
                      </button>

                      {walletOpen && (
                          <div className="mt-5 pt-4 border-t border-white/20 space-y-1 animate-in slide-in-from-top-2 max-h-72 overflow-y-auto custom-scrollbar">
                              {walletTxns.map(t => (
                                  <div key={t.id} className="flex items-center justify-between gap-3 py-2">
                                      <div className="min-w-0">
                                          <p className="text-sm font-bold text-white truncate">{t.description || (t.amount >= 0 ? 'Credit' : 'Credit used')}</p>
                                          <p className="text-[10px] font-medium text-white/60">{new Date(t.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</p>
                                      </div>
                                      <span className={`font-black text-sm shrink-0 ${t.amount >= 0 ? 'text-lime-200' : 'text-white/80'}`}>
                                          {t.amount >= 0 ? '+' : '−'}${Math.abs(t.amount).toFixed(2)}
                                      </span>
                                  </div>
                              ))}
                          </div>
                      )}
                  </div>
              </div>

              <h2 className="text-3xl font-black text-stone-800 uppercase tracking-tighter mb-6 font-display">Order History</h2>

              {sortedMonthKeys.length === 0 ? (
                  <div className="bg-white rounded-[2.5rem] p-12 text-center shadow-xl shadow-stone-200/50 border border-stone-100">
                      <p className="text-stone-400 font-bold uppercase tracking-widest text-xs">No past orders found.</p>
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
                          const orderCount = monthOrders.length;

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
                                              {orderCount} Orders • ${totalSpend.toFixed(2)}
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
                                              const student = students.find(s => s.id === o.studentId);
                                              const item = menuItems.find(i => i.id === o.entreeId);
                                              const isCancelled = o.status === 'cancelled';
                                              const isEditable = isOrderEditable(o.date);
                                              
                                              return (
                                                  <div key={o.id} onClick={() => setReceiptOrder(o)} title="View receipt" className={`p-5 rounded-3xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all cursor-pointer ${isCancelled ? 'bg-stone-100 border-stone-200 opacity-60 hover:opacity-80' : 'bg-white border-stone-100 hover:border-orange-200 hover:shadow-sm'}`}>
                                                      <div className="flex items-center gap-4">
                                                          <div className={`w-12 h-12 rounded-2xl flex flex-col items-center justify-center font-bold border shrink-0 ${isCancelled ? 'bg-stone-200 text-stone-400 border-stone-300' : 'bg-white text-stone-800 border-stone-100 shadow-sm'}`}>
                                                              <span className="text-[8px] uppercase font-black">{new Date(o.date).toLocaleDateString('en-US', { weekday: 'short' })}</span>
                                                              <span className="text-lg font-black">{new Date(o.date).getDate()}</span>
                                                          </div>
                                                          <div>
                                                              <div className="flex items-center gap-2 mb-1">
                                                                  <span className={`text-[9px] font-black px-2 py-0.5 rounded uppercase ${isCancelled ? 'bg-stone-300 text-stone-500' : 'bg-orange-100 text-orange-600'}`}>{student?.name?.split(' ')[0] || 'Student'}</span>
                                                                  <span className={`font-bold text-sm ${isCancelled ? 'text-stone-500 line-through' : 'text-stone-800'}`}>{o.entreeName || item?.name || 'Meal'}</span>
                                                              </div>
                                                              <div className="flex gap-2 text-[10px] font-bold text-stone-400 uppercase tracking-wide">
                                                                  <span>{o.portionSize}</span>
                                                                  <span>•</span>
                                                                  <span className={isCancelled ? 'text-rose-400' : 'text-emerald-500'}>{o.status}</span>
                                                              </div>
                                                              {!isCancelled && o.status !== 'pending' && isMealOver(o.date) && (
                                                                  <div className="mt-2">{renderMealRating(o)}</div>
                                                              )}
                                                              {!isCancelled && (
                                                                  <button onClick={(e) => { e.stopPropagation(); setPreviewOrderId(o.id); }} className="mt-2 inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wide text-emerald-600 hover:text-emerald-700">🍎 Meal &amp; nutrition</button>
                                                              )}
                                                          </div>
                                                      </div>
                                                      <div className="flex flex-col items-end">
                                                          <span className={`font-black ${isCancelled ? 'text-stone-400 line-through' : 'text-stone-800'}`}>${o.totalPrice.toFixed(2)}</span>
                                                          {isCancelled && (o.refundAmount ?? 0) > 0 && (
                                                              <span className="text-[9px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded mt-1">
                                                                  + ${(o.refundAmount ?? 0).toFixed(2)} Credited
                                                              </span>
                                                          )}
                                                          {!isCancelled && isEditable && (
                                                              <button
                                                                  onClick={(e) => {
                                                                      e.stopPropagation();
                                                                      if (window.confirm(cancelConfirmMessage(o))) {
                                                                          onCancelOrder(o.id);
                                                                      }
                                                                  }}
                                                                  className="text-[10px] font-bold text-rose-500 mt-2 bg-rose-50 px-2 py-1 rounded hover:bg-rose-100 transition-colors uppercase tracking-wider"
                                                              >
                                                                  Cancel Order
                                                              </button>
                                                          )}
                                                      </div>
                                                  </div>
                                              )
                                          })}
                                      </div>
                                  )}
                              </div>
                          );
                      })}
                  </div>
              )}

              {/* Itemized receipt */}
              {receiptOrder && (() => {
                  const r = receiptOrder;
                  const stu = students.find(s => s.id === r.studentId);
                  const portionTag = r.portionSize !== 'Regular' ? ` (${portionShort(r.portionSize)})` : '';
                  const priceOf = (it?: MenuItem, flat = false) => !it ? 0 : (flat ? it.price : portionPrice(it, r.portionSize));
                  const entree = menuItems.find(i => i.id === r.entreeId);
                  const sides = (r.sideIds || []).map(id => menuItems.find(i => i.id === id)).filter(Boolean) as MenuItem[];
                  const drink = menuItems.find(i => i.id === r.drinkId);
                  const tray = menuItems.find(i => i.id === r.familyTrayId);
                  const lines: { name: string; amount: number }[] = [];
                  // Add an item's selected upgrades as their own receipt lines (+$).
                  const pushOpts = (it?: MenuItem | null) => {
                      if (!it) return;
                      (it.options || []).filter(o => (r.selectedOptions?.[it.id] || []).includes(o.id))
                          .forEach(o => lines.push({ name: `  + ${o.label}`, amount: Number(o.priceDelta) || 0 }));
                  };
                  if (entree) { lines.push({ name: `${r.entreeName || entree.name}${portionTag}`, amount: priceOf(entree) }); pushOpts(entree); }
                  else if (r.entreeName) lines.push({ name: `${r.entreeName}${portionTag}`, amount: 0 });
                  sides.forEach(s => { lines.push({ name: s.name, amount: priceOf(s) }); pushOpts(s); });
                  if (drink) { lines.push({ name: drink.name, amount: priceOf(drink) }); pushOpts(drink); }
                  if (tray) { lines.push({ name: `${tray.name} (Family Tray)`, amount: priceOf(tray, true) }); pushOpts(tray); }
                  const isCancelled = r.status === 'cancelled';
                  return (
                      <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-sm animate-in fade-in" onClick={() => setReceiptOrder(null)}>
                          <div className="bg-white rounded-[2rem] max-w-sm w-full overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
                              <div className="bg-gradient-to-r from-brand-greenDark to-brand-green px-6 py-5 text-white">
                                  <div className="flex items-center justify-between">
                                      <p className="text-[10px] font-black uppercase tracking-widest text-white/70">Receipt</p>
                                      <button onClick={() => setReceiptOrder(null)} className="text-white/70 hover:text-white transition-colors"><svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg></button>
                                  </div>
                                  <h3 className="text-xl font-black font-display leading-tight mt-1">{stu?.name || 'Student'}'s Lunch</h3>
                                  <p className="text-xs font-medium text-white/80">{new Date(r.date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</p>
                              </div>
                              <div className="p-6">
                                  <div className="flex items-center gap-2 mb-4">
                                      <span className={`text-[9px] font-black px-2.5 py-1 rounded-full uppercase tracking-wide ${isCancelled ? 'bg-stone-200 text-stone-500' : r.subscription ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-600'}`}>
                                          {isCancelled ? 'Cancelled' : r.subscription ? '★ Tots Club' : 'Paid'}
                                      </span>
                                      <span className="text-[9px] font-black px-2.5 py-1 rounded-full uppercase tracking-wide bg-stone-100 text-stone-500">{r.portionSize}</span>
                                  </div>
                                  <div className="space-y-2.5">
                                      {lines.map((l, i) => (
                                          <div key={i} className="flex justify-between text-sm">
                                              <span className="text-stone-600 font-medium">{l.name}</span>
                                              <span className="text-stone-800 font-bold">${l.amount.toFixed(2)}</span>
                                          </div>
                                      ))}
                                      {lines.length === 0 && <p className="text-sm text-stone-400 font-medium">No items recorded.</p>}
                                  </div>
                                  <div className="flex justify-between items-end pt-4 mt-4 border-t border-stone-100">
                                      <span className="text-xs text-stone-400 font-black uppercase tracking-widest">{r.subscription ? 'Covered' : 'Total'}</span>
                                      <span className="text-2xl font-black text-stone-800 font-display">${(r.subscription ? 0 : r.totalPrice).toFixed(2)}</span>
                                  </div>
                                  {isCancelled && (r.refundAmount ?? 0) > 0 && (
                                      <div className="mt-3 bg-emerald-50 border border-emerald-100 rounded-xl p-3 text-center">
                                          <p className="text-sm font-bold text-emerald-700">${(r.refundAmount ?? 0).toFixed(2)} credited to your wallet</p>
                                      </div>
                                  )}
                                  {!isCancelled && (
                                      <button
                                          onClick={() => { setReceiptOrder(null); setPreviewOrderId(r.id); }}
                                          className="mt-4 w-full py-2.5 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-700 font-black text-xs uppercase tracking-widest hover:bg-emerald-100 transition-colors"
                                      >
                                          🍎 Meal &amp; nutrition
                                      </button>
                                  )}
                                  {r.createdAt && (
                                      <p className="mt-4 text-[10px] font-bold text-stone-400 uppercase tracking-widest text-center">
                                          Ordered {new Date(r.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · {new Date(r.createdAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                                      </p>
                                  )}
                              </div>
                          </div>
                      </div>
                  );
              })()}
          </div>
      );
  }

  // ... (rest of the file remains unchanged, just need to return null or the view)
  return (
    <div className="pb-20 animate-in fade-in duration-500">
        {/* Meal page — opened by a label QR or "Meal & nutrition" in history. */}
        {renderMealPage()}

        {/* Marketing banners/popups (managed from the admin Marketing tab) */}
        <Announcements announcements={announcements} audience="parent" viewerSchoolIds={students.map(s => s.schoolId)} />

        {/* Locked-order explainer — shown when a parent taps a past-cutoff meal */}
        {lockedOrder && (() => {
            const rate = getRefundRate(lockedOrder.date);
            const credit = lockedOrder.totalPrice * rate;
            const lockedEntree = menuItems.find(i => i.id === lockedOrder.entreeId);
            const served = new Date(lockedOrder.date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
            const doCancel = () => {
                onCancelOrder(lockedOrder.id);
                setLockedOrder(null);
            };
            return (
                <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-sm animate-in fade-in" onClick={() => setLockedOrder(null)}>
                    <div className="bg-white rounded-[2rem] max-w-sm w-full overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
                        <div className="bg-stone-100 h-1.5" />
                        <div className="p-7">
                            <div className="flex items-center gap-3 mb-4">
                                <div className="w-12 h-12 rounded-2xl bg-stone-100 flex items-center justify-center text-2xl shrink-0">🔒</div>
                                <div className="min-w-0">
                                    <h3 className="text-lg font-black text-stone-800 font-display leading-tight">This lunch is locked</h3>
                                    <p className="text-[11px] font-bold text-stone-400 uppercase tracking-wide truncate">{lockedEntree?.name || 'Meal'} · {served}</p>
                                </div>
                            </div>
                            <p className="text-sm text-stone-500 font-medium leading-relaxed mb-5">
                                The kitchen is already preparing this meal, so it can't be changed — edits close at <b className="text-stone-700">9:01 AM the day before</b> service.
                            </p>

                            {lockedOrder.status === 'confirmed' && (
                                <div className={`rounded-2xl p-4 mb-5 border ${credit > 0 ? 'bg-emerald-50 border-emerald-100' : 'bg-stone-50 border-stone-100'}`}>
                                    {credit > 0 ? (
                                        <p className="text-sm font-bold text-emerald-800 leading-snug">
                                            You can still cancel and get <b>{Math.round(rate * 100)}% credit (${credit.toFixed(2)})</b> back to your wallet.
                                        </p>
                                    ) : (
                                        <p className="text-sm font-bold text-stone-500 leading-snug">
                                            You can still cancel, but <b>no credit</b> is issued for same-day cancellations.
                                        </p>
                                    )}
                                </div>
                            )}

                            <div className="flex flex-col gap-2">
                                {lockedOrder.status === 'confirmed' && (
                                    <button
                                        onClick={() => { if (window.confirm(cancelConfirmMessage(lockedOrder))) doCancel(); }}
                                        className="w-full px-6 py-3.5 bg-brand-red text-white rounded-xl font-black uppercase text-xs tracking-widest hover:bg-red-600 shadow-lg shadow-red-500/20 transition-colors"
                                    >
                                        {credit > 0 ? `Cancel for $${credit.toFixed(2)} credit` : 'Cancel this order'}
                                    </button>
                                )}
                                <button
                                    onClick={() => setLockedOrder(null)}
                                    className="w-full px-6 py-3 text-stone-400 hover:text-stone-600 font-black uppercase text-xs tracking-widest transition-colors"
                                >
                                    Keep my lunch
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            );
        })()}
        {/* The calendar/planner hides while a day is open, so Build-a-Lunch is a full page (nav stays). */}
        {/* ── V2 ordering experience (opt-in beta) ───────────────────────────── */}
        {viewMode === 'planner' && (() => {
            const day = selectedDay || daysInWeek[0] || null;
            const dateStr = day ? formatDateKey(day) : '';
            const win = day ? getDayWindow(dateStr) : 'closed';
            const findItem = (id?: string | null) => id ? menuItems.find(i => i.id === id) : undefined;
            const getPrice = (item: MenuItem) => portionPrice(item, mealSelection.portionSize);
            const optDelta = (id?: string | null) => {
                if (!id) return 0;
                const avail = availableItemOptions(findItem(id), activeSchoolDiet).map(o => o.id);
                return itemOptionsDelta(findItem(id), (mealSelection.selectedOptions[id] || []).filter(x => avail.includes(x)));
            };
            // Same-day "emergency" meals: a fixed limited menu with set sides + drink.
            const isEmergency = win === 'emergency';
            const daily = day ? getDailyMenu(day) : [];
            let entrees = isEmergency ? emergencyEntrees : daily.filter(i => i.category === 'entree').filter(e => !isHidden(e.id));
            if (!isEmergency) {
                entrees = sortMenuForPalette(entrees, activeStudent?.palette);
                entrees = [...entrees].sort((a, b) => (isFav(b.id) ? 1 : 0) - (isFav(a.id) ? 1 : 0)); // favorites float
            }
            const sides = daily.filter(i => i.category === 'side' || i.category === 'snack');
            const drinks = daily.filter(i => i.category === 'drink');
            // Fixed emergency sides/drink (not user-pickable).
            const emgSides = isEmergency ? (EMERGENCY_SIDE_IDS.map(findItem).filter(Boolean) as MenuItem[]) : [];
            const emgDrink = isEmergency ? findItem(EMERGENCY_DRINK_ID) : undefined;
            const sideIdsTotal = isEmergency ? EMERGENCY_SIDE_IDS : mealSelection.sideIds;
            const drinkIdTotal = isEmergency ? EMERGENCY_DRINK_ID : mealSelection.drinkId;
            const childAllergies = activeStudent?.allergies || [];
            const selItems = [mealSelection.entreeId, ...sideIdsTotal, drinkIdTotal].map(findItem);
            const mealConflicts = mealAllergenConflicts(childAllergies, selItems);
            const blockedByAllergy = mealConflicts.length > 0 && (!!activeStudent?.strictMode);
            const mealCovered = activeStudent?.subscription?.status === 'active' && !isEmergency;
            let mealTotal = 0;
            if (mealSelection.entreeId) { const i = findItem(mealSelection.entreeId); if (i) mealTotal += getPrice(i) + optDelta(mealSelection.entreeId); }
            sideIdsTotal.forEach(id => { const i = findItem(id); if (i) mealTotal += getPrice(i) + optDelta(id); });
            if (drinkIdTotal) { const i = findItem(drinkIdTotal); if (i) mealTotal += getPrice(i) + optDelta(drinkIdTotal); }
            const pending = orders.filter(o => o.status === 'pending');
            const pendingTotal = pending.reduce((a, b) => a + (b.totalPrice || 0), 0);
            const scheduled = orders.filter(o => o.studentId === activeStudent?.id && (o.status === 'confirmed' || o.status === 'delivered'));
            const nameOf = (id?: string | null) => findItem(id)?.name || 'Lunch';
            const dayName = (d: string) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) : '';
            const sidesPicked = mealSelection.sideIds.length;
            const drinkIncluded = (() => { const dr = findItem(mealSelection.drinkId); return dr ? getPrice(dr) === 0 : false; })();
            const initial = (activeStudent?.name || '?').charAt(0).toUpperCase();
            // The Day Summary CTA either adds a new lunch or updates the one already
            // pending/scheduled for this child on this day.
            const existingDayOrder = orders.find(o => o.studentId === activeStudent?.id && o.date === dateStr && o.status !== 'cancelled');
            // The calendar (month chips / week board) is rendered as a value so it can sit
            // in the left card (v2) or full-width above the grid (v3).
            const calendarEl = (() => {
                const today = new Date(); today.setHours(0, 0, 0, 0);

                // ----- MONTH view: every weekday of the month as chips, grouped into
                // week rows but WITHOUT the "Week of …" separators. -----
                if (calendarView === 'month') {
                    const chip = (d: Date) => {
                        const ds = formatDateKey(d); const on = dateStr === ds;
                        const bday = !!celebrationFor(activeStudent?.id, ds);
                        const order = orders.find(o => o.studentId === activeStudent?.id && o.date === ds && o.status !== 'cancelled');
                        const w = getDayWindow(ds);
                        const hasEntrees = getDailyMenu(d).filter(i => i.category === 'entree').filter(e => !isHidden(e.id)).length > 0;
                        const orderable = !order && w === 'normal' && hasEntrees;
                        const img = order ? findItem(order.entreeId)?.image : undefined;
                        const frame = on ? 'border-brand-green bg-emerald-50 ring-2 ring-emerald-100 -translate-y-0.5 shadow-md shadow-brand-green/10'
                            : order ? 'border-emerald-200 bg-emerald-50/50 hover:border-emerald-300 hover:-translate-y-0.5'
                            : orderable ? 'border-stone-200 bg-white hover:border-brand-green/40 hover:-translate-y-0.5'
                            : 'border-stone-100 bg-stone-50';
                        const dim = !order && !orderable && !on;
                        return (
                            <button key={ds} onClick={() => setSelectedDay(d)} title={bday ? `🎂 ${activeStudent?.name?.split(' ')[0]}'s birthday treat day!` : undefined} className={`relative rounded-2xl border p-2 flex flex-col items-center text-center transition-all ${frame}`}>
                                {bday && <span className="absolute top-1 right-1 text-xs leading-none">🎂</span>}
                                {/* In cart → bag; purchased/scheduled → green check */}
                                {order && (order.status === 'pending'
                                    ? <span className="absolute top-1 left-1 text-[11px] leading-none" title="In your cart">🛍️</span>
                                    : <span className="absolute top-1 left-1 w-4 h-4 rounded-full bg-brand-green text-white flex items-center justify-center" title="Ordered"><svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="4"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg></span>)}
                                <span className="text-[9px] font-black uppercase tracking-widest text-stone-400">{d.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                                <span className={`text-xl font-black font-display leading-none mt-0.5 ${dim ? 'text-stone-300' : 'text-stone-800'}`}>{d.getDate()}</span>
                                <span className="h-7 mt-1 flex items-center justify-center">
                                    {order
                                        ? (img ? <img src={img} alt="" className="w-7 h-7 rounded-full object-cover ring-2 ring-emerald-300" /> : <span className="w-2 h-2 rounded-full bg-brand-red" />)
                                        : orderable ? <span className="text-[9px] font-black uppercase tracking-wide text-brand-green">＋ Order</span>
                                        : <span className="text-stone-200 text-[10px] font-black">·</span>}
                                </span>
                            </button>
                        );
                    };
                    // All weekdays as equal tiles that fill the width (auto-fill grid).
                    return (
                        <div className="mb-5">
                            {daysInMonth.length === 0
                                ? <p className="text-sm font-medium text-stone-400 py-2">No weekdays this month.</p>
                                : (
                                    <div className="grid gap-2 items-stretch" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(82px, 1fr))' }}>
                                        {daysInMonth.map(chip)}
                                    </div>
                                )}
                            <div className="flex items-center gap-4 pt-3 pl-1">
                                <span className="flex items-center gap-1.5 text-[11px] font-bold text-stone-400"><span className="w-2.5 h-2.5 rounded-full ring-2 ring-emerald-300 inline-block" /> Ordered</span>
                                <span className="flex items-center gap-1.5 text-[11px] font-bold text-stone-400"><span className="text-brand-green text-[11px] font-black">＋</span> Available</span>
                            </div>
                        </div>
                    );
                }

                // ----- WEEK view: a single Mon–Fri week as large day cards + legend. -----
                const sunday = new Date(currentMonth); sunday.setDate(currentMonth.getDate() - currentMonth.getDay()); sunday.setHours(0, 0, 0, 0);
                const weekDays = [1, 2, 3, 4, 5].map(i => { const d = new Date(sunday); d.setDate(sunday.getDate() + i); return d; });

                return (
                    <div className="mb-5">
                        <div className="grid grid-cols-5 gap-2 sm:gap-3">
                            {weekDays.map(d => {
                                const ds = formatDateKey(d); const on = dateStr === ds;
                                const isToday = d.getTime() === today.getTime();
                                const hasOrder = orders.some(o => o.studentId === activeStudent?.id && o.date === ds && o.status !== 'cancelled');
                                const bday = !!celebrationFor(activeStudent?.id, ds);
                                return (
                                    <button key={ds} onClick={() => setSelectedDay(d)} title={bday ? `🎂 ${activeStudent?.name?.split(' ')[0]}'s birthday treat day!` : undefined} className={`relative rounded-2xl py-4 sm:py-5 text-center border transition-all ${on ? 'bg-brand-green text-white border-brand-green shadow-md shadow-brand-green/20' : `bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-700 ${isToday ? 'border-brand-green/50' : 'border-stone-200 dark:border-stone-700'}`}`}>
                                        <span className="block text-[10px] sm:text-[11px] font-black uppercase tracking-widest opacity-70">{d.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                                        <span className="block text-lg sm:text-2xl font-black font-display mt-0.5 leading-none">{d.getDate()}</span>
                                        {hasOrder && <span className={`absolute top-2 right-2 w-2 h-2 rounded-full ${on ? 'bg-white' : 'bg-brand-red'}`} />}
                                        {bday && <span className="absolute top-1.5 left-1.5 text-[11px] leading-none">🎂</span>}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="flex items-center gap-4 mt-3 pl-1">
                            <span className="flex items-center gap-1.5 text-[11px] font-bold text-stone-400"><span className="w-2 h-2 rounded-full bg-brand-red" /> Has order</span>
                            <span className="flex items-center gap-1.5 text-[11px] font-bold text-stone-400"><span className="w-3 h-3 rounded-full border-2 border-brand-green/50" /> Today</span>
                        </div>
                    </div>
                );
            })();
            return (
                <div className="mt-2 animate-in fade-in pb-16">
                    {/* Full-width hero header (date range + red arrows + view toggle) and the
                        calendar board run edge-to-edge above the builder grid. */}
                    {(() => {
                        const yr = (calendarView === 'month' ? currentMonth : (daysInWeek[0] || currentMonth)).getFullYear();
                        const nav = (dir: number) => { setCurrentMonth(p => { const n = new Date(p); if (calendarView === 'month') n.setMonth(n.getMonth() + dir); else n.setDate(n.getDate() + dir * 7); return n; }); setSelectedDay(null); };
                        return (
                            <div className="mb-5">
                                {/* First-run activation checklist — guides a new parent to their first order */}
                                <GettingStarted
                                    userId={user.id}
                                    hasChild={students.length > 0}
                                    hasOrdered={orders.some(o => o.status !== 'cancelled')}
                                    onAddChild={() => setViewMode('onboarding')}
                                    onStartOrder={startFirstOrder}
                                    onOpenHelp={() => setViewMode('help')}
                                />
                                {/* On mobile the header stacks: arrows + title on the first row,
                                    view toggle / allergens / child picker on the second. */}
                                <div className="relative bg-white rounded-[2rem] border border-stone-100 shadow-sm px-4 sm:px-7 py-4 sm:py-5 mb-5 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
                                    {/* Decorative blob clipped in its own layer so the student dropdown isn't cut off */}
                                    <div className="absolute inset-0 overflow-hidden rounded-[2rem] pointer-events-none"><div className="absolute -top-12 -right-10 w-44 h-44 bg-lime-100/60 rounded-full blur-2xl" /></div>
                                    <div className="relative flex items-center gap-3 sm:gap-4 min-w-0 w-full sm:w-auto justify-between sm:justify-start">
                                        <button onClick={() => nav(-1)} disabled={isPrevDisabled} className="w-11 h-11 rounded-full bg-brand-red hover:bg-red-600 disabled:opacity-30 text-white font-black flex items-center justify-center shadow-md shadow-red-500/20 transition-colors shrink-0">‹</button>
                                        <div className="min-w-0 flex-1 sm:flex-none text-center sm:text-left">
                                            <p className="text-[11px] font-black uppercase tracking-widest text-stone-400 leading-none">{yr}</p>
                                            <h2 className="text-2xl sm:text-3xl font-black font-display text-stone-800 leading-none mt-1 truncate">{calendarView === 'month' ? currentMonth.toLocaleDateString('en-US', { month: 'long' }) : viewTitle}</h2>
                                            <p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mt-1 flex items-center justify-center sm:justify-start gap-1 truncate"><span>📍</span>{activeStudent?.schoolName || activeSchoolName || 'School'}</p>
                                        </div>
                                        <button onClick={() => nav(1)} className="w-11 h-11 rounded-full bg-brand-red hover:bg-red-600 text-white font-black flex items-center justify-center shadow-md shadow-red-500/20 transition-colors shrink-0">›</button>
                                    </div>
                                    <div className="relative flex flex-wrap items-center gap-2 sm:gap-3 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
                                        {/* v1-style icon view switcher + quick fill */}
                                        <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-xl">
                                            {[
                                                { id: 'month', label: 'Month', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="16" rx="2" /><path strokeLinecap="round" d="M3 10h18M8 3v4M16 3v4" /></svg> },
                                                { id: 'week', label: 'Week', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="16" rx="2" /><path strokeLinecap="round" d="M9 5v16M15 5v16" /></svg> },
                                            ].map(it => (
                                                <button key={it.id} onClick={() => setCalendarView(it.id as any)} title={it.label} className={`p-2 rounded-lg transition-all ${calendarView === it.id ? 'bg-brand-green text-white shadow-sm' : 'text-stone-400 hover:text-stone-600'}`}>{it.icon}</button>
                                            ))}
                                            <div className="w-px h-6 bg-stone-200 mx-0.5" />
                                            <button onClick={() => { setQfStep(1); setViewMode('quick-fill'); }} title="Quick Fill" className="p-2 rounded-lg text-brand-red hover:bg-rose-50 hover:text-red-600 transition-all"><svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg></button>
                                        </div>
                                        {/* Allergen badge — names the actual allergens */}
                                        {(activeStudent?.allergies || []).length > 0 && (
                                            <span title={`Allergies: ${activeStudent!.allergies!.join(', ')}`} className="text-[11px] font-black px-2.5 py-1 rounded-full bg-rose-100 text-rose-600 whitespace-nowrap max-w-[10rem] truncate">⚠ {activeStudent!.allergies!.join(', ')}</span>
                                        )}
                                        {/* Student picker dropdown */}
                                        <div className="relative">
                                            <button onClick={() => setStudentPickerOpen(o => !o)} className="flex items-center gap-2 bg-white border border-stone-200 rounded-full pl-3 pr-3 py-2 shadow-sm hover:border-stone-300 transition-colors">
                                                <span className="w-2 h-2 rounded-full bg-brand-green shrink-0" />
                                                <span className="font-black text-stone-800 text-sm max-w-[8rem] truncate">{activeStudent?.name || 'Select'}</span>
                                                <svg className={`w-4 h-4 text-stone-400 transition-transform ${studentPickerOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
                                            </button>
                                            {studentPickerOpen && (
                                                <>
                                                    <div className="fixed inset-0 z-40" onClick={() => setStudentPickerOpen(false)} />
                                                    <div className="absolute right-0 top-full mt-2 z-50 w-72 bg-white rounded-3xl shadow-2xl shadow-stone-300/50 border border-stone-100 p-3 animate-in fade-in slide-in-from-top-2">
                                                        <p className="text-[11px] font-black uppercase tracking-widest text-stone-400 px-2 mb-2">Select student</p>
                                                        <div className="space-y-1 max-h-72 overflow-y-auto custom-scrollbar">
                                                            {students.map(s => {
                                                                const on = s.id === selectedStudentId;
                                                                const bday = birthdayCelebrations.some(c => c.studentId === s.id);
                                                                return (
                                                                    <button key={s.id} onClick={() => { setSelectedStudentId(s.id); setStudentPickerOpen(false); }} className={`w-full flex items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors ${on ? 'bg-emerald-50' : 'hover:bg-stone-50'}`}>
                                                                        <span className={`w-9 h-9 rounded-full flex items-center justify-center font-black text-sm shrink-0 ${on ? 'bg-brand-green text-white' : 'bg-stone-100 text-stone-500'}`}>{(s.name || '?').charAt(0).toUpperCase()}</span>
                                                                        <span className="flex-1 min-w-0 font-black text-stone-800 text-sm truncate">{s.name}</span>
                                                                        {bday && <span className="text-amber-400 text-base" title="Birthday coming up">★</span>}
                                                                        {on && <svg className="w-4 h-4 text-brand-green shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                        <div className="flex items-center gap-2 mt-2 pt-2 border-t border-stone-100">
                                                            <button onClick={() => { setStudentPickerOpen(false); setViewMode('edit-student'); }} className="flex-1 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 font-black uppercase text-[11px] tracking-widest transition-colors">Edit</button>
                                                            <button onClick={() => { setStudentPickerOpen(false); setViewMode('onboarding'); }} className="flex-1 py-2.5 rounded-xl bg-brand-green hover:bg-brand-greenDark text-white font-black uppercase text-[11px] tracking-widest transition-colors">+ Add new</button>
                                                        </div>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                </div>
                                {/* Mascot moment — Too celebrates a birthday or a lunch streak, right on top of the calendar */}
                                {(() => {
                                    const firstName = activeStudent?.name?.split(' ')[0] || 'your child';
                                    const ab = birthdayCelebrations.find(c => c.studentId === activeStudent?.id);
                                    if (ab) {
                                        const when = new Date(ab.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
                                        return (
                                            <button type="button" onClick={() => setSelectedDay(new Date(ab.date + 'T00:00:00'))} className="w-full mb-4 flex items-center gap-3 text-left rounded-2xl bg-gradient-to-br from-pink-50 to-rose-50 border-2 border-pink-200 p-3 hover:border-pink-300 transition-colors">
                                                <Mascot pose="cheer" size={48} bob alt="" className="shrink-0" />
                                                <div className="min-w-0">
                                                    <p className="text-sm font-black text-pink-700">🎂 Happy Birthday, {firstName}!</p>
                                                    <p className="text-[11px] font-semibold text-pink-700/80">Too can’t wait to celebrate on {when} — tap to add a birthday treat 🧁</p>
                                                </div>
                                            </button>
                                        );
                                    }
                                    if (activeStreak >= 3) {
                                        return (
                                            <div className="w-full mb-4 flex items-center gap-3 rounded-2xl bg-gradient-to-br from-orange-50 to-amber-50 border-2 border-orange-200 p-3">
                                                <Mascot pose="strong" size={48} bob alt="" className="shrink-0" />
                                                <div className="min-w-0">
                                                    <p className="text-sm font-black text-orange-700">🔥 {activeStreak} lunches in a row!</p>
                                                    <p className="text-[11px] font-semibold text-orange-700/80">Too is so proud of {firstName}. Keep the streak going!</p>
                                                </div>
                                            </div>
                                        );
                                    }
                                    return null;
                                })()}
                                {calendarEl}
                            </div>
                        );
                    })()}

                    <div className="grid lg:grid-cols-[minmax(0,1fr)_22rem] gap-5 items-start">
                        {/* LEFT — build a lunch */}
                        <div className="bg-white rounded-[2rem] border border-stone-100 shadow-sm p-5 sm:p-6">
                            <h2 className="text-lg font-black text-stone-800 font-display mb-4 flex items-center gap-2"><Mascot pose="cheer" size={36} bob alt="" />{selectedDay ? `${selectedDay.toLocaleDateString('en-US', { weekday: 'long' })}'s lunch` : 'Build a Lunch'}</h2>
                            {win === 'closed' ? (
                                <p className="text-center text-stone-400 font-bold py-10">Ordering is closed for this day.</p>
                            ) : entrees.length === 0 ? (
                                <p className="text-center text-stone-400 font-bold py-10">No menu published for this day yet.</p>
                            ) : (
                                <>
                                    {isEmergency && (
                                        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-2.5 mb-4">
                                            <p className="text-[12px] font-bold text-amber-800 leading-snug">🚨 Same-day emergency meal — the regular cutoff has passed, so today's a limited menu with a set side &amp; drink.</p>
                                        </div>
                                    )}
                                    {/* Entrées */}
                                    <p className="text-[11px] font-black text-brand-green uppercase tracking-widest mb-2.5">{isEmergency ? 'Pick an emergency entrée' : '1. Pick an entrée'}</p>
                                    <div className="grid sm:grid-cols-3 gap-3 mb-6">
                                        {entrees.map(e => {
                                            const on = mealSelection.entreeId === e.id;
                                            const conflicts = allergenConflicts(childAllergies, e);
                                            const unsafe = conflicts.length > 0;
                                            return (
                                                <button key={e.id} disabled={unsafe && !!activeStudent?.strictMode} onClick={() => handleSelectEntree(e.id)} className={`text-left rounded-2xl border-2 overflow-hidden transition-all relative ${on ? 'border-brand-green ring-2 ring-emerald-100' : 'border-stone-100 hover:border-stone-200'} ${unsafe && activeStudent?.strictMode ? 'opacity-50' : ''}`}>
                                                    {isFav(e.id) && <span className="absolute top-2 right-2 z-10 text-rose-500 text-lg drop-shadow">♥</span>}
                                                    <div className="h-28 bg-stone-100">{e.image && <img src={e.image} alt="" className="w-full h-full object-cover" />}</div>
                                                    <div className="p-3">
                                                        <p className="font-black text-stone-800 text-sm leading-tight">{e.name}</p>
                                                        <p className="text-[11px] font-bold text-stone-400 mt-0.5">{unsafe ? <span className="text-rose-500">⚠ Contains {conflicts.join(', ')}</span> : ((e.tags || []).slice(0, 2).join(' · ') || ' ')}</p>
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                    {!isEmergency && upgradeChipsFor(findItem(mealSelection.entreeId))}

                                    {/* Emergency: fixed side + drink (not pickable) */}
                                    {isEmergency && (emgSides.length > 0 || emgDrink) && (
                                        <div className="rounded-2xl border-2 border-stone-100 bg-stone-50 p-4 mb-6">
                                            <p className="text-[11px] font-black text-stone-400 uppercase tracking-widest mb-2">Comes with</p>
                                            <div className="flex flex-wrap gap-2">
                                                {[...emgSides, ...(emgDrink ? [emgDrink] : [])].map(it => (
                                                    <span key={it!.id} className="flex items-center gap-1.5 bg-white border border-stone-100 rounded-lg px-2.5 py-1.5 text-sm font-bold text-stone-600">{it!.image && <img src={it!.image} alt="" className="w-5 h-5 rounded object-cover" />}{it!.name}</span>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Sides */}
                                    {!isEmergency && sides.length > 0 && (
                                        <>
                                            <p className="text-[11px] font-black text-brand-green uppercase tracking-widest mb-2.5">2. Pick 2 sides <span className="text-stone-300 normal-case tracking-normal">· {sidesPicked}/2</span></p>
                                            <div className="grid sm:grid-cols-3 gap-3 mb-6">
                                                {sides.map(s => {
                                                    const on = mealSelection.sideIds.includes(s.id);
                                                    const full = sidesPicked >= 2 && !on;
                                                    return (
                                                        <button key={s.id} disabled={full} onClick={() => handleUpdateSideQuantity(s.id, on ? -1 : 1)} className={`flex items-center justify-between gap-2 px-3.5 py-3 rounded-2xl border-2 transition-all ${on ? 'border-brand-green bg-emerald-50/50' : full ? 'border-stone-100 opacity-40' : 'border-stone-100 hover:border-stone-200'}`}>
                                                            <span className="flex items-center gap-2 min-w-0">{s.image && <img src={s.image} alt="" className="w-7 h-7 rounded-lg object-cover shrink-0" />}<span className="font-bold text-stone-700 text-sm truncate">{s.name}</span></span>
                                                            <span className={`w-5 h-5 rounded-full border-2 shrink-0 flex items-center justify-center text-[10px] ${on ? 'bg-brand-green border-brand-green text-white' : 'border-stone-300'}`}>{on ? '✓' : ''}</span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            {Array.from(new Set<string>(mealSelection.sideIds)).map(id => upgradeChipsFor(findItem(id)))}
                                        </>
                                    )}

                                    {/* Drink */}
                                    {!isEmergency && drinks.length > 0 && (
                                        <>
                                            <p className="text-[11px] font-black text-brand-green uppercase tracking-widest mb-2.5">3. Drink{drinkIncluded ? ' (included)' : ''}</p>
                                            <div className="grid sm:grid-cols-3 gap-3 mb-6">
                                                {drinks.map(dr => {
                                                    const on = mealSelection.drinkId === dr.id;
                                                    return (
                                                        <button key={dr.id} onClick={() => handleSelectDrink(dr.id)} className={`flex items-center justify-between gap-2 px-3.5 py-3 rounded-2xl border-2 transition-all ${on ? 'border-brand-green bg-emerald-50/50' : 'border-stone-100 hover:border-stone-200'}`}>
                                                            <span className="flex items-center gap-2 min-w-0">{dr.image && <img src={dr.image} alt="" className="w-7 h-7 rounded-lg object-cover shrink-0" />}<span className="font-bold text-stone-700 text-sm truncate">{dr.name}</span></span>
                                                            {on && <span className="text-[10px] font-black text-brand-green uppercase">{getPrice(dr) === 0 ? 'Included' : `$${getPrice(dr).toFixed(2)}`}</span>}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            {upgradeChipsFor(findItem(mealSelection.drinkId))}
                                        </>
                                    )}

                                    {/* Portion size + notes + total + Add to Cart live here under
                                        the drink, so the whole meal is built on the left. */}
                                    {(() => {
                                        const selEntree = findItem(mealSelection.entreeId);
                                        const sizeOffered = (p: PortionSize) => p === 'Regular' || !selEntree ? true : p === 'Junior' ? !!selEntree.juniorPrice : !!selEntree.superPrice;
                                        return (
                                            <>
                                                <p className="text-[11px] font-black text-brand-green uppercase tracking-widest mb-2.5 mt-2">4. Portion size</p>
                                                <div className="grid grid-cols-3 gap-2.5 mb-5 max-w-md">
                                                    {([
                                                        { id: 'Junior', pose: 'welcome', size: 34, tag: 'Small' },
                                                        { id: 'Regular', pose: 'eating', size: 46, tag: 'Just right' },
                                                        { id: 'Super', pose: 'strong', size: 58, tag: 'Big appetite' },
                                                    ] as const).map(p => {
                                                        const on = (mealSelection.portionSize || 'Regular') === p.id;
                                                        const offered = sizeOffered(p.id);
                                                        return (
                                                            <button key={p.id} disabled={!offered} onClick={() => setMealSelection(s => ({ ...s, portionSize: p.id }))} title={offered ? undefined : 'Not offered for this item'} className={`relative rounded-2xl border-2 p-3 flex flex-col items-center text-center transition-all ${on ? 'border-brand-green bg-emerald-50 ring-2 ring-emerald-100 -translate-y-0.5 shadow-md shadow-brand-green/10' : offered ? 'border-stone-100 bg-white hover:border-stone-200 hover:-translate-y-0.5' : 'border-stone-100 bg-stone-50 opacity-50 cursor-not-allowed'}`}>
                                                                {on && <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-brand-green text-white text-[9px] flex items-center justify-center z-10">✓</span>}
                                                                <span className="h-16 flex items-end justify-center mb-1"><Mascot pose={p.pose} size={p.size} bob={on} alt="" /></span>
                                                                <span className={`text-[11px] font-black uppercase tracking-wide ${on ? 'text-brand-green' : 'text-stone-600'}`}>{p.id}</span>
                                                                <span className="text-[9px] font-bold text-stone-400 leading-tight">{p.tag}</span>
                                                                {selEntree && offered && <span className={`text-[11px] font-black mt-1 ${on ? 'text-brand-green' : 'text-stone-500'}`}>${portionPrice(selEntree, p.id).toFixed(2)}</span>}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                                <p className="text-[11px] font-black text-brand-green uppercase tracking-widest mb-2.5">5. Special instructions <span className="text-stone-300 normal-case tracking-normal">· optional</span></p>
                                                <textarea value={mealSelection.notes || ''} onChange={e => setMealSelection(s => ({ ...s, notes: e.target.value }))} rows={2} placeholder="Allergies, preferences, or a note for the kitchen…" className="w-full bg-stone-50 border border-stone-200 rounded-2xl py-3 px-4 font-medium text-stone-700 text-sm outline-none focus:ring-2 focus:ring-brand-green resize-none mb-4" />
                                                <div className="flex items-center justify-between gap-3 bg-stone-50 rounded-2xl p-4 mt-2">
                                                    <div>
                                                        <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Meal total</p>
                                                        <p className="text-2xl font-black text-stone-800 font-display">{mealCovered ? 'Included' : `$${mealTotal.toFixed(2)}`}</p>
                                                    </div>
                                                    <button onClick={handleSaveOrder} disabled={!mealSelection.entreeId || blockedByAllergy} className="px-5 py-3.5 bg-brand-green text-white rounded-2xl font-black uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2">
                                                        {existingDayOrder ? 'Update Lunch' : <><span className="text-base leading-none">＋</span> Add to Cart</>}
                                                    </button>
                                                </div>
                                            </>
                                        );
                                    })()}

                                    {blockedByAllergy && <p className="text-[12px] font-bold text-rose-500 mt-2">⚠ This meal contains {mealConflicts.join(', ')} — blocked by strict allergy mode.</p>}
                                </>
                            )}
                        </div>

                        {/* RIGHT — a per-day "Day Summary" editor */}
                        {(
                          <div className="lg:sticky lg:top-4">
                            <div className="bg-white rounded-[2rem] border border-stone-100 shadow-sm p-6">
                                <h3 className="text-center text-sm font-black text-stone-800 uppercase tracking-widest mb-5">Order Summary</h3>
                                {pending.length === 0 ? (
                                    <div className="text-center py-6">
                                        <Mascot pose="menu" size={92} className="mx-auto mb-3" alt="" />
                                        <p className="font-black text-stone-700 text-sm">Your cart is empty</p>
                                        <p className="text-[12px] font-medium text-stone-400 mt-1">Build a lunch on the left and tap <b>Add to Cart</b> — it'll show up here.</p>
                                    </div>
                                ) : (() => {
                                    const couponDiscount = couponDiscountFor(pendingTotal);
                                    const discountedSubtotal = Math.max(0, pendingTotal - couponDiscount);
                                    const creditApplied = useCredits ? Math.min(user.creditBalance || 0, discountedSubtotal) : 0;
                                    const totalDue = Math.max(0, discountedSubtotal - creditApplied);
                                    return (
                                    <>
                                        {/* Cart items as small cards */}
                                        <div className="space-y-2 mb-4">
                                            {pending.map(o => {
                                                const od = new Date(o.date + 'T00:00:00');
                                                const child = students.find(s => s.id === o.studentId);
                                                const eimg = findItem(o.entreeId)?.image;
                                                return (
                                                    <div key={o.id} className="bg-white border border-stone-100 rounded-2xl p-3 shadow-sm">
                                                        <div className="flex items-start gap-3">
                                                            {/* Entrée photo is the focal point; the date sits as a small badge on it */}
                                                            <div className="relative w-16 h-16 rounded-2xl bg-stone-100 overflow-hidden shrink-0">
                                                                {eimg ? <img src={eimg} alt="" className="w-full h-full object-cover" /> : <span className="w-full h-full flex items-center justify-center text-2xl">🍱</span>}
                                                                <span className="absolute bottom-0 inset-x-0 bg-white/90 backdrop-blur-sm text-center py-0.5">
                                                                    <span className="text-[10px] font-black text-brand-red leading-none">{od.toLocaleDateString('en-US', { month: 'short' })} {od.getDate()}</span>
                                                                </span>
                                                            </div>
                                                            <div className="flex-1 min-w-0">
                                                                <div className="flex items-center gap-1.5 mb-1">
                                                                    {child && <span className="text-[9px] font-black uppercase bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full">{child.name?.split(' ')[0]}</span>}
                                                                    <span className="text-[9px] font-black uppercase bg-stone-100 text-stone-500 px-1.5 py-0.5 rounded-full">{portionShort(o.portionSize)}</span>
                                                                </div>
                                                                <p className="font-black text-stone-800 text-[12px] leading-snug">{o.entreeName || nameOf(o.entreeId)}{(() => { const u = itemOptionLabels(findItem(o.entreeId), (o.selectedOptions?.[o.entreeId]) || []); return u.length ? <span className="text-amber-600"> · {u.join(', ')}</span> : null; })()}</p>
                                                                <p className="font-black text-stone-700 text-sm mt-0.5">${(o.totalPrice || 0).toFixed(2)}</p>
                                                            </div>
                                                            {isOrderEditable(o.date) && (
                                                                <div className="flex flex-col gap-1 shrink-0">
                                                                    <button onClick={() => { setSelectedStudentId(o.studentId); setSelectedDay(new Date(o.date + 'T00:00:00')); }} className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-600 text-[9px] font-black uppercase tracking-wider transition-colors">Edit</button>
                                                                    <button onClick={() => onCancelOrder(o.id, false, true)} className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-brand-red hover:text-white text-brand-red text-[9px] font-black uppercase tracking-wider transition-colors">Remove</button>
                                                                </div>
                                                            )}
                                                        </div>
                                                        {(() => { const sc = renderSelectedChips(o, { textOnly: true }); return sc ? <div className="mt-2.5">{sc}</div> : null; })()}
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        {/* Wallet credit */}
                                        {(user.creditBalance || 0) > 0 && (
                                            <div className="flex items-center justify-between p-3 bg-emerald-50 rounded-2xl border border-emerald-100 mb-3">
                                                <div className="flex items-center gap-2.5">
                                                    <div className="w-9 h-9 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600 shrink-0">💎</div>
                                                    <div>
                                                        <p className="text-[9px] font-black text-emerald-600 uppercase tracking-widest leading-none">Wallet Credit</p>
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
                                        <div className="mb-4">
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
                                                        <input type="text" value={couponInput} onChange={e => { setCouponInput(e.target.value.toUpperCase()); setCouponError(''); }} onKeyDown={e => { if (e.key === 'Enter') handleApplyCoupon(pendingTotal); }} placeholder="Promo code" className="flex-1 min-w-0 px-3 py-2.5 rounded-xl border border-stone-200 bg-white text-stone-800 text-sm font-bold uppercase tracking-wide outline-none focus:border-orange-300 focus:ring-2 focus:ring-orange-100 transition-all placeholder:normal-case placeholder:tracking-normal placeholder:text-stone-400" />
                                                        <button onClick={() => handleApplyCoupon(pendingTotal)} disabled={couponChecking || !couponInput.trim()} className="shrink-0 px-4 py-2.5 bg-stone-800 text-white rounded-xl font-black uppercase text-[11px] tracking-widest hover:bg-stone-900 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">{couponChecking ? '…' : 'Apply'}</button>
                                                    </div>
                                                    {couponError && <p className="text-[11px] font-bold text-rose-500 mt-1.5 px-1">{couponError}</p>}
                                                </div>
                                            )}
                                        </div>

                                        {/* Breakdown */}
                                        <div className="space-y-2 text-sm border-t border-dashed border-stone-200 pt-4">
                                            <div className="flex justify-between text-stone-500 font-bold"><span>Subtotal ({pending.length})</span><span className="text-stone-800">${pendingTotal.toFixed(2)}</span></div>
                                            {couponDiscount > 0 && <div className="flex justify-between text-orange-600 font-bold"><span>Promo ({appliedCoupon?.code})</span><span>−${couponDiscount.toFixed(2)}</span></div>}
                                            {creditApplied > 0 && <div className="flex justify-between text-emerald-600 font-bold"><span>Wallet credit</span><span>−${creditApplied.toFixed(2)}</span></div>}
                                        </div>
                                        <div className="flex justify-between items-end pt-3 mt-3 border-t border-stone-100">
                                            <span className="text-[10px] text-stone-400 font-black uppercase tracking-widest">Total Due</span>
                                            <span className="text-3xl font-black text-stone-800 font-display leading-none">${totalDue.toFixed(2)}</span>
                                        </div>

                                        {/* Rewards nudge — points are earned at checkout (10/meal), even on
                                            membership-covered $0 meals. */}
                                        {(() => {
                                            const earns = pending.length * POINTS_PER_MEAL;
                                            if (earns <= 0) return null;
                                            const after = (user.points || 0) + earns;
                                            const toNextDollar = POINTS_PER_DOLLAR - (after % POINTS_PER_DOLLAR);
                                            // Members checking out covered meals still earn — clarify what points buy.
                                            const covered = totalDue <= 0 && pending.some(o => o.subscription);
                                            return (
                                                <div className="mt-4 rounded-2xl bg-amber-50 border border-amber-100 px-4 py-3">
                                                    <p className="text-[12px] font-black text-amber-700 leading-snug">⭐ {covered ? 'Covered — and still earns' : 'This order earns'} <b>+{earns} pts</b> — you'll have <b>{after}</b>.</p>
                                                    <p className="text-[11px] font-bold text-amber-600/80 mt-0.5">{covered ? 'Points become wallet credit for trays, upgrades & treats.' : (after >= POINTS_PER_DOLLAR ? `That's $${Math.floor(after / POINTS_PER_DOLLAR)} ready to redeem in Rewards.` : `Just ${toNextDollar} more pts for your first $1 reward.`)}</p>
                                                </div>
                                            );
                                        })()}

                                        <button onClick={handlePaymentProcessing} disabled={isProcessingPayment} className="w-full mt-5 py-4 bg-brand-green text-white rounded-2xl font-black uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors flex items-center justify-center gap-2 disabled:opacity-50">
                                            {isProcessingPayment && <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>}
                                            {isProcessingPayment ? 'Processing…' : (totalDue <= 0 ? 'Confirm Order' : `Confirm Order · $${totalDue.toFixed(2)}`)}
                                        </button>
                                        {paymentError && <p className="text-[11px] font-bold text-rose-500 text-center mt-2">{paymentError}</p>}
                                        <p className="text-[11px] font-medium text-stone-400 text-center mt-2">🔒 Secure checkout · edit free until 11:30 PM the night before</p>
                                    </>
                                    );
                                })()}
                            </div>
                          </div>
                        )}
                    </div>

                    {/* (v3 cart + checkout now live in the right-hand Order Summary panel.) */}

                    {/* Your Orders */}
                    {scheduled.length > 0 && (
                        <div className="bg-white rounded-[2rem] border border-stone-100 shadow-sm mt-5 overflow-hidden">
                            <div className="flex items-center justify-between px-5 py-3 border-b border-stone-50"><h3 className="font-black text-stone-800">Your Orders</h3><span className="text-[11px] font-bold text-stone-400">{scheduled.length} total</span></div>
                            <div className="divide-y divide-stone-50">
                                {scheduled.map(o => (
                                    <div key={o.id} className="flex items-center gap-3 px-5 py-3">
                                        <span className="font-bold text-stone-800 text-sm flex-1 min-w-0 truncate">{o.entreeName || nameOf(o.entreeId)}</span>
                                        <span className="text-[12px] text-stone-400 hidden sm:block">{dayName(o.date)}</span>
                                        <span className="text-[10px] font-black uppercase tracking-wide bg-emerald-50 text-emerald-600 px-2 py-0.5 rounded-full">scheduled</span>
                                        <span className="font-black text-stone-800 text-sm">${(o.totalPrice || 0).toFixed(2)}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            );
        })()}

    </div>
  );
};

export default ParentPortal;
