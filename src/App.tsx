import { useEffect, useState } from 'react';
import { AlertTriangle, ExternalLink } from 'lucide-react';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StudentPortal } from './components/StudentPortal';
import { AppProvider, useApp } from './context/AppContext';
import { FIREBASE_CONSOLE_DATA_URL, testFirestoreConnection } from './lib/firebase';

type PortalMode = 'student' | 'admin';

function readInitialPortal(): PortalMode {
  if (typeof window === 'undefined') return 'student';
  const hash = window.location.hash.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  if (hash.startsWith('#/admin') || hash === '#admin' || params.get('portal') === 'admin') {
    return 'admin';
  }
  return 'student';
}

function readInitialFormId(): string | null {
  if (typeof window === 'undefined') return null;
  const searchParams = new URLSearchParams(window.location.search);
  const fromSearch = searchParams.get('form');
  if (fromSearch && /^[a-zA-Z0-9_-]{1,80}$/.test(fromSearch)) return fromSearch;
  const hash = window.location.hash || '';
  const qIdx = hash.indexOf('?');
  if (qIdx >= 0) {
    const hashParams = new URLSearchParams(hash.slice(qIdx + 1));
    const fromHash = hashParams.get('form');
    if (fromHash && /^[a-zA-Z0-9_-]{1,80}$/.test(fromHash)) return fromHash;
  }
  return null;
}

function AppShell() {
  const { quotaExceeded, setQuotaExceeded, notify } = useApp();
  const [portal, setPortal] = useState<PortalMode>(readInitialPortal);
  const [initialFormId, setInitialFormId] = useState<string | null>(readInitialFormId);

  useEffect(() => {
    const onHashChange = () => {
      setPortal(readInitialPortal());
      setInitialFormId(readInitialFormId());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    let active = true;
    void testFirestoreConnection().then((res) => {
      if (active && !res.online && res.message) {
        notify(res.message, 'warning');
      }
    });
    return () => {
      active = false;
    };
  }, [notify]);

  const openAdmin = () => {
    setPortal('admin');
    if (window.location.hash !== '#/admin') {
      window.history.pushState(null, '', '#/admin');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openStudent = () => {
    setPortal('student');
    if (window.location.hash) {
      window.history.pushState(null, '', window.location.pathname);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      {quotaExceeded && (
        <div className="no-print border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                দৈনিক Firestore ডেটাবেস কোটা সীমায় পৌঁছেছে। কোটা রিসেট না হওয়া পর্যন্ত কিছু তথ্য লোড নাও হতে পারে।
              </span>
            </div>
            <div className="flex items-center gap-3">
              <a
                href={FIREBASE_CONSOLE_DATA_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#0F294A] underline"
              >
                Firebase Console
                <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={() => setQuotaExceeded(false)}
                className="font-semibold text-amber-900 hover:underline"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {portal === 'admin' ? (
        <AdminDashboard onBackToPortal={openStudent} />
      ) : (
        <StudentPortal onOpenAdmin={openAdmin} initialFormId={initialFormId} />
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </ErrorBoundary>
  );
}
