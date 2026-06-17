
import React, { useState, useRef, useEffect } from 'react';
import { auth, db } from '../lib/firebase';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, setPersistence, browserLocalPersistence, browserSessionPersistence, inMemoryPersistence } from 'firebase/auth';
import { doc, setDoc, collection, getDocs, query, limit } from 'firebase/firestore';
import { Role } from '../types';
import logo from '../src/assets/images/cater_tots_exact_logo_1781557893402.jpg';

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
  const [loading, setLoading] = useState(false);

  // Address Autocomplete Refs
  const addressInputRef = useRef<HTMLInputElement>(null);
  const autocompleteInstance = useRef<any>(null);

  useEffect(() => {
    // Only init if needed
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
                    // CRITICAL: Only store string, never the place object itself
                    if (place && typeof place.formatted_address === 'string') {
                        setAddress(place.formatted_address);
                    }
                });

                // Cleanup listener on unmount
                return () => {
                    if ((window as any).google && (window as any).google.maps.event && listener) {
                        (window as any).google.maps.event.removeListener(listener);
                    }
                };
            } catch (error) {
                // Avoid logging full error object if it contains circular refs from Google Maps
                console.error("Error initializing Google Autocomplete");
            }
        }
    };

    // Slight delay to ensure DOM is ready and script loaded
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
        // Detect if we are running inside an iframe (like the AI Studio preview)
        const isIframe = window.self !== window.top;
        const persistenceType = isIframe ? inMemoryPersistence : (rememberMe ? browserLocalPersistence : browserSessionPersistence);

        if (view === 'LOGIN') {
            await setPersistence(auth, persistenceType);
            await signInWithEmailAndPassword(auth, email, password);
        } else {
            // SIGNUP
            if (password !== confirmPassword) {
                throw new Error("Passwords do not match!");
            }
            
            // 1. Create Auth User
            await setPersistence(auth, persistenceType); 
            const userCredential = await createUserWithEmailAndPassword(auth, email, password);
            const user = userCredential.user;

            // 2. Security Enforcement
            // Always set role to PARENT initially. 
            // Admins must manually promote to SCHOOL_ADMIN or SUPER_ADMIN in Firebase Console.
            const role = Role.PARENT;

            // 3. Create User Profile
            const userProfile = {
                id: user.uid,
                email: email,
                name: `${firstName} ${lastName}`.trim(),
                phone: phone,
                address: address,
                role: role,
                // If they signed up as a school, we mark it here for Admin review
                requestedRole: signupType === 'SCHOOL' ? 'SCHOOL_ADMIN' : 'PARENT', 
                schoolName: signupType === 'SCHOOL' ? schoolName : null,
                students: [],
                creditBalance: 0, // Must be 0 to pass security rules
                createdAt: new Date().toISOString()
            };

            await setDoc(doc(db, "users", user.uid), userProfile);
        }
    } catch (err: any) {
        // Sanitize error logging to prevent circular JSON errors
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

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 transition-colors duration-200">
      {/* Left Side - Visuals */}
      <div className="hidden lg:flex w-1/2 bg-orange-500 relative overflow-hidden items-center justify-center">
        <div className="absolute inset-0 bg-[url('https://images.unsplash.com/photo-1498837167922-ddd27525d352?ixlib=rb-1.2.1&auto=format&fit=crop&w=1950&q=80')] bg-cover bg-center mix-blend-multiply opacity-20"></div>
        <div className="absolute inset-0 bg-gradient-to-br from-orange-600/90 to-orange-400/90"></div>
        
        <div className="relative z-10 text-white p-12 max-w-xl">
            <img src={logo} alt="Cater Tots Too Logo" className="w-24 h-24 object-contain mb-8 filter drop-shadow-lg" referrerPolicy="no-referrer" />
            <h1 className="text-5xl font-black uppercase tracking-tighter mb-6 leading-tight">
                {view === 'LOGIN' ? 'Welcome back.' : 'Join the revolution.'}
            </h1>
            <p className="text-lg font-medium opacity-90 leading-relaxed">
                Streamline your school lunch program with Cater Tots Too. 
                Fresh ingredients, easy ordering, and happy kids.
            </p>
        </div>
      </div>

      {/* Right Side - Forms */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-md animate-in slide-in-from-right-8 duration-500 flex flex-col justify-center h-full max-h-[900px]">
            
            <div className="text-center mb-6 shrink-0">
                <h2 className="text-3xl font-black text-slate-900 dark:text-white uppercase tracking-tighter mb-1">
                    {view === 'LOGIN' ? 'Sign In' : 'Create Account'}
                </h2>
                <p className="text-slate-500 dark:text-slate-400 text-sm">
                    {view === 'LOGIN' 
                        ? 'Access your dashboard to manage orders.' 
                        : 'Join the Cater Tots community today.'}
                </p>
            </div>

            {error && (
                <div className="bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-300 p-3 rounded-xl text-sm font-bold text-center mb-4 border border-red-200 dark:border-red-800">
                    {error}
                </div>
            )}

            {view === 'SIGNUP' && (
                <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl mb-6 shrink-0">
                    <button 
                        onClick={() => setSignupType('PARENT')}
                        className={`flex-1 py-2.5 rounded-lg text-xs font-black uppercase tracking-widest transition-all ${
                            signupType === 'PARENT' 
                            ? 'bg-white dark:bg-slate-700 shadow text-slate-900 dark:text-white' 
                            : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
                        }`}
                    >
                        For Parents
                    </button>
                    <button 
                        onClick={() => setSignupType('SCHOOL')}
                        className={`flex-1 py-2.5 rounded-lg text-xs font-black uppercase tracking-widest transition-all ${
                            signupType === 'SCHOOL' 
                            ? 'bg-white dark:bg-slate-700 shadow text-slate-900 dark:text-white' 
                            : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
                        }`}
                    >
                        For Schools
                    </button>
                </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
                {view === 'SIGNUP' ? (
                    <div className="animate-in fade-in slide-in-from-top-2 duration-300 space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <input required value={firstName} onChange={e => setFirstName(e.target.value)} type="text" placeholder="First Name" className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl py-3 px-4 font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500 text-sm" />
                            </div>
                            <div>
                                <input required value={lastName} onChange={e => setLastName(e.target.value)} type="text" placeholder="Last Name" className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl py-3 px-4 font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500 text-sm" />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div className={signupType === 'PARENT' ? "col-span-2" : ""}>
                                <input required value={phone} onChange={e => setPhone(e.target.value)} type="tel" placeholder="Phone Number" className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl py-3 px-4 font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500 text-sm" />
                            </div>
                            {signupType === 'SCHOOL' && (
                                <div>
                                    <input required type="text" value={schoolName} onChange={e => setSchoolName(e.target.value)} placeholder="School Name" className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl py-3 px-4 font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500 text-sm" />
                                </div>
                            )}
                        </div>

                        <div>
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
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl py-3 px-4 font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500 text-sm placeholder:text-slate-400" 
                            />
                        </div>
                        
                        <div>
                            <input 
                                required 
                                type="email" 
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="Email Address" 
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl py-3 px-4 font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500 text-sm" 
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                             <div>
                                <input 
                                    required 
                                    type="password" 
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="Password" 
                                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl py-3 px-4 font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500 text-sm" 
                                />
                            </div>
                            <div>
                                <input 
                                    required 
                                    type="password" 
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    placeholder="Confirm" 
                                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl py-3 px-4 font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500 text-sm" 
                                />
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4 pt-4">
                        <div>
                            <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 block">Email</label>
                            <input 
                                required 
                                type="email" 
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="you@example.com" 
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl py-4 px-6 font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500" 
                            />
                        </div>
                        <div>
                            <div className="flex justify-between mb-1">
                                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">Password</label>
                                <a href="#" className="text-[10px] font-bold text-orange-500 hover:text-orange-600">Forgot?</a>
                            </div>
                            <input 
                                required 
                                type="password" 
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="••••••••" 
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl py-4 px-6 font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500" 
                            />
                        </div>
                        
                        <div className="flex items-center gap-2 mt-1">
                            <input 
                                type="checkbox" 
                                id="remember-me"
                                checked={rememberMe}
                                onChange={(e) => setRememberMe(e.target.checked)}
                                className="w-4 h-4 text-orange-500 bg-slate-50 border-gray-300 rounded focus:ring-orange-500 dark:focus:ring-orange-600 dark:ring-offset-gray-800 dark:bg-slate-900 dark:border-gray-600"
                            />
                            <label htmlFor="remember-me" className="text-xs font-bold text-slate-500 dark:text-slate-400 cursor-pointer select-none">Remember login</label>
                        </div>
                    </div>
                )}

                <button 
                    type="submit" 
                    disabled={loading}
                    className="w-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-black py-4 rounded-xl text-xs uppercase tracking-widest hover:bg-slate-800 dark:hover:bg-slate-200 transition-all shadow-xl active:scale-95 mt-4 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                    {loading && <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>}
                    {view === 'LOGIN' ? 'Sign In' : 'Create Account'}
                </button>
            </form>

            <div className="mt-6 text-center shrink-0">
                <p className="text-slate-500 dark:text-slate-400 text-sm font-medium">
                    {view === 'LOGIN' ? "Don't have an account? " : "Already have an account? "}
                    <button 
                        onClick={handleSwitchView} 
                        className="text-orange-500 hover:text-orange-600 font-bold"
                    >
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
