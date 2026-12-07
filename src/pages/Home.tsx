import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router';
import { motion, AnimatePresence } from 'motion/react';
import { useReducedMotion } from 'motion/react';
import BrandingLogo from '../components/BrandingLogo';
import LoginModal from '../components/LoginModal';
import InstallGuide from '../components/InstallGuide';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { refreshAppGate, isMobileBrowser, isRunningAsPwa } from '../utils/courseServer';
import InteractiveTemplatesSphere from '../components/InteractiveTemplatesSphere';
import { Star, X } from 'lucide-react';
import { auth, db } from '../firebase';
import { doc, getDoc } from 'firebase/firestore';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import './home/landing.css';
import HeroSection from './home/HeroSection';
import MissionSection from './home/MissionSection';
import StudentResults from './home/StudentResults';
import ValuesStrip from './home/ValuesStrip';
import CoursesSection from './home/CoursesSection';
import PaidCourses from './home/PaidCourses';
import EarningsCalculator from './home/EarningsCalculator';
import HowItWorks from './home/HowItWorks';
import WhyCiya from './home/WhyCiya';
import FaqSection from './home/FaqSection';
import ClosingCta from './home/ClosingCta';
import { WHATSAPP_URL } from './home/data';
import { useIntakeRoute } from '../hooks/useIntakeRoute';
import { showCiyaToast } from '../components/CiyaToast';

let globalLoginActive = false;

const useLogin = () => {
  const navigate = useNavigate();
  const { route: intakeRoute, ready: intakeReady } = useIntakeRoute();
  return async () => {
    if (globalLoginActive) {
      console.warn("Sign-in already in progress, ignoring duplicate action.");
      return;
    }
    try {
      if (auth.currentUser) {
        if (auth.currentUser.email?.toLowerCase() === 'developermike5@gmail.com') {
          navigate('/admin');
        } else {
          const docSnap = await getDoc(doc(db, 'users', auth.currentUser.uid));
          if (docSnap.exists()) {
            if (docSnap.data()?.passwordChangeRequired === true) {
              // Temporary password from the welcome email: the permanent-password
              // screen comes first. The dashboard stays closed until they set it.
              navigate('/change-password');
            } else {
              navigate('/dashboard');
            }
          } else {
            // New students no longer sign up with Google: sign out and use the email & password onboarding form.
            await signOut(auth);
            if (intakeReady) navigate(intakeRoute);
          }
        }
        return;
      }
      globalLoginActive = true;
      const provider = new (await import('firebase/auth')).GoogleAuthProvider();
      if (provider && typeof (provider as any).setCustomParameters === 'function') {
        (provider as any).setCustomParameters({ prompt: 'select_account' });
      }
      const { signInWithPopup } = await import('firebase/auth');
      const result = await signInWithPopup(auth, provider);
      if (result.user.email?.toLowerCase() === 'developermike5@gmail.com') {
        navigate('/admin');
      } else {
        const docSnap = await getDoc(doc(db, 'users', result.user.uid));
        if (docSnap.exists()) {
          if (docSnap.data()?.passwordChangeRequired === true) {
            // Temporary password from the welcome email: the permanent-password
            // screen comes first. The dashboard stays closed until they set it.
            navigate('/change-password');
          } else {
            navigate('/dashboard');
          }
        } else {
          // New students no longer sign up with Google: sign out and use the email & password onboarding form.
          await signOut(auth);
          if (intakeReady) navigate(intakeRoute);
        }
      }
    } catch (e: any) {
      if (e.code === 'auth/cancelled-popup-request' || e.code === 'auth/popup-closed-by-user') {
        // user just closed it
        return;
      }
      console.error(e);
      if (
        e.code === 'auth/popup-blocked' ||
        e.message?.toLowerCase().includes('popup-blocked') ||
        e.message?.toLowerCase().includes('popup estuvo bloqueado') ||
        e.message?.includes('Pending promise was never set') ||
        e.message?.includes('INTERNAL ASSERTION FAILED')
      ) {
        window.dispatchEvent(new CustomEvent('ciya-auth-popup-blocked'));
        return;
      }
      if (e.message?.includes('offline') || e.code === 'unavailable') {
        showCiyaToast("Network error: Please check your internet connection and try again.");
      } else {
        showCiyaToast("An error occurred: " + e.message);
      }
    } finally {
      globalLoginActive = false;
    }
  };
};

function Navbar({ onOpenLogin, onInstall }: { onOpenLogin: () => void; onInstall?: () => void }) {
  const [user, setUser] = useState<any>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 50);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const navLinks = (
    <>
      <a href="#mission" className="hover:text-amber-400 transition-colors">Mission</a>
      <a href="#courses" className="hover:text-amber-400 transition-colors">Courses</a>
      <Link to="/past-cohort-projects" className="hover:text-amber-400 transition-colors">Projects</Link>
      <Link to="/dashboard?view=prompts" className="hover:text-amber-400 transition-colors flex items-center gap-1">
        <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
        <span>Prompt Generator</span>
      </Link>
      <a href="#how" className="hover:text-amber-400 transition-colors">How it works</a>
      <a href="#why" className="hover:text-amber-400 transition-colors">Why CIYA</a>
    </>
  );

  // Phones browse the site in a browser: while the admin's App-Only Course
  // Access toggle is ON the header button installs the app instead of
  // logging in; with the toggle OFF phones get the Login button like desktop.
  const [phoneInstall, setPhoneInstall] = useState(!isRunningAsPwa() && isMobileBrowser());

  useEffect(() => {
    if (!isRunningAsPwa() && isMobileBrowser()) {
      refreshAppGate()
        .then((enforced) => setPhoneInstall(enforced))
        .catch(() => { /* unknown stays enforced */ });
    }
  }, []);
  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-colors duration-300 ${
        scrolled ? 'bg-teal-950/85 backdrop-blur-md border-b border-teal-900' : 'bg-transparent border-b border-transparent'
      }`}
    >
      <div className="max-w-[1152px] mx-auto px-6 flex items-center justify-between gap-4 md:h-24 h-[76px]">
        <a href="#home" aria-label="CIY Academy home" className="mt-2 md:mt-2 hover:opacity-85 transition-opacity">
          <BrandingLogo size="sm" />
        </a>

        <nav aria-label="Main" className="hidden md:flex items-center gap-[34px] text-sm font-medium text-teal-200">
          {navLinks}
          {user && (isRunningAsPwa() || !phoneInstall || user.email?.toLowerCase() === 'developermike5@gmail.com') ? (
            <Link to="/dashboard" className="px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-teal-950 font-black rounded-full text-xs shadow-lg shadow-amber-500/10 transition-all cursor-pointer">
              My Dashboard
            </Link>
          ) : (
            <button onClick={onOpenLogin} title="Login" aria-label="Login" className="px-2.5 py-1 text-[11px] font-bold text-teal-500/50 hover:text-teal-500 rounded-full transition-all cursor-pointer opacity-70 hover:opacity-100">
              Login
            </button>
          )}
        </nav>

        {phoneInstall ? (
          <button
            type="button"
            className="md:hidden px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-teal-950 font-black rounded-full text-xs shadow-lg shadow-amber-500/10 transition-all cursor-pointer"
            aria-label="Install the CIYA app"
            title="Install the CIYA app"
            onClick={onInstall}
          >
            Install
          </button>
        ) : (
          <button
            type="button"
            className="md:hidden px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-teal-950 font-black rounded-full text-xs shadow-lg shadow-amber-500/10 transition-all cursor-pointer"
            aria-label="Login"
            onClick={onOpenLogin}
          >
            Login
          </button>
        )}
      </div>


    </header>
  );
}

function Footer() {
  return (
    <footer className="bg-teal-950 border-t border-teal-900 pt-20 pb-8 px-6 md:px-12 lg:px-24">
      <div className="max-w-[1152px] mx-auto grid grid-cols-2 md:grid-cols-[1.6fr_1fr_1fr_1fr] gap-x-8 gap-y-10 md:gap-11 mb-14 w-full">
        <div className="col-span-2 md:col-span-1">
          <p className="text-sm text-teal-300 leading-[1.7] max-w-[20rem]">
            Create It Yourself Academy: bridging the digital skill gap in Nigeria and Africa, one youth at a time.
          </p>
        </div>
        <div>
          <h5 className="text-xs font-semibold uppercase tracking-[0.09em] text-teal-500 mb-5">Courses</h5>
          <ul className="list-none m-0 p-0 flex flex-col gap-3.5">
            <li><a href="#courses" className="text-sm text-teal-400 hover:text-teal-200 transition-colors">Landing Pages</a></li>
            <li><a href="#courses" className="text-sm text-teal-400 hover:text-teal-200 transition-colors">E-commerce Creator</a></li>
            <li><a href="#courses" className="text-sm text-teal-400 hover:text-teal-200 transition-colors">Portfolio Creator</a></li>
            <li><a href="#courses" className="text-sm text-teal-400 hover:text-teal-200 transition-colors">All Tracks</a></li>
            <li><Link to="/past-cohort-projects" className="text-sm text-teal-400 hover:text-teal-200 transition-colors">Past Cohort Projects</Link></li>
          </ul>
        </div>
        <div>
          <h5 className="text-xs font-semibold uppercase tracking-[0.09em] text-teal-500 mb-5">Academy</h5>
          <ul className="list-none m-0 p-0 flex flex-col gap-3.5">
            <li><a href="#home" className="text-sm text-teal-400 hover:text-teal-200 transition-colors">About CIYA</a></li>
            <li><a href="#mission" className="text-sm text-teal-400 hover:text-teal-200 transition-colors">Our Mission</a></li>
            <li><a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="text-sm text-teal-400 hover:text-teal-200 transition-colors">Community</a></li>
            <li><a href="#" className="text-sm text-teal-400 hover:text-teal-200 transition-colors">Blog</a></li>
          </ul>
        </div>
        <div>
          <h5 className="text-xs font-semibold uppercase tracking-[0.09em] text-teal-500 mb-5">Connect</h5>
          <ul className="list-none m-0 p-0 flex flex-wrap gap-3">
            <li>
              <a href="#" aria-label="Instagram" title="Instagram" className="w-10 h-10 rounded-full border border-teal-800 bg-teal-900/60 flex items-center justify-center text-teal-300 hover:text-amber-300 hover:border-amber-400 hover:bg-teal-900 transition-colors">
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor" aria-hidden="true"><path d="M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077"/></svg>
              </a>
            </li>
            <li>
              <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp" title="WhatsApp" className="w-10 h-10 rounded-full border border-teal-800 bg-teal-900/60 flex items-center justify-center text-teal-300 hover:text-amber-300 hover:border-amber-400 hover:bg-teal-900 transition-colors">
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>
              </a>
            </li>
            <li>
              <a href="#" aria-label="YouTube" title="YouTube" className="w-10 h-10 rounded-full border border-teal-800 bg-teal-900/60 flex items-center justify-center text-teal-300 hover:text-amber-300 hover:border-amber-400 hover:bg-teal-900 transition-colors">
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor" aria-hidden="true"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>
              </a>
            </li>
            <li>
              <a href="#" aria-label="Contact Us" title="Contact Us" className="w-10 h-10 rounded-full border border-teal-800 bg-teal-900/60 flex items-center justify-center text-teal-300 hover:text-amber-300 hover:border-amber-400 hover:bg-teal-900 transition-colors">
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="max-w-[1152px] mx-auto border-t border-teal-900 pt-7 flex flex-wrap justify-between items-center gap-4 w-full text-xs text-teal-500">
        <span>© 2026 Create It Yourself Academy (CIYA). All rights reserved.</span>
        <div className="flex gap-6">
          <a href="#" className="hover:text-teal-400 transition-colors">Terms of Service</a>
          <a href="#" className="hover:text-teal-400 transition-colors">Privacy Policy</a>
        </div>
      </div>
    </footer>
  );
}

export default function Home() {
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [showPopupBlocked, setShowPopupBlocked] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);

  // The landing header button on a phone browser is INSTALL, not Login:
  // Android gets the native install prompt right away, iPhone (which has no
  // install prompt) and any device without a prompt ready get the guide.
  const { installApp, isInstallable, isIOS } = usePWAInstall();
  const handleInstallClick = async () => {
    if (isIOS || !isInstallable) {
      setShowInstallGuide(true);
      return;
    }
    try {
      await installApp();
    } catch {
      setShowInstallGuide(true);
    }
  };

  // The install guide takes over the whole screen: the landing page behind it
  // must not scroll while it is open.
  useEffect(() => {
    if (!showInstallGuide) return;
    const prevBody = document.body.style.overflow;
    const prevRoot = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevRoot;
    };
  }, [showInstallGuide]);

  // While app-only access is ON, a phone browser never sees the login page:
  // the login button opens the install guide instead. Desktop and the
  // installed app open the login page normally.
  const handleLoginClick = async () => {
    if (!isRunningAsPwa() && isMobileBrowser()) {
      try {
        const enforced = await refreshAppGate();
        if (enforced) { setShowInstallGuide(true); return; }
      } catch { /* fall through to the normal login page */ }
    }
    setIsLoginOpen(true);
  };
  const navigate = useNavigate();
  const location = useLocation();
  const reduced = useReducedMotion() ?? false;

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('login') === 'true') {
      // A ?login=true link must never pop the login page by itself on a
      // phone: only the Login button leads there. On desktop it opens once,
      // then the flag is stripped from the address bar so a refresh can't
      // reopen it either.
      if (!isMobileBrowser()) setIsLoginOpen(true);
      try {
        params.delete('login');
        const qs = params.toString();
        window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
      } catch { /* ignore */ }
    }
  }, [location.search]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (user) {
        // Prevent redirecting if we just logged out (safety check)
        const isLoggingOut = sessionStorage.getItem('ciya_logout_in_progress') === 'true';
        if (isLoggingOut) return;

        if (user.email?.toLowerCase() === 'developermike5@gmail.com') {
          navigate('/admin');
        } else if (isRunningAsPwa() || !isMobileBrowser()) {
          // The installed app and desktop browsers still open straight into
          // the dashboard, but a phone browser never leaves the landing page:
          // the app's login session must not take over the website on a phone.
          try {
            const docSnap = await getDoc(doc(db, 'users', user.uid));
            if (docSnap.exists()) {
              if (docSnap.data()?.passwordChangeRequired === true) {
                // Temporary password from the welcome email: the permanent-password
                // screen comes first. The dashboard stays closed until they set it.
                navigate('/change-password');
              } else {
                navigate('/dashboard');
              }
            }
          } catch (err) {
            console.warn("Home component user profile lookup failed gracefully:", err);
          }
        } else {
          // Phone browser: with the App-Only Course Access toggle OFF the
          // web is open to phones too, so the session may open the dashboard
          // like on desktop. With it ON the landing page stays.
          void (async () => {
            let enforced = true;
            try { enforced = await refreshAppGate(); } catch { /* unknown stays enforced */ }
            if (enforced) return;
            try {
              const docSnap = await getDoc(doc(db, 'users', user.uid));
              if (docSnap.exists()) {
                if (docSnap.data()?.passwordChangeRequired === true) {
                  navigate('/change-password');
                } else {
                  navigate('/dashboard');
                }
              }
            } catch (err) {
              console.warn("Home component user profile lookup failed gracefully:", err);
            }
          })();
        }
      }
    });
    return () => unsub();
  }, [navigate]);

  useEffect(() => {
    const handlePopupBlocked = () => {
      setShowPopupBlocked(true);
    };
    window.addEventListener('ciya-auth-popup-blocked', handlePopupBlocked);
    return () => {
      window.removeEventListener('ciya-auth-popup-blocked', handlePopupBlocked);
    };
  }, []);

  return (
    <div className="bg-teal-950 font-sans text-teal-50 min-h-screen selection:bg-amber-500/30 selection:text-amber-200 flex flex-col overflow-x-clip">
      <Navbar onOpenLogin={handleLoginClick} onInstall={handleInstallClick} />
      <main className="flex-1">
        <HeroSection reduced={reduced} />
        <InteractiveTemplatesSphere />
        <MissionSection reduced={reduced} />
        <StudentResults reduced={reduced} />
        <ValuesStrip reduced={reduced} />
        <CoursesSection reduced={reduced} />
        <PaidCourses />
        <EarningsCalculator />
        <HowItWorks />
        <WhyCiya />
        <FaqSection />
        <ClosingCta />
      </main>
      <Footer />

      <LoginModal isOpen={isLoginOpen} onClose={() => setIsLoginOpen(false)} />

      {/* APP-ONLY: the login button on a phone browser shows the install guide */}
      {showInstallGuide && (
        <div className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-teal-950 font-sans">
          <button
            type="button"
            onClick={() => setShowInstallGuide(false)}
            className="fixed top-4 right-4 z-10 w-10 h-10 rounded-full bg-slate-900/80 border border-slate-700 text-slate-200 flex items-center justify-center hover:bg-slate-800 transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-h-full flex items-start justify-center px-4 py-6 md:py-8">
            <InstallGuide
              footerNote={
                <span className="text-xs md:text-sm">
                  <b className="text-amber-400 text-xs md:text-sm">The CIYA app is the only way to sign in on your phone.</b> Install
                  it below, open it from your home screen, and sign in there. The site still works normally on a computer.
                </span>
              }
            />
          </div>
        </div>
      )}

      {/* POPUP BLOCKED ALERT MODAL */}
      {showPopupBlocked && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md text-slate-800">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 md:p-8 max-w-md w-full text-center space-y-6 shadow-2xl">
            <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mx-auto text-amber-500">
              <Star className="w-8 h-8 fill-amber-500 text-amber-500" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl font-black text-slate-800 tracking-tight">Login Popup Blocked</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Because this virtual Academy program is running inside an AI Studio preview frame, modern web browsers block standard login popups by default to protect your privacy.
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4 text-left space-y-3.5 text-xs text-slate-600">
              <div className="flex gap-3">
                <span className="w-5 h-5 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 font-extrabold text-[10px]">1</span>
                <p className="leading-relaxed">
                  Look for a <strong>Popups Blocked</strong> icon in your browser's address bar, click it, and select <strong>"Always allow popups"</strong>.
                </p>
              </div>
              <div className="flex gap-3">
                <span className="w-5 h-5 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 font-extrabold text-[10px]">2</span>
                <p className="leading-relaxed">
                  Or, click the <strong>"Open App"</strong> / <strong>"Open in New Tab"</strong> button in the top-right corner of AI Studio to run the app directly, where log-in popups are never blocked!
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                onClick={() => setShowPopupBlocked(false)}
                className="flex-1 py-3 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl text-sm font-bold transition-all cursor-pointer"
              >
                Close Window
              </button>
              <button
                onClick={() => setShowPopupBlocked(false)}
                className="flex-1 py-3 px-4 bg-amber-500 hover:bg-amber-400 text-teal-950 rounded-2xl text-sm font-bold transition-all shadow-lg shadow-amber-500/20 cursor-pointer"
              >
                Retry Sign In
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
