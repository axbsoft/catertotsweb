
import React, { useState, useRef, useEffect } from 'react';
import { auth, db } from '../lib/firebase';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, setPersistence, browserLocalPersistence, browserSessionPersistence, inMemoryPersistence } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { Role } from '../types';
import { getPendingReferrer, clearPendingReferrer } from '../services/referralService';
import { validateSchoolCode } from '../services/schoolService';
import { loadGoogleMaps, googleMapsConfigured } from '../lib/googleMaps';
import logo from '../src/assets/images/Webp.svg';

interface AuthPageProps {
  onLogin: () => void;
}

// A short list of the most-guessed passwords we always reject outright.
const COMMON_WEAK = new Set([
  'password', 'password1', '12345678', '123456789', '1234567890', '123456', 'qwerty',
  'qwerty123', '111111', '000000', 'abc123', 'letmein', 'iloveyou', 'admin', 'welcome',
  'monkey', 'dragon', 'football', 'baseball', 'sunshine', 'princess', 'catertots',
]);

// Returns a human-readable reason the password is too weak, or null if it's acceptable.
// Minimum bar: 8+ chars, at least one letter AND one number, and not a common password.
const passwordProblem = (pw: string): string | null => {
  if (pw.length < 8) return 'Use at least 8 characters.';
  if (!/[a-zA-Z]/.test(pw) || !/[0-9]/.test(pw)) return 'Include both letters and numbers.';
  if (COMMON_WEAK.has(pw.toLowerCase())) return 'That password is too common — pick something harder to guess.';
  return null;
};

// 0–4 strength score for the meter (length + character variety).
const passwordScore = (pw: string): number => {
  if (!pw) return 0;
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/[0-9]/.test(pw)) s++;
  if (/[^a-zA-Z0-9]/.test(pw)) s++;
  if (COMMON_WEAK.has(pw.toLowerCase())) return 1;
  return Math.min(s, 4);
};

const US_STATES: { code: string; name: string }[] = [
  { code: 'AL', name: 'Alabama' }, { code: 'AK', name: 'Alaska' }, { code: 'AZ', name: 'Arizona' },
  { code: 'AR', name: 'Arkansas' }, { code: 'CA', name: 'California' }, { code: 'CO', name: 'Colorado' },
  { code: 'CT', name: 'Connecticut' }, { code: 'DE', name: 'Delaware' }, { code: 'DC', name: 'District of Columbia' },
  { code: 'FL', name: 'Florida' }, { code: 'GA', name: 'Georgia' }, { code: 'HI', name: 'Hawaii' },
  { code: 'ID', name: 'Idaho' }, { code: 'IL', name: 'Illinois' }, { code: 'IN', name: 'Indiana' },
  { code: 'IA', name: 'Iowa' }, { code: 'KS', name: 'Kansas' }, { code: 'KY', name: 'Kentucky' },
  { code: 'LA', name: 'Louisiana' }, { code: 'ME', name: 'Maine' }, { code: 'MD', name: 'Maryland' },
  { code: 'MA', name: 'Massachusetts' }, { code: 'MI', name: 'Michigan' }, { code: 'MN', name: 'Minnesota' },
  { code: 'MS', name: 'Mississippi' }, { code: 'MO', name: 'Missouri' }, { code: 'MT', name: 'Montana' },
  { code: 'NE', name: 'Nebraska' }, { code: 'NV', name: 'Nevada' }, { code: 'NH', name: 'New Hampshire' },
  { code: 'NJ', name: 'New Jersey' }, { code: 'NM', name: 'New Mexico' }, { code: 'NY', name: 'New York' },
  { code: 'NC', name: 'North Carolina' }, { code: 'ND', name: 'North Dakota' }, { code: 'OH', name: 'Ohio' },
  { code: 'OK', name: 'Oklahoma' }, { code: 'OR', name: 'Oregon' }, { code: 'PA', name: 'Pennsylvania' },
  { code: 'RI', name: 'Rhode Island' }, { code: 'SC', name: 'South Carolina' }, { code: 'SD', name: 'South Dakota' },
  { code: 'TN', name: 'Tennessee' }, { code: 'TX', name: 'Texas' }, { code: 'UT', name: 'Utah' },
  { code: 'VT', name: 'Vermont' }, { code: 'VA', name: 'Virginia' }, { code: 'WA', name: 'Washington' },
  { code: 'WV', name: 'West Virginia' }, { code: 'WI', name: 'Wisconsin' }, { code: 'WY', name: 'Wyoming' },
];

type AuthView = 'LOGIN' | 'SIGNUP';
type SignupType = 'PARENT' | 'SCHOOL';

const AuthPage: React.FC<AuthPageProps> = ({ onLogin }) => {
  const [view, setView] = useState<AuthView>('LOGIN');
  const [signupType, setSignupType] = useState<SignupType>('PARENT');

  // Form State — "remember login" persists the choice + pre-fills the email next visit.
  const [email, setEmail] = useState(() => { try { return localStorage.getItem('ct_remember_email') || ''; } catch { return ''; } });
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(() => { try { return localStorage.getItem('ct_remember') !== '0'; } catch { return true; } });

  // New Fields for Signup
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [zip, setZip] = useState('');
  const [schoolCode, setSchoolCode] = useState(''); // Parent: their child's school code
  const [confirmPassword, setConfirmPassword] = useState('');
  const [schoolName, setSchoolName] = useState(''); // School Only

  // Referral (from an invite link): who invited them, and their name for the banner.
  const [referredBy, setReferredBy] = useState<string | null>(null);
  const [inviterName, setInviterName] = useState('');

  // Live school-code validation (parents).
  const [schoolCodeStatus, setSchoolCodeStatus] = useState<'idle' | 'checking' | 'valid' | 'invalid' | 'unavailable'>('idle');
  const [resolvedSchoolName, setResolvedSchoolName] = useState('');
  const [resolvedSchoolDiet, setResolvedSchoolDiet] = useState<string[]>([]);

  useEffect(() => {
    if (view !== 'SIGNUP' || signupType !== 'PARENT') { setSchoolCodeStatus('idle'); return; }
    const code = schoolCode.trim();
    if (code.length < 3) { setSchoolCodeStatus('idle'); setResolvedSchoolName(''); return; }
    let cancelled = false;
    setSchoolCodeStatus('checking');
    const t = setTimeout(async () => {
      const r = await validateSchoolCode(code);
      if (cancelled) return;
      if (!r.configured) { setSchoolCodeStatus('unavailable'); setResolvedSchoolName(''); setResolvedSchoolDiet([]); }
      else if (r.valid) { setSchoolCodeStatus('valid'); setResolvedSchoolName(r.schoolName || ''); setResolvedSchoolDiet(r.dietaryCertifications || []); }
      else { setSchoolCodeStatus('invalid'); setResolvedSchoolName(''); }
    }, 450);
    return () => { cancelled = true; clearTimeout(t); };
  }, [schoolCode, signupType, view]);

  // School-name-first signup: search our schools; reveal the code when matched, or
  // offer the waitlist when the school isn't onboarded yet.
  const [schoolQuery, setSchoolQuery] = useState('');
  const [schoolResults, setSchoolResults] = useState<{ id: string; name: string; city?: string | null; state?: string | null }[]>([]);
  const [schoolSearching, setSchoolSearching] = useState(false);
  const [selectedSchool, setSelectedSchool] = useState<{ id: string; name: string } | null>(null);
  const [reqSchoolCity, setReqSchoolCity] = useState('');
  const [reqSchoolWebsite, setReqSchoolWebsite] = useState('');
  const [reqBusy, setReqBusy] = useState(false);
  const [reqError, setReqError] = useState('');
  const [reqDone, setReqDone] = useState<{ school: string; waiting: number } | null>(null);

  useEffect(() => {
    if (view !== 'SIGNUP' || signupType !== 'PARENT') return;
    const q = schoolQuery.trim();
    if (selectedSchool && selectedSchool.name === q) { setSchoolResults([]); setSchoolSearching(false); return; }
    if (q.length < 2) { setSchoolResults([]); setSchoolSearching(false); return; }
    let cancelled = false;
    setSchoolSearching(true);
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/schools/search?q=${encodeURIComponent(q)}`);
        const d = await r.json();
        if (!cancelled) { setSchoolResults(Array.isArray(d.results) ? d.results : []); setSchoolSearching(false); }
      } catch { if (!cancelled) { setSchoolResults([]); setSchoolSearching(false); } }
    }, 350);
    return () => { cancelled = true; clearTimeout(t); };
  }, [schoolQuery, signupType, view, selectedSchool]);

  const handleWaitlistRequest = async () => {
    setReqError('');
    if (!firstName.trim() || !lastName.trim()) { setReqError('Please enter your first and last name.'); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { setReqError('Please enter a valid email.'); return; }
    const school = (schoolQuery || '').trim();
    if (!school) { setReqError("Please enter your school's name."); return; }
    setReqBusy(true);
    try {
      const r = await fetch('/api/schools/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parentName: `${firstName} ${lastName}`.trim(), parentEmail: email.trim(), parentPhone: phone, schoolName: school, schoolCity: reqSchoolCity, schoolWebsite: reqSchoolWebsite }),
      });
      const d = await r.json();
      if (!r.ok) setReqError(d?.error || 'Could not submit. Please try again.');
      else setReqDone({ school, waiting: Number(d?.waiting) || 1 });
    } catch { setReqError('Could not submit. Please try again.'); }
    setReqBusy(false);
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = getPendingReferrer() || params.get('ref');
    if (ref) {
      setReferredBy(ref);
      setView('SIGNUP');
      setSignupType('PARENT'); // referrals are parents-only
      const from = params.get('from');
      if (from) setInviterName(from);
    } else if (params.get('school_invite')) {
      // Admin-shared school onboarding link (or the /for-schools "Get started" CTA).
      setView('SIGNUP');
      setSignupType('SCHOOL');
      const sn = params.get('school');
      if (sn) setSchoolName(sn);
    } else if (params.get('signup')) {
      // Waitlist "finish signing up" link → open the parent signup.
      setView('SIGNUP');
      setSignupType('PARENT');
    }
    const sc = params.get('staff');
    if (sc) setStaffCode(sc);
    const inv = params.get('invite');
    if (inv) setInviteToken(inv);
  }, []);

  // Personal team-invite mode (?invite=<token> link — email + role fixed by the invite).
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [inviteInfo, setInviteInfo] = useState<{ email: string; roleLabel: string; invitedByName: string } | null>(null);
  const [inviteError, setInviteError] = useState('');
  useEffect(() => {
    if (!inviteToken) return;
    (async () => {
      try {
        const r = await fetch('/api/team/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'info', token: inviteToken }) });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d.ok) setInviteInfo({ email: d.email, roleLabel: d.roleLabel, invitedByName: d.invitedByName });
        else setInviteError(d.error || 'This invite link is no longer valid.');
      } catch { setInviteError('Could not check the invite — try again.'); }
    })();
  }, [inviteToken]);
  const handleInviteAccept = async (e: React.FormEvent) => {
    e.preventDefault(); setError(''); setLoading(true);
    try {
      if (password !== confirmPassword) throw new Error('Passwords do not match!');
      const pwIssue = passwordProblem(password); if (pwIssue) throw new Error(pwIssue);
      const name = `${firstName} ${lastName}`.trim();
      if (!name) throw new Error('Please enter your name.');
      const resp = await fetch('/api/team/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'accept', token: inviteToken, name, password }) });
      const d = await resp.json().catch(() => ({}));
      if (!(resp.ok && d.ok)) throw new Error(d.error || 'Could not create the account.');
      const isIframe = window.self !== window.top;
      await setPersistence(auth, isIframe ? inMemoryPersistence : browserLocalPersistence);
      await signInWithEmailAndPassword(auth, inviteInfo!.email, password);
    } catch (err: any) {
      setError(err.message || 'Could not create the account.');
    } finally { setLoading(false); }
  };

  // Hidden team-signup mode (carried in a private ?staff=<code> link).
  const [staffCode, setStaffCode] = useState<string | null>(null);
  const [staffRole, setStaffRole] = useState<'STAFF' | 'DRIVER'>('STAFF');
  const handleStaffSignup = async (e: React.FormEvent) => {
    e.preventDefault(); setError(''); setNotice(''); setLoading(true);
    try {
      if (password !== confirmPassword) throw new Error('Passwords do not match!');
      const pwIssue = passwordProblem(password); if (pwIssue) throw new Error(pwIssue);
      const name = `${firstName} ${lastName}`.trim();
      if (!name) throw new Error('Please enter your name.');
      const resp = await fetch('/api/auth/staff-signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: staffCode, name, email: email.trim(), password, role: staffRole }) });
      const d = await resp.json().catch(() => ({}));
      if (d.configured === false) throw new Error(d.error || 'Team signup isn’t enabled yet.');
      if (!(resp.ok && d.ok)) throw new Error(d.error || 'Could not create the account.');
      const isIframe = window.self !== window.top;
      await setPersistence(auth, isIframe ? inMemoryPersistence : browserLocalPersistence);
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err: any) {
      setError(err.message || 'Could not create the account.');
    } finally { setLoading(false); }
  };

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  // Address Autocomplete Refs
  const addressInputRef = useRef<HTMLInputElement>(null);
  const autocompleteInstance = useRef<any>(null);

  useEffect(() => {
    if (view !== 'SIGNUP') return;

    const initAutocomplete = () => {
        if (addressInputRef.current && (window as any).google && !autocompleteInstance.current) {
            try {
                const autocomplete = new (window as any).google.maps.places.Autocomplete(addressInputRef.current, {
                    types: ['address'],
                    fields: ['formatted_address', 'address_components'],
                    componentRestrictions: { country: 'us' }
                });

                autocompleteInstance.current = autocomplete;

                const listener = autocomplete.addListener('place_changed', () => {
                    const place = autocomplete.getPlace();
                    if (!place) return;
                    const comp = place.address_components || [];
                    const get = (type: string) => comp.find((c: any) => (c.types || []).includes(type));
                    const street = `${get('street_number')?.long_name || ''} ${get('route')?.long_name || ''}`.trim();
                    setAddress(street || place.formatted_address || '');
                    setCity(get('locality')?.long_name || get('sublocality')?.long_name || get('postal_town')?.long_name || '');
                    setStateRegion(get('administrative_area_level_1')?.short_name || '');
                    setZip(get('postal_code')?.long_name || '');
                });

                return () => {
                    if ((window as any).google && (window as any).google.maps.event && listener) {
                        (window as any).google.maps.event.removeListener(listener);
                    }
                };
            } catch (error) {
                console.error("Error initializing Google Autocomplete");
            }
        }
    };

    let cancelled = false;
    if (googleMapsConfigured()) {
        loadGoogleMaps().then(() => { if (!cancelled) initAutocomplete(); }).catch(() => { /* address autocomplete is optional */ });
    }

    return () => {
        cancelled = true;
        if(autocompleteInstance.current) {
             if ((window as any).google) {
                try {
                    (window as any).google.maps.event.clearInstanceListeners(autocompleteInstance.current);
                } catch(e) { /* ignore cleanup errors */ }
             }
             autocompleteInstance.current = null;
        }
    };
  }, [view]);

  const handleForgotPassword = async () => {
    if (!email) {
      setError("Enter your email above first, then tap Forgot.");
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email);
      setError('');
      setNotice(`Password reset link sent to ${email}. Check your inbox (and spam).`);
    } catch (err: any) {
      setError(err?.message || "Could not send reset email. Check the address and try again.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // School-not-found path: capture a waitlist request instead of creating an account.
    const noMatch = signupType === 'PARENT' && !selectedSchool && schoolQuery.trim().length >= 2 && !schoolSearching && schoolResults.length === 0;
    if (view === 'SIGNUP' && noMatch) { await handleWaitlistRequest(); return; }
    setError('');
    setNotice('');
    setLoading(true);

    try {
        const isIframe = window.self !== window.top;
        const persistenceType = isIframe ? inMemoryPersistence : (rememberMe ? browserLocalPersistence : browserSessionPersistence);
        // Remember the choice + the email so next visit reflects it.
        try {
            localStorage.setItem('ct_remember', rememberMe ? '1' : '0');
            if (rememberMe) localStorage.setItem('ct_remember_email', email.trim());
            else localStorage.removeItem('ct_remember_email');
        } catch { /* ignore */ }

        if (view === 'LOGIN') {
            await setPersistence(auth, persistenceType);
            await signInWithEmailAndPassword(auth, email, password);
        } else {
            if (password !== confirmPassword) {
                throw new Error("Passwords do not match!");
            }
            const pwIssue = passwordProblem(password);
            if (pwIssue) {
                throw new Error(pwIssue);
            }
            if (phone.length !== 10) {
                throw new Error("Please enter a valid 10-digit phone number.");
            }
            if (signupType === 'PARENT' && zip.length !== 5) {
                throw new Error("Please enter a valid 5-digit ZIP code.");
            }
            // Parents must find & select their school (or request it via the waitlist).
            if (signupType === 'PARENT' && !selectedSchool) {
                throw new Error("Search for your school and pick it from the list — or request it if it's not there yet.");
            }

            // Parents: verify the school code against real schools before creating the
            // account. If the server can't validate (not configured), let signup through.
            let resolvedSchool = '';
            if (signupType === 'PARENT' && schoolCode.trim()) {
                const check = await validateSchoolCode(schoolCode.trim());
                if (check.configured && !check.valid) {
                    throw new Error("We don't recognize that school code. Please double-check it with your school.");
                }
                if (check.valid && check.schoolName) resolvedSchool = check.schoolName;
            }

            await setPersistence(auth, persistenceType);
            const userCredential = await createUserWithEmailAndPassword(auth, email, password);
            const user = userCredential.user;

            const role = Role.PARENT;

            const userProfile = {
                id: user.uid,
                email: email,
                name: `${firstName} ${lastName}`.trim(),
                phone: phone,
                address: address,
                role: role,
                requestedRole: signupType === 'SCHOOL' ? 'SCHOOL_ADMIN' : 'PARENT',
                schoolName: signupType === 'SCHOOL' ? schoolName : (resolvedSchool || null),
                students: [],
                creditBalance: 0,
                createdAt: new Date().toISOString(),
                // Parents: structured address + the school code they belong to, so junk
                // accounts (no real school) are easy to spot/filter.
                ...(signupType === 'PARENT' ? {
                    city,
                    state: stateRegion,
                    zip,
                    schoolCode: schoolCode.trim().toUpperCase(),
                    // Referral is parents-only; record who invited them (reward pays on first order).
                    ...(referredBy ? { referredBy } : {}),
                } : {}),
            };

            await setDoc(doc(db, "users", user.uid), userProfile);
            clearPendingReferrer();
            // Fire-and-forget: push the new contact to any configured webhooks (email/CRM
            // tools) in near real time. The nightly reconciler catches it if this misses.
            try {
                const t = await user.getIdToken();
                void fetch('/api/contacts/new', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }, body: JSON.stringify({ uid: user.uid }) });
            } catch { /* non-blocking */ }
        }
    } catch (err: any) {
        const safeMessage = err.message || "An unknown error occurred";
        console.error("Auth Error:", safeMessage);

        let msg = "An error occurred.";
        if (err.code === 'auth/email-already-in-use') msg = "Email already in use.";
        if (err.code === 'auth/invalid-credential') msg = "Invalid email or password.";
        if (err.code === 'auth/weak-password') msg = "Use at least 8 characters with letters and numbers.";
        if (err.code === 'permission-denied') msg = "Security Error: Account creation rejected.";
        if (err.code === 'auth/network-request-failed' && window.self !== window.top) {
            msg = "Login blocked by browser inside preview. Please click 'Open in New Tab' (top right) to log in.";
        } else if (err.message) {
            msg = err.message;
        }
        setError(msg);
        setLoading(false);
    }
  };

  const handleSwitchView = () => {
      setView(view === 'LOGIN' ? 'SIGNUP' : 'LOGIN');
      setSignupType('PARENT');
      setError('');
      if (view === 'LOGIN') {
          setFirstName('');
          setLastName('');
          setPhone('');
          setAddress('');
          setConfirmPassword('');
      }
      autocompleteInstance.current = null;
  };

  const inputClass = "w-full bg-stone-50 border border-stone-200 rounded-2xl py-3.5 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-brand-green focus:border-brand-green outline-none text-sm placeholder:text-stone-400 transition-all";

  // Personal team invite (?invite=<token>). Email + role come from the invite itself.
  if (inviteToken) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-brand-cream p-5">
        <div className="w-full max-w-md animate-in fade-in slide-in-from-bottom-4 duration-500">
          <div className="flex flex-col items-center mb-6">
            <img src={logo} alt="CaterTots" className="h-16 w-auto max-w-[240px] object-contain" referrerPolicy="no-referrer" />
            <h1 className="text-2xl font-black text-stone-800 font-display mt-4">Join the team</h1>
            {inviteInfo && <p className="text-sm font-medium text-stone-500 text-center">{inviteInfo.invitedByName ? `${inviteInfo.invitedByName} invited you` : "You've been invited"} to CaterTots as <b>{inviteInfo.roleLabel}</b>.</p>}
          </div>
          <div className="bg-white rounded-[2rem] shadow-xl border border-stone-100 p-6 sm:p-8">
            {inviteError ? (
              <div className="text-center">
                <p className="bg-rose-50 text-rose-600 p-3.5 rounded-2xl text-sm font-bold border border-rose-200">{inviteError}</p>
                <button onClick={() => setInviteToken(null)} className="text-xs font-bold text-stone-400 hover:text-stone-600 mt-4">← Back to sign in</button>
              </div>
            ) : !inviteInfo ? (
              <p className="text-center text-sm font-bold text-stone-400 py-6">Checking your invite…</p>
            ) : (
              <>
                {error && <div className="bg-rose-50 text-rose-600 p-3.5 rounded-2xl text-sm font-bold text-center mb-4 border border-rose-200">{error}</div>}
                <div className="bg-stone-50 border border-stone-200 rounded-2xl py-3 px-4 mb-4 text-sm font-bold text-stone-500">{inviteInfo.email}</div>
                <form onSubmit={handleInviteAccept} className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <input required value={firstName} onChange={e => setFirstName(e.target.value)} placeholder="First Name" className={inputClass} />
                    <input required value={lastName} onChange={e => setLastName(e.target.value)} placeholder="Last Name" className={inputClass} />
                  </div>
                  <input required type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password (8+ with letters & numbers)" className={inputClass} />
                  <input required type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Confirm password" className={inputClass} />
                  <button type="submit" disabled={loading} className="w-full py-4 bg-brand-green text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors shadow-lg shadow-brand-green/20 disabled:opacity-50">{loading ? 'Creating…' : 'Accept invite & join'}</button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Hidden team signup (private link). Kept entirely separate from the parent/school flow.
  if (staffCode) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-brand-cream p-5">
        <div className="w-full max-w-md animate-in fade-in slide-in-from-bottom-4 duration-500">
          <div className="flex flex-col items-center mb-6">
            <img src={logo} alt="CaterTots" className="h-16 w-auto max-w-[240px] object-contain" referrerPolicy="no-referrer" />
            <h1 className="text-2xl font-black text-stone-800 font-display mt-4">Team sign up</h1>
            <p className="text-sm font-medium text-stone-500">For CaterTots kitchen staff &amp; drivers.</p>
          </div>
          <div className="bg-white rounded-[2rem] shadow-xl border border-stone-100 p-6 sm:p-8">
            {error && <div className="bg-rose-50 text-rose-600 p-3.5 rounded-2xl text-sm font-bold text-center mb-4 border border-rose-200">{error}</div>}
            <div className="flex bg-stone-100 p-1 rounded-2xl mb-5">
              <button type="button" onClick={() => setStaffRole('STAFF')} className={`flex-1 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${staffRole === 'STAFF' ? 'bg-white shadow text-teal-700' : 'text-stone-400'}`}>🍳 Kitchen</button>
              <button type="button" onClick={() => setStaffRole('DRIVER')} className={`flex-1 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${staffRole === 'DRIVER' ? 'bg-white shadow text-sky-700' : 'text-stone-400'}`}>🚚 Driver</button>
            </div>
            <form onSubmit={handleStaffSignup} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <input required value={firstName} onChange={e => setFirstName(e.target.value)} placeholder="First Name" className={inputClass} />
                <input required value={lastName} onChange={e => setLastName(e.target.value)} placeholder="Last Name" className={inputClass} />
              </div>
              <input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email" className={inputClass} />
              <input required type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password (8+ with letters & numbers)" className={inputClass} />
              <input required type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Confirm password" className={inputClass} />
              <button type="submit" disabled={loading} className="w-full py-4 bg-brand-green text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors shadow-lg shadow-brand-green/20 disabled:opacity-50">{loading ? 'Creating…' : 'Create team account'}</button>
            </form>
            <button onClick={() => setStaffCode(null)} className="w-full text-center text-xs font-bold text-stone-400 hover:text-stone-600 mt-4">← Back to normal sign in</button>
          </div>
        </div>
      </div>
    );
  }

  // School not in our system (parent typed a name we don't have) → waitlist mode.
  const schoolNoMatch = view === 'SIGNUP' && signupType === 'PARENT' && !selectedSchool && schoolQuery.trim().length >= 2 && !schoolSearching && schoolResults.length === 0;

  // Shared password fields + strength meter (used by school signup and a matched parent).
  const passwordFields = (
    <>
      <div className="grid grid-cols-2 gap-3">
        <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className={inputClass} />
        <input required type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Confirm" className={inputClass} />
      </div>
      {password && (() => {
        const score = passwordScore(password);
        const labels = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'];
        const colors = ['bg-rose-500', 'bg-rose-500', 'bg-amber-500', 'bg-lime-500', 'bg-brand-green'];
        const issue = passwordProblem(password);
        return (
          <div className="ml-1">
            <div className="flex gap-1 mb-1">
              {[0, 1, 2, 3].map(i => <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${i < score ? colors[score] : 'bg-stone-200'}`} />)}
            </div>
            <p className={`text-[11px] font-bold ${issue ? 'text-stone-400' : 'text-brand-green'}`}>{issue || `${labels[score]} password ✓`}</p>
          </div>
        );
      })()}
      {confirmPassword && password !== confirmPassword && (
        <p className="text-[11px] font-bold text-rose-500 ml-1">Passwords don’t match.</p>
      )}
    </>
  );

  return (
    <div className="min-h-screen flex bg-brand-cream">
      {/* Left Side - Brand visual (desktop only) */}
      <div className="hidden lg:flex w-1/2 bg-gradient-to-br from-brand-green to-brand-greenDark relative overflow-hidden items-center justify-center">
        <div className="absolute -top-16 -left-16 w-72 h-72 rounded-full bg-brand-lime/20 blur-2xl"></div>
        <div className="absolute -bottom-20 -right-10 w-80 h-80 rounded-full bg-brand-red/20 blur-2xl"></div>

        <div className="relative z-10 text-white p-12 max-w-xl">
            <div className="bg-white rounded-[2rem] p-6 w-fit shadow-xl mb-8">
              <img src={logo} alt="CaterTots" className="h-24 w-auto max-w-[300px] object-contain" referrerPolicy="no-referrer" />
            </div>
            <h1 className="text-5xl font-black tracking-tighter mb-6 leading-[1.05] font-display">
                {view === 'LOGIN' ? 'Welcome back!' : 'Lunch, sorted.'}
            </h1>
            <p className="text-lg font-medium opacity-90 leading-relaxed">
                Healthy, kid-approved school lunches with easy ordering, dietary safety, and lunch on autopilot. 🍎
            </p>
        </div>
      </div>

      {/* Right Side - Forms */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-5 sm:p-8 lg:p-12">
        <div className="w-full max-w-md animate-in fade-in slide-in-from-bottom-4 duration-500">

            {/* Mobile logo */}
            <div className="lg:hidden flex flex-col items-center mb-6">
              <img src={logo} alt="CaterTots" className="h-16 w-auto max-w-[240px] object-contain" referrerPolicy="no-referrer" />
            </div>

            <div className="text-center mb-6">
                <h2 className="text-3xl font-black text-brand-greenDark tracking-tighter mb-1 font-display">
                    {view === 'LOGIN' ? 'Sign In' : 'Create Account'}
                </h2>
                <p className="text-stone-500 text-sm font-medium">
                    {view === 'LOGIN'
                        ? 'Access your dashboard to manage lunches.'
                        : 'Join the CaterTots community today.'}
                </p>
            </div>

            {error && (
                <div className="bg-rose-50 text-brand-red p-3.5 rounded-2xl text-sm font-bold text-center mb-4 border border-rose-200">
                    {error}
                </div>
            )}

            {notice && (
                <div className="bg-emerald-50 text-emerald-700 p-3.5 rounded-2xl text-sm font-bold text-center mb-4 border border-emerald-200">
                    {notice}
                </div>
            )}

            {view === 'SIGNUP' && referredBy && (
                <div className="bg-gradient-to-r from-brand-green to-emerald-500 text-white rounded-2xl p-4 mb-5 text-center shadow-lg shadow-brand-green/20">
                    <div className="text-2xl mb-1">🎁</div>
                    <p className="font-black text-sm leading-tight">{inviterName ? `${inviterName} invited you to CaterTots!` : 'You’ve been invited to CaterTots!'}</p>
                    <p className="text-xs font-bold opacity-95 mt-1">Create your account and enjoy <b>$5 off</b> your first order. 🍎</p>
                </div>
            )}

            {view === 'SIGNUP' && !referredBy && (
                <div className="flex bg-stone-100 p-1 rounded-2xl mb-6">
                    <button
                        onClick={() => setSignupType('PARENT')}
                        className={`flex-1 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${signupType === 'PARENT' ? 'bg-white shadow text-brand-greenDark' : 'text-stone-400 hover:text-stone-600'}`}
                    >
                        For Parents
                    </button>
                    <button
                        onClick={() => setSignupType('SCHOOL')}
                        className={`flex-1 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${signupType === 'SCHOOL' ? 'bg-white shadow text-brand-greenDark' : 'text-stone-400 hover:text-stone-600'}`}
                    >
                        For Schools
                    </button>
                </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
                {view === 'SIGNUP' && reqDone ? (
                    <div className="animate-in fade-in slide-in-from-top-2 duration-300 text-center py-4">
                        <div className="text-4xl mb-2">🎒</div>
                        <h3 className="text-xl font-black text-stone-800 font-display">You're on the list!</h3>
                        <p className="text-sm font-medium text-stone-500 mt-2">We'll reach out to <b>{reqDone.school}</b> to bring CaterTots to your school. The moment it's set up, we'll email you to finish signing up.</p>
                        {reqDone.waiting > 1 && <p className="text-[12px] font-bold text-brand-green mt-3">🙌 {reqDone.waiting} families from your school are waiting too.</p>}
                        <button type="button" onClick={() => { setReqDone(null); setSchoolQuery(''); }} className="mt-5 text-brand-green hover:text-brand-greenDark font-black text-sm">← Back to sign up</button>
                    </div>
                ) : view === 'SIGNUP' ? (
                    <div className="animate-in fade-in slide-in-from-top-2 duration-300 space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                            <input required value={firstName} onChange={e => setFirstName(e.target.value)} type="text" placeholder="First Name" className={inputClass} />
                            <input required value={lastName} onChange={e => setLastName(e.target.value)} type="text" placeholder="Last Name" className={inputClass} />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div className={signupType === 'PARENT' ? "col-span-2" : ""}>
                                <input required value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} type="tel" inputMode="numeric" placeholder="Phone (10 digits)" className={inputClass} />
                            </div>
                            {signupType === 'SCHOOL' && (
                                <input required type="text" value={schoolName} onChange={e => setSchoolName(e.target.value)} placeholder="School Name" className={inputClass} />
                            )}
                        </div>

                        <input
                            ref={addressInputRef}
                            required
                            value={address}
                            onChange={e => setAddress(e.target.value)}
                            type="text"
                            autoComplete="off"
                            id="google-address-input"
                            name="google-address-input"
                            placeholder="Street address..."
                            className={inputClass}
                        />

                        {signupType === 'PARENT' && (
                            <>
                                <div className="grid grid-cols-6 gap-3">
                                    <input required value={city} onChange={e => setCity(e.target.value)} type="text" placeholder="City" className={`${inputClass} col-span-3`} />
                                    <select required value={stateRegion} onChange={e => setStateRegion(e.target.value)} className={`${inputClass} col-span-2 ${stateRegion ? '' : 'text-stone-400'}`}>
                                        <option value="">State</option>
                                        {US_STATES.map(s => <option key={s.code} value={s.code} className="text-stone-800">{s.name}</option>)}
                                    </select>
                                    <input required value={zip} onChange={e => setZip(e.target.value.replace(/\D/g, '').slice(0, 5))} type="text" inputMode="numeric" placeholder="ZIP" className={`${inputClass} col-span-1`} />
                                </div>

                                {/* Email — sits above the school name */}
                                <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email Address" className={inputClass} />

                                {/* School name — matched reveals code + password; no match opens the waitlist */}
                                <div className="relative">
                                    <input
                                        required
                                        value={schoolQuery}
                                        onChange={e => { setSchoolQuery(e.target.value); if (selectedSchool) { setSelectedSchool(null); setSchoolCode(''); } }}
                                        type="text"
                                        placeholder="Your child's school name"
                                        autoComplete="off"
                                        className={inputClass}
                                    />
                                    {!selectedSchool && (schoolSearching || schoolResults.length > 0) && schoolQuery.trim().length >= 2 && (
                                        <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-stone-200 rounded-xl shadow-lg overflow-hidden">
                                            {schoolSearching && schoolResults.length === 0 ? (
                                                <p className="px-4 py-3 text-sm font-medium text-stone-400">Searching…</p>
                                            ) : schoolResults.map(s => (
                                                <button key={s.id} type="button" onClick={() => { setSelectedSchool({ id: s.id, name: s.name }); setSchoolQuery(s.name); setSchoolResults([]); }} className="w-full text-left px-4 py-2.5 hover:bg-stone-50 transition-colors">
                                                    <span className="block text-sm font-bold text-stone-800">{s.name}</span>
                                                    {(s.city || s.state) && <span className="block text-[11px] font-medium text-stone-400">{[s.city, s.state].filter(Boolean).join(', ')}</span>}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {/* Matched school → access code + password */}
                                {selectedSchool && (
                                    <div className="animate-in fade-in slide-in-from-top-1 space-y-3">
                                        <div>
                                            <p className="text-[12px] font-bold text-emerald-600 mb-1.5 ml-1">✓ Found {selectedSchool.name} — enter the access code to join.</p>
                                            <input required value={schoolCode} onChange={e => setSchoolCode(e.target.value.toUpperCase())} type="text" placeholder="School access code (ask your school)" className={inputClass} />
                                            {schoolCode.trim().length >= 3 && (
                                                <p className={`text-[11px] font-bold mt-1.5 ml-1 ${schoolCodeStatus === 'valid' ? 'text-emerald-600' : schoolCodeStatus === 'invalid' ? 'text-brand-red' : 'text-stone-400'}`}>
                                                    {schoolCodeStatus === 'checking' && 'Checking access code…'}
                                                    {schoolCodeStatus === 'valid' && `✓ Verified — ${resolvedSchoolName}`}
                                                    {schoolCodeStatus === 'invalid' && "✗ We don't recognize that code — check with your school."}
                                                    {schoolCodeStatus === 'unavailable' && "We'll confirm your school after you join."}
                                                </p>
                                            )}
                                            {schoolCodeStatus === 'valid' && resolvedSchoolDiet.length > 0 && (
                                                <p className="text-[11px] font-black mt-1 ml-1 text-emerald-700">🛡️ Every meal is Certified {resolvedSchoolDiet.join(' & ')}</p>
                                            )}
                                        </div>
                                        {passwordFields}
                                    </div>
                                )}

                                {/* School not in our system → waitlist */}
                                {schoolNoMatch && (
                                    <div className="animate-in fade-in slide-in-from-top-1 space-y-3">
                                        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5">
                                            <p className="text-[12px] font-bold text-amber-800 leading-snug">Let us reach out to <b>{schoolQuery.trim()}</b> 🙌 — add a couple of details and we'll work on bringing CaterTots to your school.</p>
                                        </div>
                                        <input value={reqSchoolCity} onChange={e => setReqSchoolCity(e.target.value)} type="text" placeholder="School city" className={inputClass} />
                                        <input value={reqSchoolWebsite} onChange={e => setReqSchoolWebsite(e.target.value)} type="url" placeholder="School website (optional)" className={inputClass} />
                                        {reqError && <p className="text-[12px] font-bold text-rose-500 ml-1">{reqError}</p>}
                                    </div>
                                )}
                            </>
                        )}

                        {signupType === 'SCHOOL' && (
                            <>
                                <p className="text-[11px] font-bold text-stone-500 bg-stone-50 border border-stone-200 rounded-xl px-3 py-2.5 leading-snug">
                                    🏫 School accounts are reviewed before activation — we’ll confirm your details and set up your menu &amp; access code, then email you when you’re live.
                                </p>
                                <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email Address" className={inputClass} />
                                {passwordFields}
                            </>
                        )}
                    </div>
                ) : (
                    <div className="space-y-4 pt-1">
                        <div>
                            <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1.5 block ml-1">Email</label>
                            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={inputClass} />
                        </div>
                        <div>
                            <div className="flex justify-between mb-1.5 ml-1">
                                <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 block">Password</label>
                                <button type="button" onClick={handleForgotPassword} className="text-[10px] font-bold text-brand-green hover:text-brand-greenDark">Forgot?</button>
                            </div>
                            <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className={inputClass} />
                        </div>

                        <div className="flex items-center gap-2 mt-1 ml-1">
                            <input type="checkbox" id="remember-me" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} className="w-4 h-4 accent-brand-green rounded" />
                            <label htmlFor="remember-me" className="text-xs font-bold text-stone-500 cursor-pointer select-none">Remember login</label>
                        </div>
                    </div>
                )}

                {!(view === 'SIGNUP' && reqDone) && (
                <button
                    type="submit"
                    disabled={loading || reqBusy}
                    className={`w-full text-white font-black py-4 rounded-2xl text-xs uppercase tracking-widest transition-all shadow-lg active:scale-95 mt-4 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 ${schoolNoMatch ? 'bg-amber-500 hover:bg-amber-600 shadow-amber-500/30' : 'bg-brand-green hover:bg-brand-greenDark shadow-brand-green/30'}`}
                >
                    {(loading || reqBusy) && <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>}
                    {view === 'LOGIN' ? 'Sign In' : schoolNoMatch ? 'Join the waitlist' : 'Create Account'}
                </button>
                )}
            </form>

            <div className="mt-6 text-center">
                <p className="text-stone-500 text-sm font-medium">
                    {view === 'LOGIN' ? "Don't have an account? " : "Already have an account? "}
                    <button onClick={handleSwitchView} className="text-brand-green hover:text-brand-greenDark font-black">
                        {view === 'LOGIN' ? 'Sign Up' : 'Log In'}
                    </button>
                </p>
            </div>
        </div>
      </div>
    </div>
  );
};

export default AuthPage;
