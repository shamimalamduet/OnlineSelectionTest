import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  LogOut,
  Play,
  Printer,
  Shield,
  User as UserIcon,
} from 'lucide-react';
import { db, handleFirestoreError, isQuotaExceededError, OperationType } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import {
  APPLICANT_STATUS_LABELS,
  ATTEMPT_STATUS_LABELS,
  EMBLEM_IMAGE_PATH,
  HERO_IMAGE_PATH,
  SELECTION_STATUS_LABELS,
  type Applicant,
  type Exam,
  type ExamAttempt,
  type ResultDoc,
} from '../types';
import { formatDateBn, isSafeImageSrc, toBnDigits } from '../lib/utils';
import { GoogleAuthErrorAlert } from './GoogleAuthErrorAlert';
import { StudentRegistrationForm } from './StudentRegistrationForm';
import { PrintableApplicationSummary } from './PrintableApplicationSummary';
import { PrintableResultCard } from './PrintableResultCard';
import { SecureExamEngine } from './SecureExamEngine';

type PortalView = 'home' | 'register' | 'dashboard';

interface StudentPortalProps {
  onOpenAdmin: () => void;
  initialFormId?: string | null;
}

export function StudentPortal({ onOpenAdmin, initialFormId }: StudentPortalProps) {
  const {
    user,
    authReady,
    isAdmin,
    settings,
    formConfig,
    registrationForms,
    googleAuthLoading,
    lastGoogleAuthError,
    clearGoogleAuthError,
    loginWithGoogle,
    logout,
    setQuotaExceeded,
  } = useApp();

  const [view, setView] = useState<PortalView>(initialFormId ? 'register' : 'home');
  const [selectedFormId, setSelectedFormId] = useState<string | null>(initialFormId || null);

  useEffect(() => {
    if (initialFormId) {
      setSelectedFormId(initialFormId);
      setView('register');
    }
  }, [initialFormId]);

  const activeRegForm =
    (selectedFormId ? registrationForms.find((f) => f.id === selectedFormId) : null) ||
    registrationForms.find((f) => f.isDefault) ||
    registrationForms[0] ||
    null;

  const missingRequestedForm =
    Boolean(selectedFormId) &&
    registrationForms.length > 0 &&
    !registrationForms.some((f) => f.id === selectedFormId);
  const [loadingData, setLoadingData] = useState(false);
  const [myApplicant, setMyApplicant] = useState<Applicant | null>(null);
  const [myPhoto, setMyPhoto] = useState<string | null>(null);
  const [activeExams, setActiveExams] = useState<Exam[]>([]);
  const [myAttempts, setMyAttempts] = useState<ExamAttempt[]>([]);
  const [myResults, setMyResults] = useState<ResultDoc[]>([]);

  const [showPrintSummary, setShowPrintSummary] = useState(false);
  const [printResult, setPrintResult] = useState<ResultDoc | null>(null);
  const [activeExamSession, setActiveExamSession] = useState<{
    exam: Exam;
    existingAttempt: ExamAttempt | null;
  } | null>(null);

  const [publicActiveExams, setPublicActiveExams] = useState<Exam[]>([]);
  const [guestModalExam, setGuestModalExam] = useState<Exam | null>(null);
  const [guestName, setGuestName] = useState('');
  const [guestMobile, setGuestMobile] = useState('');
  const [guestError, setGuestError] = useState('');

  useEffect(() => {
    let active = true;
    void getDocs(query(collection(db, 'exams'), where('isActive', '==', true), limit(20)))
      .then((snap) => {
        if (!active) return;
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Exam, 'id'>) }));
        setPublicActiveExams(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleStartGuestExam = (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestModalExam) return;
    const name = guestName.trim();
    const mob = guestMobile.replace(/\D/g, '');
    if (!name || mob.length < 10) {
      setGuestError('অনুগ্রহ করে আপনার সঠিক নাম ও সচল মোবাইল নম্বর (কমপক্ষে ১০ ডিজিট) লিখুন।');
      return;
    }
    const guestApplicant: Applicant = {
      applicantId: `guest_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ownerUid: user?.uid || 'guest_user',
      fullName: name,
      fatherName: '',
      motherName: '',
      dateOfBirth: '2000-01-01',
      gender: '',
      mobile: mob,
      normalizedMobile: mob,
      presentAddress: '',
      permanentAddress: '',
      upazila: 'আখাউড়া',
      district: 'ব্রাহ্মণবাড়িয়া',
      qualifications: [],
      latestEducation: 'প্রযোজ্য নয়',
      institutionName: '',
      passingYear: '',
      deviceOwnership: 'Laptop আছে',
      regularComputerUse: 'হ্যাঁ',
      computerExperience: 'মাঝারি',
      banglaTyping: 'হ্যাঁ',
      englishTyping: 'হ্যাঁ',
      englishTypingSpeed: '২০–৩০ WPM',
      skills: {
        msWord: 'হ্যাঁ',
        msExcel: 'হ্যাঁ',
        sendEmail: 'হ্যাঁ',
        internetBrowsing: 'হ্যাঁ',
        googleDrive: 'হ্যাঁ',
        priorOnlineTraining: 'না',
        priorFreelancing: 'না',
        knowMarketplaces: 'হ্যাঁ',
        knowFreelancingFields: 'হ্যাঁ',
      },
      commitment: {
        full30Days: 'হ্যাঁ',
        punctualDaily: 'হ্যাঁ',
        regularPractice: 'হ্যাঁ',
        fourToSixHours: 'হ্যাঁ',
        regularClassPledge: 'হ্যাঁ',
        useOwnComputer: 'হ্যাঁ',
        continueFreelancing: 'হ্যাঁ',
      },
      declarationAccepted: true,
      status: 'approved',
    };

    setGuestModalExam(null);
    setGuestName('');
    setGuestMobile('');
    setGuestError('');
    setMyApplicant(guestApplicant);
    setActiveExamSession({
      exam: guestModalExam,
      existingAttempt: null,
    });
  };

  const loadCandidateData = useCallback(async () => {
    if (!user || !user.emailVerified) {
      setMyApplicant(null);
      setMyPhoto(null);
      setActiveExams([]);
      setMyAttempts([]);
      setMyResults([]);
      return;
    }

    setLoadingData(true);
    try {
      const appSnap = await getDocs(
        query(collection(db, 'applicants'), where('ownerUid', '==', user.uid), limit(5))
      );
      const foundApp = appSnap.docs[0]
        ? (appSnap.docs[0].data() as Applicant)
        : null;
      setMyApplicant(foundApp);

      if (foundApp?.hasPhoto) {
        try {
          const photoSnap = await getDoc(
            doc(db, 'applicants', foundApp.applicantId, 'private', 'photo')
          );
          if (photoSnap.exists()) {
            setMyPhoto((photoSnap.data() as { photoDataUrl?: string }).photoDataUrl || null);
          }
        } catch {
          setMyPhoto(null);
        }
      } else {
        setMyPhoto(null);
      }

      const [examsSnap, attemptsSnap, resultsSnap] = await Promise.all([
        getDocs(query(collection(db, 'exams'), where('isActive', '==', true), limit(20))),
        getDocs(
          query(collection(db, 'examAttempts'), where('ownerUid', '==', user.uid), limit(30))
        ),
        getDocs(
          query(
            collection(db, 'results'),
            where('ownerUid', '==', user.uid),
            where('isPublished', '==', true),
            where('isTestMode', '==', false),
            limit(20)
          )
        ),
      ]);

      setActiveExams(
        examsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Exam, 'id'>) }))
      );
      setMyAttempts(
        attemptsSnap.docs
          .map((d) => d.data() as ExamAttempt)
          .filter((a) => !a.isTestMode)
      );
      setMyResults(resultsSnap.docs.map((d) => d.data() as ResultDoc));
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setQuotaExceeded(true);
      } else {
        handleFirestoreError(err, OperationType.LIST, 'applicants');
      }
    } finally {
      setLoadingData(false);
    }
  }, [user, setQuotaExceeded]);

  useEffect(() => {
    if (authReady && user) {
      void loadCandidateData();
    } else if (authReady && !user) {
      setMyApplicant(null);
      setMyPhoto(null);
    }
  }, [authReady, user, loadCandidateData]);

  // If currently taking an exam, show the dedicated distraction-free full viewport exam interface
  if (activeExamSession && myApplicant) {
    return (
      <SecureExamEngine
        exam={activeExamSession.exam}
        applicant={myApplicant}
        existingAttempt={activeExamSession.existingAttempt}
        onExit={() => {
          setActiveExamSession(null);
          void loadCandidateData();
        }}
      />
    );
  }

  const logoSrc = isSafeImageSrc(settings.logoUrl) ? settings.logoUrl : EMBLEM_IMAGE_PATH;

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F7FA] text-slate-900">
      {/* Strictly 3-zone Top Bar Contract */}
      <header className="no-print bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setView('home')}
            className="text-base sm:text-lg font-bold tracking-tight text-[#0F294A] whitespace-nowrap shrink-0 text-left"
          >
            আখাউড়া আইসিটি পোর্টাল
          </button>

          {/* Zone 2: 4 concise single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setView('home')}
              className={`hover:text-[#0F294A] transition-colors whitespace-nowrap shrink-0 ${
                view === 'home' ? 'text-[#0F294A] font-semibold underline underline-offset-8' : ''
              }`}
            >
              মূল পাতা
            </button>
            <button
              type="button"
              onClick={() => setView('register')}
              className={`hover:text-[#0F294A] transition-colors whitespace-nowrap shrink-0 ${
                view === 'register'
                  ? 'text-[#0F294A] font-semibold underline underline-offset-8'
                  : ''
              }`}
            >
              নিবন্ধন
            </button>
            <button
              type="button"
              disabled={googleAuthLoading}
              onClick={async () => {
                if (!user || !user.emailVerified) {
                  const u = await loginWithGoogle();
                  if (u) setView('dashboard');
                } else {
                  setView('dashboard');
                }
              }}
              className={`hover:text-[#0F294A] transition-colors whitespace-nowrap shrink-0 ${
                view === 'dashboard'
                  ? 'text-[#0F294A] font-semibold underline underline-offset-8'
                  : ''
              }`}
            >
              পরীক্ষা ও ফলাফল
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="hover:text-[#0F294A] transition-colors whitespace-nowrap shrink-0"
              >
                অ্যাডমিন প্যানেল
              </button>
            )}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            {user && user.emailVerified ? (
              <button
                type="button"
                onClick={() => setView('dashboard')}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] transition-colors whitespace-nowrap shrink-0"
              >
                আমার ড্যাশবোর্ড
              </button>
            ) : (
              <button
                type="button"
                disabled={googleAuthLoading}
                onClick={() => void loginWithGoogle()}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {googleAuthLoading ? 'অপেক্ষা করুন...' : 'লগইন করুন'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {view === 'home' && (
          <>
            {/* Hero Split Section */}
            <section className="bg-white border-b border-slate-200">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
                  <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
                    <div className="flex items-center gap-3.5">
                      <img
                        src={logoSrc}
                        alt="উপজেলা আইসিটি কার্যালয়ের প্রতীক"
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
                      />
                      <div className="text-xs text-slate-600 leading-snug">
                        <p className="font-semibold text-[#0F294A]">{settings.officeName}</p>
                        <p>
                          {settings.organizationName} · {settings.location}
                        </p>
                      </div>
                    </div>

                    <h1 className="text-3xl sm:text-4xl lg:text-[2.65rem] font-bold text-[#0F294A] leading-[1.2] max-w-2xl">
                      {settings.programName}
                    </h1>

                    <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                      {settings.noticeText}
                    </p>

                    <div className="flex flex-wrap items-center gap-4 pt-1">
                      {myApplicant ? (
                        <button
                          type="button"
                          onClick={() => setView('dashboard')}
                          className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] transition-colors whitespace-nowrap shrink-0"
                        >
                          <span>আমার আবেদন ও পরীক্ষা দেখুন</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setView('register')}
                          className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] transition-colors whitespace-nowrap shrink-0"
                        >
                          <span>অনলাইনে নিবন্ধন করুন</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={onOpenAdmin}
                          className="text-sm font-semibold text-[#0F294A] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                        >
                          অ্যাডমিন ড্যাশবোর্ডে প্রবেশ →
                        </button>
                      )}
                    </div>

                    {/* Clean unboxed inline status metadata (zero pills!) */}
                    <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span>
                        নিবন্ধন:{' '}
                        <strong
                          className={
                            settings.registrationOpen ? 'text-[#15803D]' : 'text-[#B91C1C]'
                          }
                        >
                          {settings.registrationOpen ? 'চলমান' : 'বন্ধ'}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        অনলাইন পরীক্ষা:{' '}
                        <strong className={settings.examOpen ? 'text-[#15803D]' : 'text-slate-700'}>
                          {settings.examOpen ? 'উন্মুক্ত' : 'শীঘ্রই'}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        সম্ভাব্য তারিখ:{' '}
                        <strong className="text-slate-800">{formatDateBn(settings.examDate)}</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        ফলাফল:{' '}
                        <strong
                          className={
                            settings.resultsPublished ? 'text-[#15803D]' : 'text-slate-700'
                          }
                        >
                          {settings.resultsPublished ? 'প্রকাশিত' : 'অপ্রকাশিত'}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {/* Hero Photography */}
                  <div className="lg:col-span-6">
                    <div className="w-full h-64 sm:h-80 lg:h-full min-h-[320px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                      <img
                        src={HERO_IMAGE_PATH}
                        alt="উপজেলা আইসিটি প্রশিক্ষণ ল্যাবে ফ্রিল্যান্সিং প্রশিক্ষণার্থীরা"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>
                </div>

                {/* 4-column Process Strip in full-width row below hero split */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mt-12 pt-10 border-t border-slate-200">
                  <StepItem
                    num="০১"
                    title="অনলাইন নিবন্ধন"
                    desc="সচল মোবাইল নম্বর, শিক্ষাগত যোগ্যতা, কম্পিউটার দক্ষতা ও পাসপোর্ট ছবিসহ ফরম পূরণ করে Applicant ID সংগ্রহ করুন।"
                  />
                  <StepItem
                    num="০২"
                    title="যোগ্যতা যাচাই ও অনুমোদন"
                    desc="উপজেলা আইসিটি কার্যালয় আবেদন যাচাই করে যোগ্য প্রার্থীদের বাছাই পরীক্ষার জন্য অনুমোদন প্রদান করবে।"
                  />
                  <StepItem
                    num="০৩"
                    title="সুরক্ষিত অনলাইন পরীক্ষা"
                    desc="OTP যাচাই ও ফুলস্ক্রিন মোডে MCQ, লিখিত ও বাংলা/ইংরেজি টাইপিং টেস্টে আলাদা টাইমারসহ অংশগ্রহণ করুন।"
                  />
                  <StepItem
                    num="০৪"
                    title="মূল্যায়ন ও চূড়ান্ত নির্বাচন"
                    desc="স্বয়ংক্রিয় ও ম্যানুয়াল মূল্যায়নের পর মেধাক্রম অনুযায়ী নির্বাচিত প্রশিক্ষণার্থীদের ফলাফল প্রকাশ করা হবে।"
                  />
                </div>
              </div>
            </section>

            {/* Guest / Open Mode Exams Section */}
            {publicActiveExams.filter((ex) => ex.accessMode === 'guest_open' && settings.examOpen).length > 0 && (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
                <div className="bg-gradient-to-r from-[#0F294A] to-[#173B66] text-white rounded-2xl p-6 sm:p-8 shadow-md space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-4">
                    <div>
                      <span className="inline-block bg-amber-400 text-slate-950 text-[11px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider mb-2">
                        উন্মুক্ত পরীক্ষা (Guest / Open Mode)
                      </span>
                      <h2 className="text-xl sm:text-2xl font-bold">লগইন ছাড়াই সরাসরি অনলাইন পরীক্ষা</h2>
                      <p className="text-xs sm:text-sm text-slate-200 mt-1 max-w-xl">
                        Google Forms-এর মতোই কোনো অ্যাকাউন্ট বা লগইন ছাড়াই নিজের নাম ও মোবাইল নম্বর দিয়ে নিচের পরীক্ষাগুলোতে তাৎক্ষণিক অংশগ্রহণ করুন।
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    {publicActiveExams
                      .filter((ex) => ex.accessMode === 'guest_open')
                      .map((ex) => (
                        <div key={ex.id} className="bg-white text-slate-900 rounded-xl p-5 border border-slate-200 flex flex-col justify-between gap-4 shadow-sm">
                          <div>
                            <h3 className="text-base font-bold text-[#0F294A]">{ex.title}</h3>
                            <p className="text-xs text-slate-500 mt-1">
                              তারিখ: {formatDateBn(ex.examDate)} · প্রশ্ন: {toBnDigits(ex.totalQuestions)} টি · মোট নম্বর: {toBnDigits(ex.totalMarks)}
                            </p>
                            {ex.description && (
                              <p className="text-xs text-slate-600 mt-2 line-clamp-2">{ex.description}</p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setGuestModalExam(ex);
                              setGuestError('');
                            }}
                            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] transition-colors"
                          >
                            <Play className="w-4 h-4" />
                            <span>লগইন ছাড়া পরীক্ষা শুরু করুন</span>
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              </section>
            )}

            {/* Rules & Quick Links Section */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
                  <h2 className="text-lg font-bold text-[#0F294A] mb-4">
                    অংশগ্রহণের শর্তাবলি ও গুরুত্বপূর্ণ নির্দেশনা
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 text-sm text-slate-700 leading-relaxed">
                    <div>
                      <h3 className="font-semibold text-slate-900 mb-1">১. এক মোবাইল, এক আবেদন</h3>
                      <p className="text-slate-600">
                        একটি বাংলাদেশি মোবাইল নম্বর দিয়ে কেবলমাত্র একবার আবেদন এবং একবারই বাছাই
                        পরীক্ষায় অংশগ্রহণ করা যাবে।
                      </p>
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-900 mb-1">২. প্রশিক্ষণ অঙ্গীকার</h3>
                      <p className="text-slate-600">
                        টানা ৩০ দিন নিয়মিত ক্লাসে উপস্থিতি এবং প্রতিদিন কমপক্ষে ৪–৬ ঘণ্টা অনুশীলনের
                        মানসিকতা থাকতে হবে।
                      </p>
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-900 mb-1">৩. পরীক্ষার শৃঙ্খলা</h3>
                      <p className="text-slate-600">
                        পরীক্ষা চলাকালীন অন্য ট্যাবে যাওয়া, ফুলস্ক্রিন বন্ধ করা বা কপি-পেস্ট নিষিদ্ধ।
                        সকল কার্যক্রম স্বয়ংক্রিয়ভাবে অডিট লগে সংরক্ষিত হয়।
                      </p>
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-900 mb-1">৪. স্বচ্ছ মূল্যায়ন</h3>
                      <p className="text-slate-600">
                        নৈর্ব্যক্তিক, সত্য/মিথ্যা, শূন্যস্থান ও টাইপিং গতি/নির্ভুলতা স্বয়ংক্রিয়ভাবে
                        এবং লিখিত প্রশ্ন মূল্যায়নকারীর মাধ্যমে যাচাই করা হয়।
                      </p>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col justify-between space-y-5">
                  <div>
                    <h2 className="text-lg font-bold text-[#0F294A] mb-3">যোগাযোগ ও সহায়তা</h2>
                    <dl className="space-y-2.5 text-sm">
                      <div>
                        <dt className="text-xs text-slate-500">কার্যালয়</dt>
                        <dd className="font-medium text-slate-900">{settings.officeName}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500">ঠিকানা</dt>
                        <dd className="text-slate-700">{settings.location}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500">হেল্পলাইন</dt>
                        <dd className="font-mono tabular-nums text-slate-800">
                          {toBnDigits(settings.contactPhone)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500">ই-মেইল</dt>
                        <dd className="text-slate-800">{settings.contactEmail}</dd>
                      </div>
                    </dl>
                  </div>
                  {(!user || isAdmin) && (
                    <button
                      type="button"
                      onClick={onOpenAdmin}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0F294A] bg-[#F2F6FA] border border-slate-200 rounded-lg hover:bg-[#E7EEF6] transition-colors"
                    >
                      <Shield className="w-4 h-4" />
                      দাপ্তরিক অ্যাডমিন লগইন
                    </button>
                  )}
                </div>
              </div>
            </section>
          </>
        )}

        {view === 'register' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-5">
            {!myApplicant && registrationForms.length > 1 && (
              <div className="max-w-4xl mx-auto bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                <p className="text-xs font-bold text-[#0F294A]">
                  চলমান নিবন্ধন ফরমসমূহ ({toBnDigits(registrationForms.length)}টি) — আপনার কাঙ্ক্ষিত ফরম নির্বাচন করুন:
                </p>
                <div className="flex flex-wrap gap-2">
                  {registrationForms.map((rf) => {
                    const isSelected = activeRegForm?.id === rf.id && !missingRequestedForm;
                    return (
                      <button
                        key={rf.id}
                        type="button"
                        onClick={() => setSelectedFormId(rf.id)}
                        className={`px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors text-left ${
                          isSelected
                            ? 'bg-[#0F294A] text-white border-[#0F294A]'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <span>{rf.title}</span>
                        {!rf.acceptingResponses && (
                          <span className={`ml-1.5 text-[11px] ${isSelected ? 'text-amber-200' : 'text-amber-700'}`}>
                            (বন্ধ)
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {myApplicant ? (
              <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
                <CheckCircle2 className="w-10 h-10 text-[#15803D] mx-auto" />
                <h2 className="text-xl font-bold text-slate-900">
                  আপনার আবেদন ইতিমধ্যেই নিবন্ধিত রয়েছে
                </h2>
                <p className="text-sm text-slate-600">
                  আবেদন আইডি:{' '}
                  <strong className="font-mono text-[#0F294A] tabular-nums">
                    {myApplicant.applicantId}
                  </strong>{' '}
                  · অবস্থা:{' '}
                  <strong>{APPLICANT_STATUS_LABELS[myApplicant.status]}</strong>
                  {myApplicant.formTitle ? ` · ফরম: ${myApplicant.formTitle}` : ''}
                </p>
                <div className="flex items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowPrintSummary(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    <Printer className="w-4 h-4" />
                    আবেদন প্রিন্ট করুন
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('dashboard')}
                    className="px-5 py-2 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66]"
                  >
                    আমার ড্যাশবোর্ডে যান
                  </button>
                </div>
              </div>
            ) : missingRequestedForm ? (
              <div className="max-w-xl mx-auto bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
                <h2 className="text-lg font-bold text-slate-900">
                  অনুরোধকৃত ফরমটি পাওয়া যায়নি
                </h2>
                <p className="text-sm text-slate-600">
                  লিংকটি সঠিক নয় অথবা ফরমটি মুছে ফেলা হয়েছে। মূল নিবন্ধন ফরম পূরণ করতে নিচের বাটনে ক্লিক করুন।
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedFormId(null)}
                  className="px-5 py-2 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66]"
                >
                  মূল নিবন্ধন ফরম খুলুন
                </button>
              </div>
            ) : activeRegForm && !activeRegForm.acceptingResponses ? (
              <div className="max-w-xl mx-auto bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
                <h2 className="text-lg font-bold text-slate-900">{activeRegForm.title}</h2>
                <p className="text-sm text-amber-800 font-medium">
                  এই ফরমে বর্তমানে আবেদন গ্রহণ বন্ধ রয়েছে।
                </p>
                <button
                  type="button"
                  onClick={() => setView('home')}
                  className="px-5 py-2 text-sm font-semibold text-[#0F294A] bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200"
                >
                  মূল পাতায় ফিরুন
                </button>
              </div>
            ) : (
              <StudentRegistrationForm
                key={activeRegForm?.id || 'default'}
                customConfig={activeRegForm?.config || formConfig}
                formId={activeRegForm?.id || 'default'}
                formTitle={activeRegForm?.title || formConfig.design.formTitle}
                onCancel={() => setView('home')}
                onSuccess={(created, photo) => {
                  setMyApplicant(created);
                  setMyPhoto(photo);
                  setView('dashboard');
                  void loadCandidateData();
                }}
              />
            )}
          </div>
        )}

        {view === 'dashboard' && (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
            {!user || !user.emailVerified ? (
              <div className="max-w-lg mx-auto bg-white border border-slate-200 rounded-xl p-8 text-center">
                <h2 className="text-xl font-bold text-[#0F294A] mb-2">আবেদনকারী পোর্টাল লগইন</h2>
                <p className="text-sm text-slate-600 mb-6">
                  আপনার আবেদনপত্রের অবস্থা, অনলাইন বাছাই পরীক্ষা এবং প্রকাশিত ফলাফল দেখতে Google
                  অ্যাকাউন্টে লগইন করুন।
                </p>
                <button
                  type="button"
                  disabled={googleAuthLoading}
                  onClick={() => void loginWithGoogle()}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#0F294A] text-white text-sm font-semibold rounded-lg hover:bg-[#173B66] disabled:opacity-60"
                >
                  {googleAuthLoading && (
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  )}
                  {googleAuthLoading ? 'Google লগইন চালু হচ্ছে...' : 'Google দিয়ে লগইন করুন'}
                </button>
                <GoogleAuthErrorAlert
                  error={lastGoogleAuthError}
                  onDismiss={clearGoogleAuthError}
                />
              </div>
            ) : (
              <>
                {/* Account Bar */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-lg bg-[#F2F6FA] border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                      {myPhoto && isSafeImageSrc(myPhoto) ? (
                        <img
                          src={myPhoto}
                          alt={myApplicant?.fullName || 'আবেদনকারী'}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <UserIcon className="w-5 h-5 text-[#0F294A]" />
                      )}
                    </div>
                    <div>
                      <h1 className="text-lg font-bold text-slate-900">
                        {myApplicant?.fullName || user.displayName || 'আবেদনকারী'}
                      </h1>
                      <p className="text-xs text-slate-500">
                        {user.email}
                        {myApplicant && ` · আইডি: ${myApplicant.applicantId}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={onOpenAdmin}
                        className="px-3.5 py-2 text-xs font-semibold text-[#0F294A] bg-[#F2F6FA] border border-slate-200 rounded-lg hover:bg-[#E7EEF6] whitespace-nowrap"
                      >
                        অ্যাডমিন প্যানেল
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void logout()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      লগআউট
                    </button>
                  </div>
                </div>

                {loadingData ? (
                  <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                    তথ্য লোড হচ্ছে...
                  </div>
                ) : !myApplicant ? (
                  <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
                    <ClipboardList className="w-10 h-10 text-[#0F294A] mx-auto" />
                    <h2 className="text-lg font-bold text-slate-900">
                      আপনি এখনো আবেদন ফরম পূরণ করেননি
                    </h2>
                    <p className="text-sm text-slate-600 max-w-md mx-auto">
                      ফ্রিল্যান্সিং প্রশিক্ষণের অনলাইন বাছাই পরীক্ষায় অংশগ্রহণ করতে প্রথমে নিবন্ধন
                      সম্পন্ন করুন।
                    </p>
                    <button
                      type="button"
                      onClick={() => setView('register')}
                      className="px-6 py-2.5 bg-[#0F294A] text-white text-sm font-semibold rounded-lg hover:bg-[#173B66]"
                    >
                      নিবন্ধন ফরম পূরণ করুন
                    </button>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {/* Application Status Card */}
                    <div className="bg-white border border-slate-200 rounded-xl p-6">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                        <div>
                          <p className="text-xs text-slate-500">আবেদনের অবস্থা</p>
                          <h2
                            className={`text-xl font-bold mt-0.5 ${
                              myApplicant.status === 'approved' ||
                              myApplicant.status === 'selected' ||
                              myApplicant.status === 'shortlisted'
                                ? 'text-[#15803D]'
                                : myApplicant.status === 'rejected'
                                  ? 'text-[#B91C1C]'
                                  : 'text-[#B45309]'
                            }`}
                          >
                            {APPLICANT_STATUS_LABELS[myApplicant.status]}
                          </h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowPrintSummary(true)}
                          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-[#0F294A] bg-[#F2F6FA] border border-slate-200 rounded-lg hover:bg-[#E7EEF6] whitespace-nowrap shrink-0"
                        >
                          <Printer className="w-4 h-4" />
                          আবেদনপত্র প্রিন্ট / PDF
                        </button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 text-sm">
                        <div>
                          <span className="text-xs text-slate-500 block">আবেদন আইডি</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {myApplicant.applicantId}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-slate-500 block">মোবাইল নম্বর</span>
                          <span className="font-mono tabular-nums text-slate-900">
                            {toBnDigits(myApplicant.normalizedMobile)}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-slate-500 block">সর্বশেষ যোগ্যতা</span>
                          <span className="text-slate-900">{myApplicant.latestEducation}</span>
                        </div>
                        <div>
                          <span className="text-xs text-slate-500 block">কম্পিউটার</span>
                          <span className="text-slate-900">{myApplicant.deviceOwnership}</span>
                        </div>
                      </div>
                      {myApplicant.adminNote && (
                        <p className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-700">
                          <strong>কর্তৃপক্ষের মন্তব্য:</strong> {myApplicant.adminNote}
                        </p>
                      )}
                    </div>

                    {/* Active Online Examinations */}
                    <div className="bg-white border border-slate-200 rounded-xl p-6">
                      <h2 className="text-lg font-bold text-[#0F294A] mb-1">
                        অনলাইন বাছাই পরীক্ষা
                      </h2>
                      <p className="text-xs text-slate-500 mb-4">
                        অনুমোদিত পরীক্ষার্থীরা নিবন্ধিত মোবাইল নম্বর দিয়ে প্রতিটি পরীক্ষায় মাত্র একবার
                        অংশগ্রহণ করতে পারবেন।
                      </p>

                      {!(
                        myApplicant.status === 'approved' ||
                        myApplicant.status === 'shortlisted' ||
                        myApplicant.status === 'selected'
                      ) ? (
                        <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
                          {myApplicant.status === 'rejected'
                            ? 'দুঃখিত, আপনার আবেদনটি বাতিল হওয়ায় আপনি পরীক্ষায় অংশগ্রহণের জন্য যোগ্য নন।'
                            : 'আপনার আবেদনটি বর্তমানে যাচাইয়ের অপেক্ষায় আছে। কর্তৃপক্ষ অনুমোদন দিলে এখান থেকে পরীক্ষা শুরু করতে পারবেন।'}
                        </div>
                      ) : !settings.examOpen ? (
                        <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-600">
                          বর্তমানে অনলাইন পরীক্ষা গ্রহণ সাময়িকভাবে বন্ধ আছে।
                        </div>
                      ) : activeExams.length === 0 ? (
                        <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-600">
                          বর্তমানে কোনো সক্রিয় পরীক্ষা নির্ধারিত নেই।
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                          {activeExams.map((ex) => {
                            const prevAtt = myAttempts.find((a) => a.examId === ex.id) || null;
                            const canResume =
                              prevAtt &&
                              (prevAtt.status === 'in_progress' || prevAtt.status === 'warning');
                            const finished =
                              prevAtt &&
                              (prevAtt.status === 'submitted' ||
                                prevAtt.status === 'auto_submitted' ||
                                prevAtt.status === 'disqualified');

                            return (
                              <div
                                key={ex.id}
                                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                              >
                                <div>
                                  <h3 className="font-bold text-slate-900">{ex.title}</h3>
                                  <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                                    <span className="inline-flex items-center gap-1">
                                      <Clock className="w-3.5 h-3.5" />
                                      তারিখ: {formatDateBn(ex.examDate)}
                                    </span>
                                    <span>·</span>
                                    <span>প্রশ্ন: {toBnDigits(ex.totalQuestions)} টি</span>
                                    <span>·</span>
                                    <span>মোট নম্বর: {toBnDigits(ex.totalMarks)}</span>
                                    <span>·</span>
                                    <span>পাস নম্বর: {toBnDigits(ex.passMarks)}</span>
                                  </p>
                                </div>

                                <div className="shrink-0">
                                  {finished ? (
                                    <span className="text-xs font-semibold text-[#15803D]">
                                      {ATTEMPT_STATUS_LABELS[prevAtt.status]} (একবারই প্রযোজ্য)
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setActiveExamSession({
                                          exam: ex,
                                          existingAttempt: canResume ? prevAtt : null,
                                        })
                                      }
                                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] whitespace-nowrap"
                                    >
                                      <Play className="w-4 h-4" />
                                      {canResume ? 'পরীক্ষা পুনরায় চালু করুন' : 'পরীক্ষা শুরু করুন'}
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Published Results */}
                    <div className="bg-white border border-slate-200 rounded-xl p-6">
                      <h2 className="text-lg font-bold text-[#0F294A] mb-3">প্রকাশিত ফলাফল</h2>
                      {myResults.length === 0 ? (
                        <p className="text-sm text-slate-500">
                          এখনো আপনার কোনো প্রকাশিত ফলাফল নেই। মূল্যায়ন ও প্রকাশনার পর এখানে ফলাফল
                          কার্ড দেখা যাবে।
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                          {myResults.map((res) => (
                            <div
                              key={res.attemptId}
                              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                            >
                              <div>
                                <h3 className="font-semibold text-slate-900">{res.examTitle}</h3>
                                <p className="text-xs text-slate-600 mt-1 flex flex-wrap gap-x-3 gap-y-1 font-mono tabular-nums">
                                  <span>
                                    প্রাপ্ত নম্বর: {toBnDigits(res.obtainedMarks)} /{' '}
                                    {toBnDigits(res.totalMarks)} ({toBnDigits(res.percentage)}%)
                                  </span>
                                  <span>·</span>
                                  <span
                                    className={`font-sans font-semibold ${
                                      res.passed ? 'text-[#15803D]' : 'text-[#B91C1C]'
                                    }`}
                                  >
                                    {res.passed ? 'উত্তীর্ণ' : 'অনুত্তীর্ণ'}
                                  </span>
                                  <span>·</span>
                                  <span className="font-sans">
                                    {SELECTION_STATUS_LABELS[res.selectionStatus]}
                                  </span>
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setPrintResult(res)}
                                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0F294A] bg-[#F2F6FA] border border-slate-200 rounded-lg hover:bg-[#E7EEF6] whitespace-nowrap shrink-0"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                ফলাফল কার্ড দেখুন / PDF
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </main>

      {/* Quiet Institutional Footer */}
      <footer className="no-print bg-white border-t border-slate-200 py-6 mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <p>
            © {toBnDigits(new Date().getFullYear())} {settings.officeName}, {settings.location}
          </p>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => setView('register')} className="hover:text-slate-900">
              নিবন্ধন ফরম
            </button>
            <button type="button" onClick={() => setView('dashboard')} className="hover:text-slate-900">
              পরীক্ষা পোর্টাল
            </button>
            {(!user || isAdmin) && (
              <button type="button" onClick={onOpenAdmin} className="hover:text-slate-900">
                অ্যাডমিন প্যানেল
              </button>
            )}
          </div>
        </div>
      </footer>

      {showPrintSummary && myApplicant && (
        <PrintableApplicationSummary
          applicant={myApplicant}
          photoDataUrl={myPhoto}
          settings={settings}
          formConfig={formConfig}
          onClose={() => setShowPrintSummary(false)}
        />
      )}

      {printResult && (
        <PrintableResultCard
          result={printResult}
          applicant={myApplicant || undefined}
          settings={settings}
          onClose={() => setPrintResult(null)}
        />
      )}
      {/* Guest Exam Modal */}
      {guestModalExam && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleStartGuestExam} className="bg-white rounded-2xl max-w-md w-full p-6 sm:p-7 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-[#0F294A]">পরীক্ষার্থীর তথ্য (Guest Mode)</h3>
              <button type="button" onClick={() => setGuestModalExam(null)} className="text-slate-400 hover:text-slate-700">
                ✕
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              <strong>{guestModalExam.title}</strong> পরীক্ষায় অংশগ্রহণের জন্য আপনার পূর্ণ নাম ও সচল মোবাইল নম্বর লিখুন।
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">পূর্ণ নাম *</label>
                <input
                  type="text"
                  required
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="আপনার পূর্ণ নাম লিখুন"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:border-[#0F294A] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">মোবাইল নম্বর (১১ ডিজিট) *</label>
                <input
                  type="tel"
                  required
                  value={guestMobile}
                  onChange={(e) => setGuestMobile(e.target.value)}
                  placeholder="01700000000"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono focus:border-[#0F294A] focus:outline-none"
                />
              </div>
            </div>
            {guestError && (
              <p className="text-xs text-red-600 bg-red-50 p-2.5 rounded-lg border border-red-200">{guestError}</p>
            )}
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setGuestModalExam(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
              >
                বাতিল
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66]"
              >
                পরীক্ষায় প্রবেশ করুন →
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function StepItem({ num, title, desc }: { num: string; title: string; desc: string }) {
  return (
    <div>
      <span className="text-xs font-mono font-bold text-[#0F294A] tabular-nums">{num}.</span>
      <h3 className="text-base font-bold text-slate-900 mt-1">{title}</h3>
      <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">{desc}</p>
    </div>
  );
}
