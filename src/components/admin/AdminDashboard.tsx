import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  Database,
  ExternalLink,
  FileSpreadsheet,
  FlaskConical,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  MailCheck,
  Menu,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Users,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../../context/AppContext';
import {
  db,
  FIREBASE_CONSOLE_AUTH_PROVIDERS_URL,
  FIREBASE_CONSOLE_AUTH_USERS_URL,
  handleFirestoreError,
  isPermissionDeniedError,
  isQuotaExceededError,
  OperationType,
} from '../../lib/firebase';
import { formatTimestampBn, isSafeImageSrc, toBnDigits } from '../../lib/utils';
import {
  APPLICANT_STATUS_LABELS,
  EMBLEM_IMAGE_PATH,
  type Applicant,
  type Exam,
  type ExamAttempt,
  type Question,
  type QuestionCategory,
  type QuestionKey,
  type QuestionWithKey,
  type ResultDoc,
} from '../../types';
import { SecureExamEngine } from '../SecureExamEngine';
import { AdminEmailLoginGate } from './AdminEmailLoginGate';
import { ApplicantManagementPanel } from './ApplicantManagementPanel';
import { ExamManagementPanel } from './ExamManagementPanel';
import { LiveMonitoringPanel } from './LiveMonitoringPanel';
import { QuestionBankPanel } from './QuestionBankPanel';
import { RegistrationFormBuilderPanel } from './RegistrationFormBuilderPanel';
import { ReportsPanel } from './ReportsPanel';
import { ResultsManagementPanel } from './ResultsManagementPanel';
import { SystemSettingsPanel } from './SystemSettingsPanel';
import { TestExamPanel } from './TestExamPanel';

type AdminTab =
  | 'dashboard'
  | 'applicants'
  | 'form_builder'
  | 'questions'
  | 'exams'
  | 'monitoring'
  | 'test_exam'
  | 'results'
  | 'reports'
  | 'settings';

interface AdminDashboardProps {
  onBackToPortal: () => void;
}

const TAB_META: Record<AdminTab, { label: string; subtitle: string; icon: React.ComponentType<{ className?: string }> }> = {
  dashboard: {
    label: 'ড্যাশবোর্ড',
    subtitle: 'নিবন্ধন, বাছাই পরীক্ষা ও ফলাফলের সার্বিক পরিসংখ্যান',
    icon: LayoutDashboard,
  },
  applicants: {
    label: 'আবেদনকারী ব্যবস্থাপনা',
    subtitle: 'আবেদন যাচাই, স্ক্রিনিং স্কোর, অনুমোদন, বাতিল, রিসেট ও এক্সেল রিপোর্ট',
    icon: Users,
  },
  form_builder: {
    label: 'ফরম ডিজাইন ও স্কোরিং',
    subtitle: 'একাধিক নিবন্ধন ফরম তৈরি (Google Forms স্টাইল), ফিল্ড দৃশ্যমানতা ও স্কোরিং',
    icon: LayoutTemplate,
  },
  questions: {
    label: 'প্রশ্নব্যাংক',
    subtitle: 'এআই প্রশ্ন তৈরি, ক্যাটাগরি, শ্রেণিভিত্তিক কাঠিন্য ট্যাগ ও এক্সেল আপলোড',
    icon: BookOpen,
  },
  exams: {
    label: 'পরীক্ষা সেটিংস',
    subtitle: 'একাধিক পরীক্ষা তৈরি, স্বয়ংক্রিয় প্রশ্ন বাছাই ও সময়সূচি নিয়ন্ত্রণ',
    icon: Sliders,
  },
  monitoring: {
    label: 'লাইভ পর্যবেক্ষণ',
    subtitle: 'চলমান পরীক্ষার্থীদের রিয়েল-টাইম অবস্থা ও সতর্কতা লগ',
    icon: Activity,
  },
  test_exam: {
    label: 'টেস্ট পরীক্ষা',
    subtitle: 'মূল ডেটা অক্ষুণ্ণ রেখে পরীক্ষামূলক অনলাইন পরীক্ষা যাচাই',
    icon: FlaskConical,
  },
  results: {
    label: 'ফলাফল ও মূল্যায়ন',
    subtitle: 'স্বয়ংক্রিয় ও লিখিত মূল্যায়ন, মেধা তালিকা, কাট-অফ ও প্রকাশনা',
    icon: Award,
  },
  reports: {
    label: 'রিপোর্ট ও ডাউনলোড',
    subtitle: 'এক্সেল/CSV রিপোর্ট ও অপরিবর্তনীয় অডিট লগ',
    icon: FileSpreadsheet,
  },
  settings: {
    label: 'সিস্টেম সেটিংস',
    subtitle: 'কার্যালয়ের তথ্য, নিরাপত্তা নীতিমালা ও অনুমোদিত অ্যাডমিন',
    icon: Settings,
  },
};

const NAV_ORDER: AdminTab[] = [
  'dashboard',
  'applicants',
  'form_builder',
  'questions',
  'exams',
  'monitoring',
  'test_exam',
  'results',
  'reports',
  'settings',
];

const ROLE_LABELS_BN: Record<string, string> = {
  super_admin: 'সুপার অ্যাডমিন',
  admin: 'অ্যাডমিন',
  evaluator: 'মূল্যায়নকারী',
};

export function AdminDashboard({ onBackToPortal }: AdminDashboardProps) {
  const {
    user,
    authReady,
    isAdmin,
    firebaseIsAdmin,
    firebaseAdminReady,
    adminRole,
    adminSession,
    firebaseEmailSyncStatus,
    settings,
    googleAuthLoading,
    connectAdminFirestoreWithGoogle,
    logout,
    logoutAdmin,
    sendAdminVerificationEmail,
    reloadFirebaseSession,
    notify,
    setQuotaExceeded,
  } = useApp();

  const [sendingVerify, setSendingVerify] = useState(false);
  const [reloadingSync, setReloadingSync] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [applicants, setApplicants] = useState<Applicant[]>([]);
  const [questions, setQuestions] = useState<QuestionWithKey[]>([]);
  const [questionCategories, setQuestionCategories] = useState<QuestionCategory[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [results, setResults] = useState<ResultDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const [testSession, setTestSession] = useState<{
    exam: Exam;
    applicant: Applicant;
  } | null>(null);

  const loadAllData = useCallback(async () => {
    if (!authReady || !isAdmin || !firebaseAdminReady) return;
    setLoading(true);
    try {
      const [appSnap, qSnap, keySnap, catSnap, examSnap, attSnap, resSnap] = await Promise.all([
        getDocs(query(collection(db, 'applicants'), limit(500))),
        getDocs(query(collection(db, 'questions'), limit(300))),
        getDocs(query(collection(db, 'questionKeys'), limit(300))),
        getDocs(query(collection(db, 'questionCategories'), limit(100))),
        getDocs(query(collection(db, 'exams'), limit(100))),
        getDocs(query(collection(db, 'examAttempts'), limit(500))),
        getDocs(query(collection(db, 'results'), limit(500))),
      ]);

      const appList: Applicant[] = appSnap.docs.map((d) => ({
        ...(d.data() as Applicant),
        applicantId: d.id,
      }));
      appList.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      });

      const keyMap = new Map<string, QuestionKey>();
      keySnap.docs.forEach((d) => {
        keyMap.set(d.id, d.data() as QuestionKey);
      });

      const qList: QuestionWithKey[] = qSnap.docs.map((d) => {
        const base = d.data() as Question;
        const k = keyMap.get(d.id);
        return {
          ...base,
          id: d.id,
          correctAnswer: k?.correctAnswer ?? '',
          expectedAnswer: k?.expectedAnswer ?? '',
        };
      });
      qList.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      });

      const examList: Exam[] = examSnap.docs.map((d) => ({
        ...(d.data() as Exam),
        id: d.id,
      }));
      examList.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      });

      const attList: ExamAttempt[] = attSnap.docs.map((d) => ({
        ...(d.data() as ExamAttempt),
        attemptId: d.id,
      }));
      attList.sort((a, b) => {
        const ta = a.startedAt?.toMillis?.() ?? 0;
        const tb = b.startedAt?.toMillis?.() ?? 0;
        return tb - ta;
      });

      const resList: ResultDoc[] = resSnap.docs.map((d) => ({
        ...(d.data() as ResultDoc),
        attemptId: d.id,
      }));
      resList.sort((a, b) => b.obtainedMarks - a.obtainedMarks || a.durationSec - b.durationSec);

      const catList: QuestionCategory[] = catSnap.docs.map((d) => ({
        ...(d.data() as QuestionCategory),
        id: d.id,
      }));
      catList.sort((a, b) => a.name.localeCompare(b.name, 'bn'));

      setApplicants(appList);
      setQuestions(qList);
      setQuestionCategories(catList);
      setExams(examList);
      setAttempts(attList);
      setResults(resList);
      setLastSyncedAt(new Date());
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setQuotaExceeded(true);
      } else if (isPermissionDeniedError(err)) {
        notify('ডাটাবেস সেশন অনুমোদিত নয়। অনুগ্রহ করে উপরের নির্দেশনা অনুযায়ী ই-মেইল সাইন-ইন যাচাই করুন।', 'warning');
      } else {
        try {
          handleFirestoreError(err, OperationType.LIST, 'admin_dashboard_batch');
        } catch {
          notify('ড্যাশবোর্ডের তথ্য লোড করতে সমস্যা হয়েছে। পুনরায় রিলোড করুন।', 'error');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [authReady, isAdmin, firebaseAdminReady, notify, setQuotaExceeded]);

  useEffect(() => {
    if (authReady && isAdmin && firebaseAdminReady) {
      void loadAllData();
    }
  }, [authReady, isAdmin, firebaseAdminReady, loadAllData]);

  const stats = useMemo(() => {
    const totalApplicants = applicants.length;
    const pendingApplicants = applicants.filter((a) => a.status === 'pending').length;
    const approvedApplicants = applicants.filter(
      (a) => a.status === 'approved' || a.status === 'shortlisted' || a.status === 'selected'
    ).length;
    const rejectedApplicants = applicants.filter((a) => a.status === 'rejected').length;

    const liveAttempts = attempts.filter((a) => !a.isTestMode);
    const liveParticipants = new Set(liveAttempts.map((a) => a.applicantId)).size;
    const completedAttempts = liveAttempts.filter(
      (a) => a.status === 'submitted' || a.status === 'auto_submitted'
    ).length;
    const pendingEvaluation = liveAttempts.filter(
      (a) =>
        (a.status === 'submitted' ||
          a.status === 'auto_submitted' ||
          a.status === 'disqualified') &&
        !a.evaluated
    ).length;
    const absentCandidates = Math.max(0, approvedApplicants - liveParticipants);

    const liveResults = results.filter((r) => !r.isTestMode);
    const highestScore =
      liveResults.length > 0 ? Math.max(...liveResults.map((r) => r.obtainedMarks)) : 0;
    const averageScore =
      liveResults.length > 0
        ? liveResults.reduce((acc, r) => acc + r.obtainedMarks, 0) / liveResults.length
        : 0;

    const selectedFromResults = new Set(
      liveResults.filter((r) => r.selectionStatus === 'selected').map((r) => r.applicantId)
    );
    const selectedFromApplicants = new Set(
      applicants.filter((a) => a.status === 'selected').map((a) => a.applicantId)
    );
    const selectedUnion = new Set([...selectedFromResults, ...selectedFromApplicants]);

    const statusChart = [
      { name: 'অপেক্ষমাণ', count: pendingApplicants, color: '#D97706' },
      {
        name: 'অনুমোদিত',
        count: applicants.filter((a) => a.status === 'approved').length,
        color: '#0F294A',
      },
      {
        name: 'সংক্ষিপ্ত',
        count: applicants.filter((a) => a.status === 'shortlisted').length,
        color: '#0369A1',
      },
      { name: 'নির্বাচিত', count: selectedFromApplicants.size, color: '#15803D' },
      { name: 'বাতিল', count: rejectedApplicants, color: '#B91C1C' },
    ];

    const bands = [
      { range: '০–২০%', count: 0 },
      { range: '২১–৪০%', count: 0 },
      { range: '৪১–৬০%', count: 0 },
      { range: '৬১–৮০%', count: 0 },
      { range: '৮১–১০০%', count: 0 },
    ];
    liveResults.forEach((r) => {
      const p = r.percentage;
      if (p <= 20) bands[0].count += 1;
      else if (p <= 40) bands[1].count += 1;
      else if (p <= 60) bands[2].count += 1;
      else if (p <= 80) bands[3].count += 1;
      else bands[4].count += 1;
    });

    const activeLiveNow = liveAttempts.filter(
      (a) => a.status === 'in_progress' || a.status === 'warning'
    ).length;

    return {
      totalApplicants,
      pendingApplicants,
      approvedApplicants,
      rejectedApplicants,
      liveParticipants,
      completedAttempts,
      absentCandidates,
      highestScore,
      averageScore,
      selectedTrainees: selectedUnion.size,
      pendingEvaluation,
      activeLiveNow,
      liveResultsCount: liveResults.length,
      statusChart,
      scoreBands: bands,
    };
  }, [applicants, attempts, results]);

  const logoSrc = isSafeImageSrc(settings.logoUrl) ? settings.logoUrl : EMBLEM_IMAGE_PATH;

  // Test Exam Mode Active Screen
  if (testSession && user && isAdmin) {
    return (
      <SecureExamEngine
        exam={testSession.exam}
        applicant={testSession.applicant}
        isTestMode
        onExit={() => {
          setTestSession(null);
          void loadAllData();
        }}
      />
    );
  }

  // Auth loading state
  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] px-4">
        <div className="text-center">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-[#0F294A] border-t-transparent" />
          <p className="text-sm font-medium text-slate-600">অ্যাডমিন সেশন যাচাই করা হচ্ছে...</p>
        </div>
      </div>
    );
  }

  // Strictly block regular/student Firebase users from entering Admin Panel or even the Admin login gate
  if (user && !firebaseIsAdmin && firebaseEmailSyncStatus !== 'unverified_email') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] px-4 py-10">
        <div className="w-full max-w-md rounded-xl border border-red-200 bg-white p-7 shadow-sm text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-[#B91C1C]">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-[#0F294A]">
              অ্যাডমিন প্যানেলে প্রবেশাধিকার বন্ধ
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              আপনি বর্তমানে একটি সাধারণ ইউজার/শিক্ষার্থী ই-মেইল (
              <span className="font-mono font-semibold text-slate-900">
                {user.email || 'অজানা'}
              </span>
              ) দিয়ে লগইন অবস্থায় আছেন। ইউজার ই-মেইল দিয়ে অ্যাডমিন প্যানেলে প্রবেশ করা যায় না।
            </p>
          </div>
          <div className="space-y-2.5 pt-2">
            <button
              type="button"
              onClick={onBackToPortal}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F294A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173B66]"
            >
              <ArrowLeft className="h-4 w-4" />
              আবেদনকারী পোর্টালে ফিরে যান
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              ইউজার সেশন থেকে লগআউট করে অ্যাডমিন লগইনে যান
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Admin ID + Password Login Gate
  if (!isAdmin || !adminSession) {
    return <AdminEmailLoginGate logoSrc={logoSrc} onBackToPortal={onBackToPortal} />;
  }

  const CurrentMeta = TAB_META[activeTab];

  const kpiCards: { label: string; value: string; tone?: string }[] = [
    {
      label: 'মোট আবেদনকারী',
      value: firebaseAdminReady ? toBnDigits(stats.totalApplicants) : '—',
    },
    {
      label: 'নতুন আবেদন',
      value: firebaseAdminReady ? toBnDigits(stats.pendingApplicants) : '—',
      tone:
        firebaseAdminReady && stats.pendingApplicants > 0 ? 'text-amber-700' : 'text-slate-900',
    },
    {
      label: 'অনুমোদিত আবেদনকারী',
      value: firebaseAdminReady ? toBnDigits(stats.approvedApplicants) : '—',
      tone: 'text-[#0F294A]',
    },
    {
      label: 'বাতিল আবেদনকারী',
      value: firebaseAdminReady ? toBnDigits(stats.rejectedApplicants) : '—',
      tone:
        firebaseAdminReady && stats.rejectedApplicants > 0 ? 'text-[#B91C1C]' : 'text-slate-900',
    },
    {
      label: 'পরীক্ষায় অংশগ্রহণকারী',
      value: firebaseAdminReady ? toBnDigits(stats.liveParticipants) : '—',
    },
    {
      label: 'পরীক্ষা সম্পন্নকারী',
      value: firebaseAdminReady ? toBnDigits(stats.completedAttempts) : '—',
      tone: 'text-[#15803D]',
    },
    {
      label: 'অনুপস্থিত পরীক্ষার্থী',
      value: firebaseAdminReady ? toBnDigits(stats.absentCandidates) : '—',
    },
    {
      label: 'সর্বোচ্চ নম্বর',
      value:
        firebaseAdminReady && stats.liveResultsCount > 0
          ? toBnDigits(stats.highestScore.toFixed(1))
          : '—',
      tone: 'text-[#0F294A]',
    },
    {
      label: 'গড় নম্বর',
      value:
        firebaseAdminReady && stats.liveResultsCount > 0
          ? toBnDigits(stats.averageScore.toFixed(1))
          : '—',
    },
    {
      label: 'নির্বাচিত প্রশিক্ষণার্থী',
      value: firebaseAdminReady ? toBnDigits(stats.selectedTrainees) : '—',
      tone: 'text-[#15803D]',
    },
  ];

  const getTabCount = (tab: AdminTab): string | null => {
    if (tab === 'applicants' && stats.pendingApplicants > 0) {
      return toBnDigits(stats.pendingApplicants);
    }
    if (tab === 'questions' && questions.length > 0) {
      return toBnDigits(questions.length);
    }
    if (tab === 'monitoring' && stats.activeLiveNow > 0) {
      return toBnDigits(stats.activeLiveNow);
    }
    if (tab === 'results' && stats.pendingEvaluation > 0) {
      return toBnDigits(stats.pendingEvaluation);
    }
    return null;
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-[#0F294A] text-white">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={logoSrc}
            alt="লোগো"
            className="h-10 w-10 shrink-0 rounded-full border border-white/25 bg-white object-cover"
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-bold leading-tight">অ্যাডমিন প্যানেল</p>
            <p className="truncate text-[11px] text-slate-300">{settings.officeName}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white lg:hidden"
          aria-label="মেনু বন্ধ করুন"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {NAV_ORDER.map((tab) => {
          const meta = TAB_META[tab];
          const Icon = meta.icon;
          const isActive = activeTab === tab;
          const count = getTabCount(tab);
          return (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setActiveTab(tab);
                setSidebarOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-white text-[#0F294A] font-semibold'
                  : 'text-slate-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{meta.label}</span>
              </span>
              {count && (
                <span
                  className={`ml-2 text-xs tabular-nums ${
                    isActive ? 'text-[#0F294A]/80 font-bold' : 'text-slate-300'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-3 space-y-2">
        <div className="rounded-lg bg-white/5 px-3 py-2.5">
          <p className="truncate text-xs font-semibold text-white">
            {firebaseAdminReady &&
            user?.email?.toLowerCase() === adminSession.email.toLowerCase() &&
            user?.displayName
              ? user.displayName
              : 'উপজেলা আইসিটি কর্মকর্তা'}
          </p>
          <p className="truncate text-[11px] text-slate-300">
            {ROLE_LABELS_BN[adminRole || 'super_admin'] || 'অ্যাডমিন'} · আইডি: {adminSession.email}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onBackToPortal}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-white/20 px-2.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            পোর্টাল
          </button>
          <button
            type="button"
            onClick={() => void logoutAdmin()}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-white/20 px-2.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
          >
            <LogOut className="h-3.5 w-3.5" />
            লগআউট
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F4F6F9] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:block lg:w-[264px] lg:shrink-0">
        <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 w-[272px] max-w-[85vw] h-full shadow-xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white">
          <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 lg:hidden"
                aria-label="মেনু খুলুন"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-lg font-bold text-[#0F294A]">
                  {CurrentMeta.label}
                </h1>
                <p className="hidden truncate text-xs text-slate-500 sm:block">
                  {CurrentMeta.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {lastSyncedAt && (
                <span className="hidden text-xs text-slate-400 tabular-nums xl:inline">
                  হালনাগাদ: {formatTimestampBn(lastSyncedAt)}
                </span>
              )}
              <button
                type="button"
                onClick={() => void loadAllData()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{loading ? 'লোড হচ্ছে...' : 'রিলোড'}</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          <div className="mx-auto max-w-7xl">
            {!firebaseAdminReady && (
              <div className="no-print mb-5 rounded-xl border border-amber-200 bg-amber-50/90 p-4 text-xs text-amber-950">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-2.5">
                    {firebaseEmailSyncStatus === 'unverified_email' ? (
                      <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    ) : (
                      <Database className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    )}
                    <div className="space-y-1 leading-relaxed">
                      <p className="font-bold text-amber-950">
                        {firebaseEmailSyncStatus === 'unverified_email'
                          ? 'ডাটাবেস সংযোগের জন্য ই-মেইল ভেরিফিকেশন বাকি আছে'
                          : 'Cloud Firestore লাইভ ডাটাবেস সংযোগ সক্রিয় করুন'}
                      </p>
                      {firebaseEmailSyncStatus === 'unverified_email' ? (
                        <p>
                          আপনি অ্যাডমিন আইডি দিয়ে লগইন করেছেন, তবে সংরক্ষিত আবেদনকারী ও প্রশ্নব্যাংক
                          লোড করতে{' '}
                          <span className="font-mono font-semibold">{adminSession.email}</span>{' '}
                          ঠিকানাটি একবার যাচাই (verify) করতে হবে। আপনার পূর্বের সকল তথ্য ডাটাবেসে সুরক্ষিত আছে।
                        </p>
                      ) : (
                        <p>
                          অ্যাডমিন প্যানেল চালু হয়েছে এবং আপনার পূর্বের সংরক্ষিত সকল প্রশ্নব্যাংক ও
                          আবেদনকারী ডাটাবেসে সুরক্ষিত আছে। লাইভ তথ্য লোড করতে নিচের বাটনে ক্লিক করে{' '}
                          <span className="font-mono font-semibold">{adminSession.email}</span> দিয়ে
                          ডাটাবেস সংযুক্ত করুন অথবা Firebase Console-এ Email/Password চালু করুন।
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {firebaseEmailSyncStatus === 'unverified_email' ? (
                      <>
                        <button
                          type="button"
                          disabled={sendingVerify}
                          onClick={async () => {
                            setSendingVerify(true);
                            try {
                              await sendAdminVerificationEmail();
                            } finally {
                              setSendingVerify(false);
                            }
                          }}
                          className="rounded-lg bg-[#0F294A] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#173B66] disabled:opacity-60"
                        >
                          {sendingVerify ? 'পাঠানো হচ্ছে...' : 'ভেরিফিকেশন ই-মেইল পাঠান'}
                        </button>
                        <button
                          type="button"
                          disabled={reloadingSync}
                          onClick={async () => {
                            setReloadingSync(true);
                            try {
                              const ok = await reloadFirebaseSession();
                              if (ok) void loadAllData();
                            } finally {
                              setReloadingSync(false);
                            }
                          }}
                          className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-60"
                        >
                          {reloadingSync ? 'যাচাই হচ্ছে...' : 'পুনরায় যাচাই করুন'}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={googleAuthLoading}
                          onClick={async () => {
                            const ok = await connectAdminFirestoreWithGoogle();
                            if (ok) void loadAllData();
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#173B66] disabled:opacity-60"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {googleAuthLoading
                            ? 'সংযুক্ত হচ্ছে...'
                            : `Google (${adminSession.email}) দিয়ে ডাটাবেস সংযুক্ত করুন`}
                        </button>
                        <a
                          href={FIREBASE_CONSOLE_AUTH_PROVIDERS_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-950 hover:bg-amber-100"
                        >
                          ১. Email/Password
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <a
                          href={FIREBASE_CONSOLE_AUTH_USERS_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-950 hover:bg-amber-100"
                        >
                          ২. অ্যাডমিন ইউজার
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'dashboard' && (
              <div className="space-y-6">
                {/* Clean operational policy line (unboxed metadata separated by ·) */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>
                      নিবন্ধন:{' '}
                      <strong className={settings.registrationOpen ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                        {settings.registrationOpen ? 'চালু' : 'বন্ধ'}
                      </strong>
                    </span>
                    <span className="text-slate-300">·</span>
                    <span>
                      অনলাইন পরীক্ষা:{' '}
                      <strong className={settings.examOpen ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                        {settings.examOpen ? 'চালু' : 'বন্ধ'}
                      </strong>
                    </span>
                    <span className="text-slate-300">·</span>
                    <span>
                      ফলাফল:{' '}
                      <strong className={settings.resultsPublished ? 'text-[#15803D]' : 'text-slate-700'}>
                        {settings.resultsPublished ? 'প্রকাশিত' : 'অপ্রকাশিত'}
                      </strong>
                    </span>
                    <span className="text-slate-300">·</span>
                    <span>
                      OTP যাচাই:{' '}
                      <strong className="text-slate-800">
                        {settings.otpRequired ? 'সক্রিয়' : 'ঐচ্ছিক'}
                      </strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('settings')}
                    className="font-semibold text-[#0F294A] hover:underline"
                  >
                    নীতিমালা পরিবর্তন →
                  </button>
                </div>

                {/* 10 Summary KPI Cards */}
                <section aria-label="সারসংক্ষেপ পরিসংখ্যান">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                    {kpiCards.map((card) => (
                      <div
                        key={card.label}
                        className="rounded-xl border border-slate-200 bg-white px-4 py-4"
                      >
                        <p className="text-xs font-medium text-slate-500">{card.label}</p>
                        <p
                          className={`mt-2 text-2xl font-bold tabular-nums ${
                            card.tone || 'text-slate-900'
                          }`}
                        >
                          {card.value}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Quick Admin Shortcuts */}
                <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <button
                    type="button"
                    onClick={() => setActiveTab('applicants')}
                    className="group flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-[#0F294A]/40"
                  >
                    <div>
                      <p className="text-xs text-slate-500">যাচাই অপেক্ষমাণ</p>
                      <p className="mt-0.5 text-sm font-bold text-slate-900">
                        {firebaseAdminReady
                          ? `${toBnDigits(stats.pendingApplicants)} টি আবেদন দেখুন`
                          : 'ডাটাবেস সংযোগের অপেক্ষায়'}
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-[#0F294A]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('questions')}
                    className="group flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-[#0F294A]/40"
                  >
                    <div>
                      <p className="text-xs text-slate-500">
                        {firebaseAdminReady
                          ? `মোট প্রশ্ন ${toBnDigits(questions.length)} টি`
                          : 'প্রশ্নব্যাংক (সংযোগ প্রয়োজন)'}
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-slate-900">
                        এক্সেল থেকে প্রশ্ন আপলোড
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-[#0F294A]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('results')}
                    className="group flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-[#0F294A]/40"
                  >
                    <div>
                      <p className="text-xs text-slate-500">মূল্যায়ন অপেক্ষমাণ</p>
                      <p className="mt-0.5 text-sm font-bold text-slate-900">
                        {firebaseAdminReady
                          ? `${toBnDigits(stats.pendingEvaluation)} টি উত্তরপত্র যাচাই`
                          : 'ডাটাবেস সংযোগের অপেক্ষায়'}
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-[#0F294A]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('test_exam')}
                    className="group flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-[#0F294A]/40"
                  >
                    <div>
                      <p className="text-xs text-slate-500">
                        {firebaseAdminReady
                          ? `সক্রিয় পরীক্ষা ${toBnDigits(exams.filter((e) => e.isActive).length)} টি`
                          : 'পরীক্ষা (সংযোগ প্রয়োজন)'}
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-slate-900">
                        টেস্ট পরীক্ষা পরিচালনা
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-[#0F294A]" />
                  </button>
                </section>

                {/* Analytics Charts */}
                <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="mb-4 flex items-center gap-2">
                      <BarChart3 className="h-4 w-4 text-[#0F294A]" />
                      <h2 className="text-sm font-bold text-slate-900">
                        আবেদনকারীর অবস্থা ভিত্তিক বিশ্লেষণ
                      </h2>
                    </div>
                    {!firebaseAdminReady ? (
                      <div className="flex h-56 items-center justify-center rounded-lg bg-slate-50 px-4 text-center text-xs text-slate-500">
                        উপরে থেকে Cloud Firestore ডাটাবেস সংযুক্ত করলে সংরক্ষিত আবেদনকারীর তথ্য লোড হবে।
                      </div>
                    ) : applicants.length === 0 ? (
                      <div className="flex h-56 items-center justify-center rounded-lg bg-slate-50 text-xs text-slate-500">
                        এখনো কোনো আবেদন জমা পড়েনি।
                      </div>
                    ) : (
                      <div className="h-56 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={stats.statusChart} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                            <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#334155' }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                            <Tooltip
                              formatter={(value) => [toBnDigits(String(value ?? 0)) + ' জন', 'সংখ্যা']}
                            />
                            <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={44}>
                              {stats.statusChart.map((entry) => (
                                <Cell key={entry.name} fill={entry.color} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="mb-4 flex items-center gap-2">
                      <ClipboardCheck className="h-4 w-4 text-[#0F294A]" />
                      <h2 className="text-sm font-bold text-slate-900">
                        বাছাই পরীক্ষার শতকরা নম্বর বণ্টন
                      </h2>
                    </div>
                    {!firebaseAdminReady ? (
                      <div className="flex h-56 items-center justify-center rounded-lg bg-slate-50 px-4 text-center text-xs text-slate-500">
                        ডাটাবেস সংযুক্ত হলে ফলাফলের নম্বর বণ্টন প্রদর্শিত হবে।
                      </div>
                    ) : stats.liveResultsCount === 0 ? (
                      <div className="flex h-56 items-center justify-center rounded-lg bg-slate-50 text-xs text-slate-500">
                        মূল্যায়িত ফলাফল তৈরি হলে এখানে নম্বর বণ্টন দেখাবে।
                      </div>
                    ) : (
                      <div className="h-56 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={stats.scoreBands} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                            <XAxis dataKey="range" tick={{ fontSize: 12, fill: '#334155' }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                            <Tooltip
                              formatter={(value) => [toBnDigits(String(value ?? 0)) + ' জন', 'পরীক্ষার্থী']}
                            />
                            <Bar dataKey="count" fill="#0F294A" radius={[4, 4, 0, 0]} maxBarSize={44} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>
                </section>

                {/* Recent Applicants Snapshot */}
                <section className="rounded-xl border border-slate-200 bg-white">
                  <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                    <h2 className="text-sm font-bold text-slate-900">সাম্প্রতিক আবেদনসমূহ</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('applicants')}
                      className="text-xs font-semibold text-[#0F294A] hover:underline"
                    >
                      সব আবেদন দেখুন →
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                        <tr>
                          <th className="px-5 py-2.5">আবেদন আইডি</th>
                          <th className="px-5 py-2.5">পূর্ণ নাম</th>
                          <th className="px-5 py-2.5">মোবাইল</th>
                          <th className="px-5 py-2.5">সর্বশেষ শিক্ষাগত যোগ্যতা</th>
                          <th className="px-5 py-2.5">কম্পিউটার</th>
                          <th className="px-5 py-2.5">অবস্থা</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {!firebaseAdminReady ? (
                          <tr>
                            <td colSpan={6} className="px-5 py-8 text-center text-xs text-slate-500">
                              লাইভ ডাটাবেস সংযুক্ত না থাকায় আবেদনকারীর তালিকা এখন প্রদর্শিত হচ্ছে না।
                            </td>
                          </tr>
                        ) : applicants.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-5 py-8 text-center text-xs text-slate-500">
                              এখনো কোনো আবেদনকারী নিবন্ধিত হননি।
                            </td>
                          </tr>
                        ) : (
                          applicants.slice(0, 6).map((app) => {
                            const statusTone =
                              app.status === 'selected' || app.status === 'approved'
                                ? 'text-[#15803D]'
                                : app.status === 'rejected'
                                  ? 'text-[#B91C1C]'
                                  : app.status === 'shortlisted'
                                    ? 'text-[#0369A1]'
                                    : 'text-amber-700';
                            return (
                              <tr key={app.applicantId} className="hover:bg-slate-50/70">
                                <td className="px-5 py-3 font-mono text-xs text-slate-700">
                                  {app.applicantId}
                                </td>
                                <td className="px-5 py-3 font-medium text-slate-900">
                                  {app.fullName}
                                </td>
                                <td className="px-5 py-3 tabular-nums text-xs text-slate-700">
                                  {toBnDigits(app.mobile)}
                                </td>
                                <td className="px-5 py-3 text-xs text-slate-600">
                                  {app.latestEducation}
                                </td>
                                <td className="px-5 py-3 text-xs text-slate-600">
                                  {app.deviceOwnership}
                                </td>
                                <td className={`px-5 py-3 text-xs font-semibold ${statusTone}`}>
                                  {APPLICANT_STATUS_LABELS[app.status]}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}

            {activeTab === 'applicants' && (
              <ApplicantManagementPanel
                applicants={applicants}
                attempts={attempts}
                onRefresh={loadAllData}
              />
            )}

            {activeTab === 'form_builder' && (
              <RegistrationFormBuilderPanel applicants={applicants} />
            )}

            {activeTab === 'questions' && (
              <QuestionBankPanel
                questions={questions}
                savedCategories={questionCategories}
                onRefresh={loadAllData}
              />
            )}

            {activeTab === 'exams' && (
              <ExamManagementPanel
                exams={exams}
                questions={questions}
                onRefresh={loadAllData}
              />
            )}

            {activeTab === 'monitoring' && (
              <LiveMonitoringPanel
                applicants={applicants}
                exams={exams}
                questions={questions}
                onRefresh={loadAllData}
              />
            )}

            {activeTab === 'test_exam' && (
              <TestExamPanel
                exams={exams}
                attempts={attempts}
                results={results}
                questions={questions}
                onLaunchTest={(exam, mockApplicant) =>
                  setTestSession({ exam, applicant: mockApplicant })
                }
                onRefresh={loadAllData}
              />
            )}

            {activeTab === 'results' && (
              <ResultsManagementPanel
                results={results}
                attempts={attempts}
                applicants={applicants}
                exams={exams}
                questions={questions}
                onRefresh={loadAllData}
              />
            )}

            {activeTab === 'reports' && (
              <ReportsPanel
                applicants={applicants}
                results={results}
                questions={questions}
              />
            )}

            {activeTab === 'settings' && <SystemSettingsPanel />}
          </div>
        </main>
      </div>
    </div>
  );
}
