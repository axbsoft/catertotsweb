
import React, { useState, useRef, useEffect } from 'react';
import { auth, db } from '../lib/firebase';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, setPersistence, browserLocalPersistence, browserSessionPersistence, inMemoryPersistence } from 'firebase/auth';
import { doc, setDoc, collection, getDocs, query, limit } from 'firebase/firestore';
import { Role } from '../types';
import logo from '../src/assets/images/Retina-CATER-TOTS_WITH-MASCOT-white-backgroung-1-scaled.png';

interface AuthPageProps {
  onLogin: () => void;
}

type AuthView = 'LOGIN' | 'SIGNUP';
type SignupType = 'PARENT' | 'SCHOOL';

const AuthPage: React.FC<AuthPageProps> = ({ onLogin }) => {
  const [view, setView] = useState<AuthView>('LOGIN');
  const [signupType, setSignupType] = useState<SignupType>('PARENT');

  // Form State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);

  // New Fields for Signup
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [schoolName, setSchoolName] = useState(''); // School Only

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
                    fields: ['formatted_address'],
                    componentRestrictions: { country: 'us' }
                });

                autocompleteInstance.current = autocomplete;

                const listener = autocomplete.addListener('place_changed', () => {
                    const place = autocomplete.getPlace();
                    if (place && typeof place.formatted_address === 'string') {
                        setAddress(place.formatted_address);
                    }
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

    const timer = setTimeout(initAutocomplete, 500);

    return () => {
        clearTimeout(timer);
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
    setError('');
    setNotice('');
    setLoading(true);

    try {
        const isIframe = window.self !== window.top;
        const persistenceType = isIframe ? inMemoryPersistence : (rememberMe ? browserLocalPersistence : browserSessionPersistence);

        if (view === 'LOGIN') {
            await setPersistence(auth, persistenceType);
            await signInWithEmailAndPassword(auth, email, password);
        } else {
            if (password !== confirmPassword) {
                throw new Error("Passwords do not match!");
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
                schoolName: signupType === 'SCHOOL' ? schoolName : null,
                students: [],
                creditBalance: 0,
                createdAt: new Date().toISOString()
            };

            await setDoc(doc(db, "users", user.uid), userProfile);
        }
    } catch (err: any) {
        const safeMessage = err.message || "An unknown error occurred";
        console.error("Auth Error:", safeMessage);

        let msg = "An error occurred.";
        if (err.code === 'auth/email-already-in-use') msg = "Email already in use.";
        if (err.code === 'auth/invalid-credential') msg = "Invalid email or password.";
        if (err.code === 'auth/weak-password') msg = "Password should be at least 6 characters.";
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

            {view === 'SIGNUP' && (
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
                {view === 'SIGNUP' ? (
                    <div className="animate-in fade-in slide-in-from-top-2 duration-300 space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                            <input required value={firstName} onChange={e => setFirstName(e.target.value)} type="text" placeholder="First Name" className={inputClass} />
                            <input required value={lastName} onChange={e => setLastName(e.target.value)} type="text" placeholder="Last Name" className={inputClass} />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div className={signupType === 'PARENT' ? "col-span-2" : ""}>
                                <input required value={phone} onChange={e => setPhone(e.target.value)} type="tel" placeholder="Phone Number" className={inputClass} />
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
                            placeholder="Start typing address..."
                            className={inputClass}
                        />

                        <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email Address" className={inputClass} />

                        <div className="grid grid-cols-2 gap-3">
                            <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className={inputClass} />
                            <input required type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Confirm" className={inputClass} />
                        </div>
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

                <button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-brand-green text-white font-black py-4 rounded-2xl text-xs uppercase tracking-widest hover:bg-brand-greenDark transition-all shadow-lg shadow-brand-green/30 active:scale-95 mt-4 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                    {loading && <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>}
                    {view === 'LOGIN' ? 'Sign In' : 'Create Account'}
                </button>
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
