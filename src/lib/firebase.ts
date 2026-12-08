import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const isNewApp = getApps().length === 0;
const app = isNewApp ? initializeApp(firebaseConfig) : getApp();

// CRITICAL: Explicit firestoreDatabaseId required for provisioned Enterprise database
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

// Multi-tier persistence fallback prevents failures inside storage-restricted / cross-origin iframes
function initAuthSafely(): Auth {
  if (!isNewApp) {
    return getAuth(app);
  }
  try {
    return initializeAuth(app, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
        inMemoryPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(app);
  }
}

export const auth = initAuthSafely();
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isQuotaExceededError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.toLowerCase().includes('quota exceeded') || msg.includes('RESOURCE_EXHAUSTED');
}

export function isPermissionDeniedError(error: unknown): boolean {
  const code = getFirebaseErrorCode(error);
  const msg = error instanceof Error ? error.message : String(error);
  return (
    code === 'permission-denied' ||
    msg.toLowerCase().includes('missing or insufficient permissions') ||
    msg.includes('PERMISSION_DENIED')
  );
}

export function getFirebaseErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  const msg = error instanceof Error ? error.message : String(error);
  const match = /\((auth\/[a-z0-9-]+)\)/i.exec(msg);
  return match ? match[1] : '';
}

export function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export interface AuthErrorDetail {
  code: string;
  message: string;
  severity: 'warning' | 'error';
  silent?: boolean;
  showOpenInNewTab?: boolean;
  showAuthorizedDomainHelp?: boolean;
  hostname?: string;
}

export function describeFirebaseAuthError(error: unknown): AuthErrorDetail {
  const code = getFirebaseErrorCode(error);
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const inIframe = isEmbeddedInIframe();

  switch (code) {
    case 'auth/popup-closed-by-user':
      return {
        code,
        message: 'লগইন পপ-আপটি সম্পন্ন হওয়ার আগেই বন্ধ করা হয়েছে। পুনরায় চেষ্টা করুন।',
        severity: 'warning',
        showOpenInNewTab: inIframe,
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        message: 'আগের লগইন অনুরোধটি প্রক্রিয়াধীন রয়েছে।',
        severity: 'warning',
        silent: true,
      };
    case 'auth/popup-blocked':
      return {
        code,
        message:
          'আপনার ব্রাউজার Google লগইন পপ-আপটি ব্লক করেছে। পপ-আপ অনুমতি দিন অথবা নিচের লিংক থেকে পোর্টালটি নতুন ট্যাবে খুলে লগইন করুন।',
        severity: 'error',
        showOpenInNewTab: true,
      };
    case 'auth/unauthorized-domain':
      return {
        code,
        message: `এই ডোমেইনটি (${hostname || 'অজানা'}) Firebase Authentication-এর অনুমোদিত ডোমেইন তালিকায় যুক্ত নেই।`,
        severity: 'error',
        showAuthorizedDomainHelp: true,
        hostname,
      };
    case 'auth/web-storage-unsupported':
    case 'auth/operation-not-supported-in-this-environment':
      return {
        code,
        message:
          'ব্রাউজারে থার্ড-পার্টি কুকি বা স্টোরেজ বন্ধ থাকায় এমবেডেড ফ্রেমে Google লগইন সম্পন্ন হয়নি। নিচের বাটনে ক্লিক করে নতুন ট্যাবে খুলে লগইন করুন।',
        severity: 'error',
        showOpenInNewTab: true,
      };
    case 'auth/internal-error':
      return {
        code,
        message: inIframe
          ? 'এমবেডেড ফ্রেম বা ব্রাউজার প্রাইভেসি সেটিংসের কারণে Google লগইন বাধাগ্রস্ত হয়েছে (auth/internal-error)। অনুগ্রহ করে পোর্টালটি নতুন ট্যাবে খুলে পুনরায় চেষ্টা করুন।'
          : 'Google লগইন সেবায় সাময়িক ত্রুটি হয়েছে (auth/internal-error)। পপ-আপ/কুকি অনুমতি চালু রেখে আবার চেষ্টা করুন।',
        severity: 'error',
        showOpenInNewTab: inIframe,
      };
    case 'auth/network-request-failed':
      return {
        code,
        message:
          'ইন্টারনেট সংযোগ বা ফায়ারওয়ালের কারণে Google লগইন সার্ভারে পৌঁছানো যায়নি। সংযোগ যাচাই করে আবার চেষ্টা করুন।',
        severity: 'error',
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message:
          'Firebase প্রোজেক্টে Google সাইন-ইন পদ্ধতি বর্তমানে বন্ধ রয়েছে। Firebase Console থেকে Google সাইন-ইন চালু করুন।',
        severity: 'error',
      };
    case 'auth/user-disabled':
      return {
        code,
        message: 'এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। কার্যালয়ে যোগাযোগ করুন।',
        severity: 'error',
      };
    case 'auth/too-many-requests':
      return {
        code,
        message: 'অতিরিক্ত লগইন চেষ্টা করা হয়েছে। কয়েক মিনিট পর পুনরায় চেষ্টা করুন।',
        severity: 'error',
      };
    case 'auth/account-exists-with-different-credential':
      return {
        code,
        message: 'এই ই-মেইলটি ভিন্ন লগইন পদ্ধতিতে নিবন্ধিত রয়েছে।',
        severity: 'error',
      };
    default: {
      const suffix = code ? ` (${code})` : '';
      return {
        code: code || 'auth/unknown',
        message: inIframe
          ? `Google লগইন সম্পন্ন করা যায়নি${suffix}। ব্রাউজার পপ-আপ অনুমতি দিন অথবা পোর্টালটি নতুন ট্যাবে খুলে চেষ্টা করুন।`
          : `Google লগইন সম্পন্ন করা যায়নি${suffix}। অনুগ্রহ করে আবার চেষ্টা করুন।`,
        severity: 'error',
        showOpenInNewTab: inIframe,
      };
    }
  }
}

export async function signInWithGoogle() {
  // Keep synchronous call into signInWithPopup with explicit resolver to preserve user gesture
  return signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
}

export async function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function sendCurrentUserVerificationEmail() {
  if (!auth.currentUser) {
    throw new Error('কোনো সক্রিয় Firebase অ্যাকাউন্ট পাওয়া যায়নি।');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function reloadCurrentUser() {
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
  return auth.currentUser;
}

export async function logoutUser() {
  return signOut(auth);
}

export async function testFirestoreConnection(): Promise<{ online: boolean; message?: string }> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { online: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (client is offline).');
      return {
        online: false,
        message: 'ডাটাবেস সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। ইন্টারনেট সংযোগ যাচাই করুন।',
      };
    }
    return { online: true };
  }
}

// Run startup connectivity probe once
void testFirestoreConnection();

export const FIREBASE_CONSOLE_DATA_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
export const FIREBASE_CONSOLE_AUTH_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;
export const FIREBASE_CONSOLE_AUTH_USERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/users`;
export const FIREBASE_CONSOLE_AUTH_DOMAINS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;
