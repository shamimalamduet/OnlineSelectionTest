import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import {
  auth,
  db,
  describeFirebaseAuthError,
  getFirebaseErrorCode,
  isQuotaExceededError,
  logoutUser,
  reloadCurrentUser,
  sendCurrentUserVerificationEmail,
  signInWithEmail,
  signInWithGoogle,
  type AuthErrorDetail,
} from '../lib/firebase';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  DEFAULT_SYSTEM_SETTINGS,
  type AdminUser,
  type RegistrationFormConfig,
  type RegistrationFormRecord,
  type RegistrationScoringConfig,
  type SystemSettings,
} from '../types';
import {
  DEFAULT_REGISTRATION_FORM_CONFIG,
  DEFAULT_SCORING_CONFIG,
  mergeFormConfig,
  mergeScoringConfig,
} from '../lib/formConfig';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  message: string;
}

export interface AdminSession {
  email: string;
  role: AdminUser['role'];
  mode: 'env' | 'claimed';
  expiresAt: number;
}

export interface AdminAuthStatus {
  loaded: boolean;
  configured: boolean;
  mode: 'env' | 'claimed' | 'unconfigured';
  adminEmail: string;
  backendUnreachable?: boolean;
  serverlessEnvRequired?: boolean;
}

export type FirebaseEmailSyncStatus =
  | 'idle'
  | 'synced'
  | 'unverified_email'
  | 'provider_disabled'
  | 'user_mismatch'
  | 'error';

interface AppContextValue {
  user: User | null;
  authReady: boolean;
  /** True only when authenticated through the server-verified Admin ID + Password login */
  isAdmin: boolean;
  /** True when the current Firebase Auth user is an authorized admin in Firestore rules */
  firebaseIsAdmin: boolean;
  /** True when the browser's Firebase Auth session is also verified with admin rules access */
  firebaseAdminReady: boolean;
  adminRole: AdminUser['role'] | null;
  adminSession: AdminSession | null;
  adminAuthToken: string | null;
  adminAuthStatus: AdminAuthStatus;
  firebaseEmailSyncStatus: FirebaseEmailSyncStatus;
  refreshAdminAuthStatus: () => Promise<void>;
  setupAdminPassword: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  loginAdminWithEmail: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string; setupRequired?: boolean }>;
  changeAdminPassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  logoutAdmin: () => Promise<void>;
  connectAdminFirestoreWithGoogle: () => Promise<boolean>;
  sendAdminVerificationEmail: () => Promise<boolean>;
  reloadFirebaseSession: () => Promise<boolean>;
  settings: SystemSettings;
  settingsLoaded: boolean;
  refreshSettings: () => Promise<void>;
  formConfig: RegistrationFormConfig;
  refreshFormConfig: () => Promise<void>;
  scoringConfig: RegistrationScoringConfig;
  refreshScoringConfig: () => Promise<void>;
  registrationForms: RegistrationFormRecord[];
  formScoringsById: Record<string, RegistrationScoringConfig>;
  refreshRegistrationForms: () => Promise<void>;
  googleAuthLoading: boolean;
  lastGoogleAuthError: AuthErrorDetail | null;
  clearGoogleAuthError: () => void;
  loginWithGoogle: () => Promise<User | null>;
  logout: () => Promise<void>;
  notify: (message: string, type?: ToastItem['type']) => void;
  quotaExceeded: boolean;
  setQuotaExceeded: (v: boolean) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseIsAdmin, setFirebaseIsAdmin] = useState(false);
  const [firebaseAdminRole, setFirebaseAdminRole] = useState<AdminUser['role'] | null>(null);

  // Server-verified Email+Password Admin session held strictly in React memory (never localStorage/sessionStorage)
  const [adminSession, setAdminSession] = useState<AdminSession | null>(null);
  const [adminAuthToken, setAdminAuthToken] = useState<string | null>(null);
  const [adminAuthStatus, setAdminAuthStatus] = useState<AdminAuthStatus>({
    loaded: false,
    configured: false,
    mode: 'unconfigured',
    adminEmail: BOOTSTRAPPED_ADMIN_EMAIL,
  });
  const [firebaseEmailSyncStatus, setFirebaseEmailSyncStatus] =
    useState<FirebaseEmailSyncStatus>('idle');

  const [googleAuthLoading, setGoogleAuthLoading] = useState(false);
  const [lastGoogleAuthError, setLastGoogleAuthError] = useState<AuthErrorDetail | null>(null);
  const googleLoginInFlightRef = useRef(false);

  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SYSTEM_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [formConfig, setFormConfig] = useState<RegistrationFormConfig>(
    DEFAULT_REGISTRATION_FORM_CONFIG
  );
  const [scoringConfig, setScoringConfig] = useState<RegistrationScoringConfig>(
    DEFAULT_SCORING_CONFIG
  );
  const [registrationForms, setRegistrationForms] = useState<RegistrationFormRecord[]>([]);
  const [formScoringsById, setFormScoringsById] = useState<
    Record<string, RegistrationScoringConfig>
  >({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const isUnverifiedBootstrappedAdmin = Boolean(
    user &&
      !user.emailVerified &&
      user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
      adminSession &&
      adminAuthToken
  );
  const isAdmin = Boolean(
    adminSession && adminAuthToken && (!user || firebaseIsAdmin || isUnverifiedBootstrappedAdmin)
  );
  const firebaseAdminReady = Boolean(user && user.emailVerified && firebaseIsAdmin);
  const adminRole: AdminUser['role'] | null = adminSession?.role || firebaseAdminRole;

  const notify = useCallback((message: string, type: ToastItem['type'] = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5500);
  }, []);

  const clearGoogleAuthError = useCallback(() => {
    setLastGoogleAuthError(null);
  }, []);

  const refreshAdminAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/auth/status', { cache: 'no-store' });
      const raw = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = JSON.parse(raw) as {
        configured?: boolean;
        mode?: 'env' | 'claimed' | 'unconfigured';
        adminEmail?: string;
        serverlessEnvRequired?: boolean;
      };
      setAdminAuthStatus({
        loaded: true,
        configured: Boolean(data.configured),
        mode: data.mode || 'unconfigured',
        adminEmail: data.adminEmail || BOOTSTRAPPED_ADMIN_EMAIL,
        backendUnreachable: false,
        serverlessEnvRequired: Boolean(data.serverlessEnvRequired),
      });
    } catch {
      setAdminAuthStatus((prev) => ({
        ...prev,
        loaded: true,
        backendUnreachable: true,
      }));
    }
  }, []);

  // Optional silent Firebase Email/Password sign-in so Firestore rules align automatically
  // once Email/Password is enabled in Firebase Console (never mixes with any regular user session).
  const trySyncFirebaseEmailSession = useCallback(async (email: string, password: string) => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail.includes('@')) return;
    const cur = auth.currentUser;
    if (cur && cur.email?.toLowerCase() === normalizedEmail && cur.emailVerified) {
      setFirebaseEmailSyncStatus('synced');
      return;
    }
    if (cur && cur.email?.toLowerCase() !== normalizedEmail) {
      await logoutUser().catch(() => {});
    }
    try {
      const cred = await signInWithEmail(normalizedEmail, password);
      if (cred.user.emailVerified) {
        setFirebaseEmailSyncStatus('synced');
      } else {
        setFirebaseEmailSyncStatus('unverified_email');
      }
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
        setFirebaseEmailSyncStatus('provider_disabled');
      } else if (
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-credential'
      ) {
        setFirebaseEmailSyncStatus('user_mismatch');
      } else {
        setFirebaseEmailSyncStatus('error');
      }
    }
  }, []);

  const setupAdminPassword = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      if (auth.currentUser && !firebaseIsAdmin) {
        return {
          ok: false,
          error:
            'বর্তমানে একটি সাধারণ ইউজার ই-মেইল লগইন অবস্থায় আছে। ইউজার সেশন থেকে লগআউট না করে অ্যাডমিন প্যানেলে প্রবেশ করা যাবে না।',
        };
      }
      try {
        const res = await fetch('/api/admin/auth/setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.trim(), password }),
        });
        const raw = await res.text();
        type AdminSetupResponse = {
          token?: string;
          email?: string;
          role?: AdminUser['role'];
          mode?: 'env' | 'claimed';
          expiresAt?: number;
          error?: string;
        };
        let data: AdminSetupResponse | null = null;
        if (raw.trim()) {
          try {
            data = JSON.parse(raw) as AdminSetupResponse;
          } catch {
            data = null;
          }
        }
        if (!data) {
          return {
            ok: false,
            error:
              res.status === 404
                ? 'ব্যাকএন্ড API সার্ভার চালু নেই (HTTP 404)। সর্বশেষ কোডসহ পুনরায় ডিপ্লয় করুন।'
                : `সার্ভার থেকে সঠিক উত্তর পাওয়া যায়নি (HTTP ${res.status})। আবার চেষ্টা করুন।`,
          };
        }
        if (!res.ok || !data.token || !data.email) {
          return { ok: false, error: data.error || 'অ্যাডমিন পাসওয়ার্ড সেট করা যায়নি।' };
        }
        setAdminAuthToken(data.token);
        setAdminSession({
          email: data.email,
          role: data.role || 'super_admin',
          mode: data.mode || 'claimed',
          expiresAt: data.expiresAt || Date.now() + 8 * 60 * 60 * 1000,
        });
        setAdminAuthStatus({
          loaded: true,
          configured: true,
          mode: data.mode || 'claimed',
          adminEmail: data.email,
          backendUnreachable: false,
          serverlessEnvRequired: false,
        });
        notify('অ্যাডমিন পাসওয়ার্ড সফলভাবে সেট ও লগইন সম্পন্ন হয়েছে।', 'success');
        void trySyncFirebaseEmailSession(data.email, password);
        return { ok: true };
      } catch {
        return { ok: false, error: 'সার্ভারের সাথে সংযোগ করা যায়নি। আবার চেষ্টা করুন।' };
      }
    },
    [firebaseIsAdmin, notify, trySyncFirebaseEmailSession]
  );

  const loginAdminWithEmail = useCallback(
    async (
      email: string,
      password: string
    ): Promise<{ ok: boolean; error?: string; setupRequired?: boolean }> => {
      if (auth.currentUser && !firebaseIsAdmin) {
        return {
          ok: false,
          error:
            'বর্তমানে একটি সাধারণ ইউজার ই-মেইল লগইন অবস্থায় আছে। ইউজার সেশন থেকে লগআউট না করে অ্যাডমিন প্যানেলে প্রবেশ করা যাবে না।',
        };
      }
      try {
        const res = await fetch('/api/admin/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.trim(), password }),
        });
        const raw = await res.text();
        type AdminLoginResponse = {
          token?: string;
          email?: string;
          role?: AdminUser['role'];
          mode?: 'env' | 'claimed';
          expiresAt?: number;
          code?: string;
          error?: string;
        };
        let data: AdminLoginResponse | null = null;
        if (raw.trim()) {
          try {
            data = JSON.parse(raw) as AdminLoginResponse;
          } catch {
            data = null;
          }
        }
        if (!data) {
          return {
            ok: false,
            error:
              res.status === 404
                ? 'ব্যাকএন্ড API সার্ভার চালু নেই (HTTP 404)। সর্বশেষ কোডসহ পুনরায় ডিপ্লয় করুন।'
                : `সার্ভার থেকে সঠিক উত্তর পাওয়া যায়নি (HTTP ${res.status})। আবার চেষ্টা করুন।`,
          };
        }
        if (res.status === 409 && data.code === 'SETUP_REQUIRED') {
          void refreshAdminAuthStatus();
          return {
            ok: false,
            setupRequired: true,
            error: data.error || 'প্রথমে অ্যাডমিন পাসওয়ার্ড সেট করুন।',
          };
        }
        if (!res.ok || !data.token || !data.email) {
          return { ok: false, error: data.error || 'অ্যাডমিন আইডি অথবা পাসওয়ার্ড সঠিক নয়।' };
        }
        setAdminAuthToken(data.token);
        setAdminSession({
          email: data.email,
          role: data.role || 'super_admin',
          mode: data.mode || 'claimed',
          expiresAt: data.expiresAt || Date.now() + 8 * 60 * 60 * 1000,
        });
        notify('অ্যাডমিন প্যানেলে সফলভাবে লগইন সম্পন্ন হয়েছে।', 'success');
        void trySyncFirebaseEmailSession(data.email, password);
        return { ok: true };
      } catch {
        return { ok: false, error: 'সার্ভারের সাথে সংযোগ করা যায়নি। আবার চেষ্টা করুন।' };
      }
    },
    [firebaseIsAdmin, notify, refreshAdminAuthStatus, trySyncFirebaseEmailSession]
  );

  const changeAdminPassword = useCallback(
    async (
      currentPassword: string,
      newPassword: string
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!adminAuthToken) {
        return { ok: false, error: 'অ্যাডমিন সেশন সক্রিয় নেই।' };
      }
      try {
        const res = await fetch('/api/admin/auth/change-password', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminAuthToken}`,
          },
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = (await res.json()) as {
          token?: string;
          email?: string;
          role?: AdminUser['role'];
          mode?: 'env' | 'claimed';
          expiresAt?: number;
          error?: string;
        };
        if (!res.ok || !data.token || !data.email) {
          return { ok: false, error: data.error || 'পাসওয়ার্ড পরিবর্তন করা যায়নি।' };
        }
        setAdminAuthToken(data.token);
        setAdminSession({
          email: data.email,
          role: data.role || 'super_admin',
          mode: data.mode || 'claimed',
          expiresAt: data.expiresAt || Date.now() + 8 * 60 * 60 * 1000,
        });
        notify('অ্যাডমিন পাসওয়ার্ড সফলভাবে পরিবর্তন করা হয়েছে।', 'success');
        return { ok: true };
      } catch {
        return { ok: false, error: 'সার্ভারের সাথে সংযোগ করা যায়নি।' };
      }
    },
    [adminAuthToken, notify]
  );

  const logoutAdmin = useCallback(async () => {
    const tok = adminAuthToken;
    setAdminSession(null);
    setAdminAuthToken(null);
    setFirebaseEmailSyncStatus('idle');
    if (tok) {
      try {
        await fetch('/api/admin/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tok}` },
        });
      } catch {
        // Session already cleared client-side
      }
    }
    if (auth.currentUser) {
      try {
        await logoutUser();
      } catch {
        // Ignore Firebase sign-out error
      }
    }
    notify('অ্যাডমিন প্যানেল থেকে লগআউট সম্পন্ন হয়েছে।', 'info');
  }, [adminAuthToken, notify]);

  const connectAdminFirestoreWithGoogle = useCallback(async (): Promise<boolean> => {
    if (!adminSession || !adminAuthToken) {
      notify('প্রথমে অ্যাডমিন আইডি ও পাসওয়ার্ড দিয়ে লগইন করুন।', 'warning');
      return false;
    }
    if (googleLoginInFlightRef.current) return false;
    googleLoginInFlightRef.current = true;
    setGoogleAuthLoading(true);
    setLastGoogleAuthError(null);
    try {
      const cred = await signInWithGoogle();
      const signedUser = cred.user;
      const emailLower = (signedUser.email || '').toLowerCase();
      const isBootstrapped = emailLower === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

      if (signedUser.emailVerified && isBootstrapped) {
        setFirebaseIsAdmin(true);
        setFirebaseAdminRole('super_admin');
        setFirebaseEmailSyncStatus('synced');
        notify('Cloud Firestore লাইভ ডাটাবেস সফলভাবে সংযুক্ত হয়েছে।', 'success');
        return true;
      }

      if (signedUser.emailVerified) {
        try {
          const adminSnap = await getDoc(doc(db, 'adminUsers', signedUser.uid));
          if (adminSnap.exists()) {
            const data = adminSnap.data() as AdminUser;
            setFirebaseIsAdmin(true);
            setFirebaseAdminRole(data.role || 'admin');
            setFirebaseEmailSyncStatus('synced');
            notify('Cloud Firestore লাইভ ডাটাবেস সফলভাবে সংযুক্ত হয়েছে।', 'success');
            return true;
          }
        } catch {
          // Fall through to reject non-admin account
        }
      }

      // Immediately reject and sign out any non-admin Google account so a student session never leaks into Admin
      await logoutUser().catch(() => {});
      setFirebaseIsAdmin(false);
      setFirebaseAdminRole(null);
      notify(
        `ভুল অ্যাকাউন্ট (${signedUser.email || 'অজানা'}) নির্বাচন করা হয়েছে! ডাটাবেস সংযোগের জন্য শুধুমাত্র অনুমোদিত অ্যাডমিন অ্যাকাউন্ট (${BOOTSTRAPPED_ADMIN_EMAIL}) নির্বাচন করুন।`,
        'error'
      );
      return false;
    } catch (err) {
      const detail = describeFirebaseAuthError(err);
      if (!detail.silent) {
        setLastGoogleAuthError(detail);
        notify(detail.message, detail.severity);
      }
      return false;
    } finally {
      googleLoginInFlightRef.current = false;
      setGoogleAuthLoading(false);
    }
  }, [adminSession, adminAuthToken, notify]);

  const sendAdminVerificationEmail = useCallback(async () => {
    try {
      await sendCurrentUserVerificationEmail();
      notify('আপনার ই-মেইলে ভেরিফিকেশন লিংক পাঠানো হয়েছে। ইনবক্স/স্প্যাম চেক করুন।', 'success');
      return true;
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (code === 'auth/too-many-requests') {
        notify('ইতিমধ্যে ভেরিফিকেশন ই-মেইল পাঠানো হয়েছে। কয়েক মিনিট পর আবার চেষ্টা করুন।', 'warning');
      } else {
        notify('ভেরিফিকেশন ই-মেইল পাঠানো যায়নি। পরে আবার চেষ্টা করুন।', 'error');
      }
      return false;
    }
  }, [notify]);

  const reloadFirebaseSession = useCallback(async () => {
    try {
      const refreshed = await reloadCurrentUser();
      if (refreshed && refreshed.emailVerified) {
        setUser(refreshed);
        const emailLower = (refreshed.email || '').toLowerCase();
        if (emailLower === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
          setFirebaseIsAdmin(true);
          setFirebaseAdminRole('super_admin');
          setFirebaseEmailSyncStatus('synced');
          notify('ডাটাবেস সেশন সফলভাবে যাচাই ও সংযুক্ত হয়েছে।', 'success');
          return true;
        }
        try {
          const adminSnap = await getDoc(doc(db, 'adminUsers', refreshed.uid));
          if (adminSnap.exists()) {
            const data = adminSnap.data() as AdminUser;
            setFirebaseIsAdmin(true);
            setFirebaseAdminRole(data.role || 'admin');
            setFirebaseEmailSyncStatus('synced');
            notify('ডাটাবেস সেশন সফলভাবে যাচাই ও সংযুক্ত হয়েছে।', 'success');
            return true;
          }
        } catch {
          // Ignore and show guidance below
        }
      }
      notify('ই-মেইলটি এখনো যাচাই (verified) হয়নি। ইনবক্সের লিংকে ক্লিক করে পুনরায় চেষ্টা করুন।', 'warning');
      return false;
    } catch {
      notify('সেশন রিফ্রেশ করা যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।', 'error');
      return false;
    }
  }, [notify]);

  const refreshSettings = useCallback(async () => {
    try {
      const snap = await getDoc(doc(db, 'systemSettings', 'main'));
      if (snap.exists()) {
        setSettings({
          ...DEFAULT_SYSTEM_SETTINGS,
          ...(snap.data() as Partial<SystemSettings>),
        });
      } else {
        setSettings(DEFAULT_SYSTEM_SETTINGS);
      }
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setQuotaExceeded(true);
      }
    } finally {
      setSettingsLoaded(true);
    }
  }, []);

  const refreshFormConfig = useCallback(async () => {
    try {
      const snap = await getDoc(doc(db, 'formConfigs', 'registration'));
      if (snap.exists()) {
        const data = snap.data() as { configJson?: string };
        if (typeof data.configJson === 'string') {
          setFormConfig(mergeFormConfig(JSON.parse(data.configJson)));
        } else {
          setFormConfig(DEFAULT_REGISTRATION_FORM_CONFIG);
        }
      } else {
        setFormConfig(DEFAULT_REGISTRATION_FORM_CONFIG);
      }
    } catch (err) {
      if (isQuotaExceededError(err)) setQuotaExceeded(true);
    }
  }, []);

  const refreshScoringConfig = useCallback(async () => {
    if (!firebaseAdminReady) return;
    try {
      const snap = await getDoc(doc(db, 'formConfigs', 'registrationScoring'));
      if (snap.exists()) {
        const data = snap.data() as { configJson?: string };
        if (typeof data.configJson === 'string') {
          setScoringConfig(mergeScoringConfig(JSON.parse(data.configJson)));
        } else {
          setScoringConfig(DEFAULT_SCORING_CONFIG);
        }
      } else {
        setScoringConfig(DEFAULT_SCORING_CONFIG);
      }
    } catch (err) {
      if (isQuotaExceededError(err)) setQuotaExceeded(true);
    }
  }, [firebaseAdminReady]);

  const refreshRegistrationForms = useCallback(async () => {
    try {
      const formsQuery = firebaseAdminReady
        ? query(collection(db, 'registrationForms'), limit(50))
        : query(
            collection(db, 'registrationForms'),
            where('isActive', '==', true),
            limit(50)
          );
      const snap = await getDocs(formsQuery);
      const list: RegistrationFormRecord[] = snap.docs
        .map((d) => {
          const raw = d.data() as {
            id?: string;
            title?: string;
            description?: string;
            isActive?: boolean;
            isDefault?: boolean;
            acceptingResponses?: boolean;
            version?: number;
            configJson?: string;
            createdAt?: RegistrationFormRecord['createdAt'];
            updatedAt?: RegistrationFormRecord['updatedAt'];
            updatedBy?: string;
          };
          let parsedCfg = DEFAULT_REGISTRATION_FORM_CONFIG;
          try {
            if (typeof raw.configJson === 'string') {
              parsedCfg = mergeFormConfig(JSON.parse(raw.configJson));
            }
          } catch {
            parsedCfg = DEFAULT_REGISTRATION_FORM_CONFIG;
          }
          return {
            id: d.id,
            title: raw.title || parsedCfg.design.formTitle || 'নিবন্ধন ফরম',
            description: raw.description || '',
            isActive: raw.isActive !== false,
            isDefault: Boolean(raw.isDefault),
            acceptingResponses: raw.acceptingResponses !== false,
            version: raw.version || 1,
            config: parsedCfg,
            createdAt: raw.createdAt,
            updatedAt: raw.updatedAt,
            updatedBy: raw.updatedBy || '',
          };
        })
        .sort((a, b) => {
          if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
          const ta = a.updatedAt?.toMillis?.() ?? a.createdAt?.toMillis?.() ?? 0;
          const tb = b.updatedAt?.toMillis?.() ?? b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });

      setRegistrationForms(list);
      const defaultRec = list.find((f) => f.isDefault) || list[0];
      if (defaultRec) {
        setFormConfig(defaultRec.config);
      }

      if (firebaseAdminReady) {
        const scoreSnap = await getDocs(
          query(collection(db, 'registrationFormScoring'), limit(50))
        );
        const map: Record<string, RegistrationScoringConfig> = {};
        scoreSnap.docs.forEach((d) => {
          const raw = d.data() as { configJson?: string };
          try {
            if (typeof raw.configJson === 'string') {
              map[d.id] = mergeScoringConfig(JSON.parse(raw.configJson));
            }
          } catch {
            // Skip malformed scoring config safely
          }
        });
        setFormScoringsById(map);
        if (defaultRec && map[defaultRec.id]) {
          setScoringConfig(map[defaultRec.id]);
        }
      } else {
        setFormScoringsById({});
      }
    } catch (err) {
      if (isQuotaExceededError(err)) setQuotaExceeded(true);
    }
  }, [firebaseAdminReady]);

  useEffect(() => {
    void refreshAdminAuthStatus();
    void refreshSettings();
    void refreshFormConfig();
  }, [refreshAdminAuthStatus, refreshSettings, refreshFormConfig]);

  useEffect(() => {
    if (!authReady) return;
    void refreshRegistrationForms();
    if (firebaseAdminReady) {
      void refreshScoringConfig();
    } else {
      setScoringConfig(DEFAULT_SCORING_CONFIG);
      setFormScoringsById({});
    }
  }, [authReady, firebaseAdminReady, refreshScoringConfig, refreshRegistrationForms]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setFirebaseIsAdmin(false);
        setFirebaseAdminRole(null);
        setAuthReady(true);
        return;
      }

      if (!nextUser.emailVerified) {
        setFirebaseIsAdmin(false);
        setFirebaseAdminRole(null);
        if (
          nextUser.email &&
          nextUser.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
        ) {
          setFirebaseEmailSyncStatus('unverified_email');
        } else {
          setAdminSession(null);
          setAdminAuthToken(null);
        }
        setAuthReady(true);
        return;
      }

      const emailLower = (nextUser.email || '').toLowerCase();
      if (emailLower === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
        setFirebaseIsAdmin(true);
        setFirebaseAdminRole('super_admin');
        setFirebaseEmailSyncStatus('synced');
        setAuthReady(true);
        return;
      }

      try {
        const adminSnap = await getDoc(doc(db, 'adminUsers', nextUser.uid));
        if (adminSnap.exists()) {
          const data = adminSnap.data() as AdminUser;
          setFirebaseIsAdmin(true);
          setFirebaseAdminRole(data.role || 'admin');
          setFirebaseEmailSyncStatus('synced');
        } else {
          setFirebaseIsAdmin(false);
          setFirebaseAdminRole(null);
          // Strictly prevent any admin session from coexisting under a non-admin user
          setAdminSession(null);
          setAdminAuthToken(null);
        }
      } catch (err) {
        if (isQuotaExceededError(err)) setQuotaExceeded(true);
        setFirebaseIsAdmin(false);
        setFirebaseAdminRole(null);
        setAdminSession(null);
        setAdminAuthToken(null);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  const loginWithGoogle = useCallback(async () => {
    if (googleLoginInFlightRef.current) {
      return null;
    }
    googleLoginInFlightRef.current = true;
    setGoogleAuthLoading(true);
    setLastGoogleAuthError(null);
    try {
      const cred = await signInWithGoogle();
      setLastGoogleAuthError(null);
      notify('সফলভাবে Google লগইন সম্পন্ন হয়েছে।', 'success');
      return cred.user;
    } catch (err) {
      const detail = describeFirebaseAuthError(err);
      if (!detail.silent) {
        console.error('Google Sign-In failed:', detail.code, err);
        setLastGoogleAuthError(detail);
        notify(detail.message, detail.severity);
      }
      return null;
    } finally {
      googleLoginInFlightRef.current = false;
      setGoogleAuthLoading(false);
    }
  }, [notify]);

  const logout = useCallback(async () => {
    setAdminSession(null);
    setAdminAuthToken(null);
    setFirebaseEmailSyncStatus('idle');
    await logoutUser();
    notify('সফলভাবে লগআউট করা হয়েছে।', 'info');
  }, [notify]);

  return (
    <AppContext.Provider
      value={{
        user,
        authReady,
        isAdmin,
        firebaseIsAdmin,
        firebaseAdminReady,
        adminRole,
        adminSession,
        adminAuthToken,
        adminAuthStatus,
        firebaseEmailSyncStatus,
        refreshAdminAuthStatus,
        setupAdminPassword,
        loginAdminWithEmail,
        changeAdminPassword,
        logoutAdmin,
        connectAdminFirestoreWithGoogle,
        sendAdminVerificationEmail,
        reloadFirebaseSession,
        settings,
        settingsLoaded,
        refreshSettings,
        formConfig,
        refreshFormConfig,
        scoringConfig,
        refreshScoringConfig,
        registrationForms,
        formScoringsById,
        refreshRegistrationForms,
        googleAuthLoading,
        lastGoogleAuthError,
        clearGoogleAuthError,
        loginWithGoogle,
        logout,
        notify,
        quotaExceeded,
        setQuotaExceeded,
      }}
    >
      {children}
      {/* Accessible Toast Notifications */}
      <div
        aria-live="polite"
        className="no-print fixed bottom-5 right-5 z-[100] flex flex-col gap-2 max-w-sm w-full pointer-events-none"
      >
        {toasts.map((toast) => {
          const colorClass =
            toast.type === 'success'
              ? 'bg-[#0F294A] text-white border-[#15803D]'
              : toast.type === 'error'
                ? 'bg-[#7F1D1D] text-white border-[#B91C1C]'
                : toast.type === 'warning'
                  ? 'bg-[#78350F] text-white border-[#D97706]'
                  : 'bg-[#0F172A] text-white border-slate-700';
          return (
            <div
              key={toast.id}
              className={`pointer-events-auto rounded-lg border px-4 py-3 text-sm font-medium shadow-lg transition-all flex items-start justify-between gap-3 ${colorClass}`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="text-white/80 hover:text-white text-xs shrink-0"
                aria-label="বন্ধ করুন"
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
