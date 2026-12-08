import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import {
  auth,
  db,
  isQuotaExceededError,
  logoutUser,
  signInWithGoogle,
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

interface AppContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  adminRole: AdminUser['role'] | null;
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
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminRole, setAdminRole] = useState<AdminUser['role'] | null>(null);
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

  const notify = useCallback((message: string, type: ToastItem['type'] = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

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
      // Keep default settings safely on first boot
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
      // Fallback cleanly to defaults
    }
  }, []);

  const refreshScoringConfig = useCallback(async () => {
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
  }, []);

  const refreshRegistrationForms = useCallback(async () => {
    try {
      const formsQuery = isAdmin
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

      if (isAdmin) {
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
  }, [isAdmin]);

  useEffect(() => {
    void refreshSettings();
    void refreshFormConfig();
  }, [refreshSettings, refreshFormConfig]);

  useEffect(() => {
    if (!authReady) return;
    void refreshRegistrationForms();
    if (isAdmin) {
      void refreshScoringConfig();
    } else {
      setScoringConfig(DEFAULT_SCORING_CONFIG);
      setFormScoringsById({});
    }
  }, [authReady, isAdmin, refreshScoringConfig, refreshRegistrationForms]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser || !nextUser.emailVerified) {
        setIsAdmin(false);
        setAdminRole(null);
        setAuthReady(true);
        return;
      }

      const emailLower = (nextUser.email || '').toLowerCase();
      if (emailLower === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
        setIsAdmin(true);
        setAdminRole('super_admin');
        setAuthReady(true);
        return;
      }

      try {
        const adminSnap = await getDoc(doc(db, 'adminUsers', nextUser.uid));
        if (adminSnap.exists()) {
          const data = adminSnap.data() as AdminUser;
          setIsAdmin(true);
          setAdminRole(data.role || 'admin');
        } else {
          setIsAdmin(false);
          setAdminRole(null);
        }
      } catch (err) {
        if (isQuotaExceededError(err)) setQuotaExceeded(true);
        setIsAdmin(false);
        setAdminRole(null);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  const loginWithGoogle = useCallback(async () => {
    try {
      const cred = await signInWithGoogle();
      notify('সফলভাবে লগইন সম্পন্ন হয়েছে।', 'success');
      return cred.user;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user')) {
        notify('লগইন পপ-আপ বন্ধ করা হয়েছে।', 'warning');
      } else if (msg.includes('popup-blocked')) {
        notify('ব্রাউজার পপ-আপ ব্লক করেছে। অনুগ্রহ করে পপ-আপ অনুমতি দিয়ে পুনরায় চেষ্টা করুন।', 'error');
      } else {
        notify('লগইন করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।', 'error');
      }
      return null;
    }
  }, [notify]);

  const logout = useCallback(async () => {
    await logoutUser();
    notify('সফলভাবে লগআউট করা হয়েছে।', 'info');
  }, [notify]);

  return (
    <AppContext.Provider
      value={{
        user,
        authReady,
        isAdmin,
        adminRole,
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
