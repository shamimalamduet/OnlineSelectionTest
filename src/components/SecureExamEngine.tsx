import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  KeyRound,
  Maximize2,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { db, getFirebaseErrorCode, isPermissionDeniedError } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import {
  ATTEMPT_STATUS_LABELS,
  QUESTION_TYPE_LABELS,
  type AnswerDoc,
  type Applicant,
  type AttemptStatus,
  type Exam,
  type ExamAttempt,
  type Question,
  type QuestionKey,
  type ResultDoc,
  type ViolationEventType,
} from '../types';
import {
  fetchServerClockOffsetMs,
  formatDurationBn,
  formatDurationSec,
  generateDocId,
  shuffleArray,
  toBnDigits,
} from '../lib/utils';
import { calculateTypingStats, evaluateAttempt } from '../lib/evaluation';
import { PrintableResultCard } from './PrintableResultCard';

interface SecureExamEngineProps {
  exam: Exam;
  applicant: Applicant;
  isTestMode?: boolean;
  existingAttempt?: ExamAttempt | null;
  onExit: () => void;
}

type EnginePhase = 'briefing' | 'loading' | 'active' | 'submitting' | 'finished';

interface OptionEntry {
  code: 'A' | 'B' | 'C' | 'D';
  bnLetter: string;
  text: string;
}

const BN_OPTION_LABELS = ['ক', 'খ', 'গ', 'ঘ'];

export function SecureExamEngine({
  exam,
  applicant,
  isTestMode = false,
  existingAttempt = null,
  onExit,
}: SecureExamEngineProps) {
  const { user, settings, notify } = useApp();

  const [phase, setPhase] = useState<EnginePhase>(
    existingAttempt && (existingAttempt.status === 'in_progress' || existingAttempt.status === 'warning')
      ? 'briefing'
      : 'briefing'
  );
  const [rulesChecked, setRulesChecked] = useState(false);
  const [startError, setStartError] = useState('');

  // OTP state (for live exams when settings.otpRequired is true and not resuming)
  const needsOtp = Boolean(!isTestMode && settings.otpRequired && !existingAttempt?.otpVerified);
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpVerified, setOtpVerified] = useState(!needsOtp);
  const [otpInput, setOtpInput] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpMessage, setOtpMessage] = useState('');
  const [otpPreviewCode, setOtpPreviewCode] = useState<string | null>(null);
  const [otpResendTimer, setOtpResendTimer] = useState(0);

  // Active exam state
  const [attempt, setAttempt] = useState<ExamAttempt | null>(existingAttempt);
  const [questionsMap, setQuestionsMap] = useState<Map<string, Question>>(new Map());
  const [currentIdx, setCurrentIdx] = useState(existingAttempt?.currentQuestionIndex ?? 0);
  const [remainingSec, setRemainingSec] = useState(0);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [questionStartMs, setQuestionStartMs] = useState<number>(Date.now());
  const [examStartMs, setExamStartMs] = useState<number>(Date.now());

  // Current answer draft
  const [selectedOption, setSelectedOption] = useState('');
  const [responseText, setResponseText] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [answeredIds, setAnsweredIds] = useState<Set<string>>(new Set());

  // Security / anti-cheating state
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [fullscreenUnsupported, setFullscreenUnsupported] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [warningModal, setWarningModal] = useState<{
    title: string;
    message: string;
    count: number;
    requireFullscreen: boolean;
  } | null>(null);

  // Finished state (including instant result in Test Mode)
  const [finalStatus, setFinalStatus] = useState<AttemptStatus>('submitted');
  const [finalDurationSec, setFinalDurationSec] = useState(0);
  const [finalViolations, setFinalViolations] = useState(0);
  const [testResult, setTestResult] = useState<ResultDoc | null>(null);
  const [testAnswers, setTestAnswers] = useState<AnswerDoc[]>([]);
  const [testKeysMap, setTestKeysMap] = useState<Map<string, QuestionKey>>(new Map());

  // Refs to avoid stale closures in timers & event listeners
  const attemptRef = useRef<ExamAttempt | null>(attempt);
  const currentIdxRef = useRef(currentIdx);
  const selectedOptRef = useRef(selectedOption);
  const responseTextRef = useRef(responseText);
  const advancingRef = useRef(false);
  const submittingRef = useRef(false);
  const lastViolationTsRef = useRef(0);
  const draftDirtyRef = useRef(false);
  const startedActiveTsRef = useRef(0);
  const answeredIdsRef = useRef<Set<string>>(answeredIds);

  useEffect(() => {
    attemptRef.current = attempt;
  }, [attempt]);
  useEffect(() => {
    currentIdxRef.current = currentIdx;
  }, [currentIdx]);
  useEffect(() => {
    selectedOptRef.current = selectedOption;
  }, [selectedOption]);
  useEffect(() => {
    responseTextRef.current = responseText;
  }, [responseText]);
  useEffect(() => {
    answeredIdsRef.current = answeredIds;
  }, [answeredIds]);

  // OTP resend cooldown
  useEffect(() => {
    if (otpResendTimer <= 0) return;
    const t = setInterval(() => setOtpResendTimer((v) => Math.max(0, v - 1)), 1000);
    return () => clearInterval(t);
  }, [otpResendTimer]);

  const currentQuestionId = attempt?.questionOrder?.[currentIdx];
  const currentQuestion = currentQuestionId ? questionsMap.get(currentQuestionId) : undefined;

  // Deterministic shuffled options per attempt+question if exam.randomOptionOrder is enabled
  const currentOptions = useMemo<OptionEntry[]>(() => {
    if (!currentQuestion || currentQuestion.type !== 'mcq') return [];
    const candidates: { code: 'A' | 'B' | 'C' | 'D'; text: string }[] = [
      { code: 'A', text: currentQuestion.optionA || '' },
      { code: 'B', text: currentQuestion.optionB || '' },
      { code: 'C', text: currentQuestion.optionC || '' },
      { code: 'D', text: currentQuestion.optionD || '' },
    ];
    const raw = candidates.filter((o) => o.text.trim() !== '');

    if (!exam.randomOptionOrder || !attempt) {
      return raw.map((o, i) => ({ ...o, bnLetter: BN_OPTION_LABELS[i] || o.code }));
    }

    // Simple deterministic hash shuffle using attemptId + questionId
    const seedStr = `${attempt.attemptId}:${currentQuestion.id}`;
    let seed = 0;
    for (let i = 0; i < seedStr.length; i++) {
      seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
    }
    const arr = [...raw];
    for (let i = arr.length - 1; i > 0; i--) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const j = seed % (i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr.map((o, i) => ({ ...o, bnLetter: BN_OPTION_LABELS[i] || o.code }));
  }, [currentQuestion, exam.randomOptionOrder, attempt]);

  // Live typing stats for English/Bangla typing tests
  const liveTypingStats = useMemo(() => {
    if (
      !currentQuestion ||
      (currentQuestion.type !== 'english_typing' && currentQuestion.type !== 'bangla_typing')
    ) {
      return null;
    }
    const elapsed = Math.max(
      1,
      Math.round((Date.now() + clockOffsetMs - questionStartMs) / 1000)
    );
    return calculateTypingStats(
      currentQuestion.typingText || currentQuestion.questionText,
      responseText,
      elapsed
    );
  }, [currentQuestion, responseText, clockOffsetMs, questionStartMs]);

  const maxViolations = Math.max(1, settings.maxViolations || 3);

  const logEvent = useCallback(
    async (
      att: ExamAttempt,
      eventType: ViolationEventType,
      details: string,
      violationNumber: number
    ) => {
      if (!user) return;
      const logId = generateDocId('vlog');
      try {
        await setDoc(doc(db, 'violationLogs', logId), {
          attemptId: att.attemptId,
          examId: att.examId,
          applicantId: att.applicantId,
          applicantName: att.applicantName,
          normalizedMobile: att.normalizedMobile,
          ownerUid: user.uid,
          isTestMode: att.isTestMode,
          eventType,
          details: details.slice(0, 500),
          questionIndex: currentIdxRef.current,
          violationNumber,
          timestamp: serverTimestamp(),
        });
      } catch (err) {
        console.error('Violation log error:', err);
      }
    },
    [user]
  );

  const saveAnswerDoc = useCallback(
    async (q: Question, lock: boolean, autoSaved: boolean) => {
      const att = attemptRef.current;
      if (!att || !user) return;
      const ansId = `${att.attemptId}_${q.id}`;
      const sel = selectedOptRef.current;
      const txt = responseTextRef.current;
      const hasVal = sel.trim() !== '' || txt.trim() !== '';
      const timeSpentSec = Math.max(
        0,
        Math.min(
          q.timeLimitSec,
          Math.round((Date.now() + clockOffsetMs - questionStartMs) / 1000)
        )
      );

      const typingStats =
        q.type === 'english_typing' || q.type === 'bangla_typing'
          ? calculateTypingStats(q.typingText || q.questionText, txt, Math.max(1, timeSpentSec))
          : null;

      try {
        await setDoc(doc(db, 'answers', ansId), {
          attemptId: att.attemptId,
          examId: att.examId,
          questionId: q.id,
          questionType: q.type,
          applicantId: att.applicantId,
          ownerUid: user.uid,
          isTestMode: att.isTestMode,
          responseText: txt.slice(0, 5000),
          selectedOption: sel.slice(0, 20),
          typingStats,
          timeSpentSec,
          autoSaved,
          locked: lock,
          savedAt: serverTimestamp(),
          awardedMarks: null,
          isCorrect: null,
          evaluatorComment: '',
          evaluatedBy: '',
        });

        draftDirtyRef.current = false;
        if (hasVal) {
          setAnsweredIds((prev) => {
            if (prev.has(q.id)) return prev;
            const next = new Set(prev);
            next.add(q.id);
            answeredIdsRef.current = next;
            return next;
          });
        }
        setSavedNotice(lock ? 'উত্তর লক ও সংরক্ষিত হয়েছে' : 'স্বয়ংক্রিয়ভাবে সংরক্ষিত');
        setTimeout(() => setSavedNotice(''), 2000);
      } catch (err) {
        console.error('Answer save error:', err);
      }
    },
    [user, clockOffsetMs, questionStartMs]
  );

  const finalizeExam = useCallback(
    async (status: AttemptStatus, reasonDetail: string, overrideViolations?: {
      tab: number;
      fs: number;
      copy: number;
      total: number;
    }) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setPhase('submitting');
      setWarningModal(null);

      const att = attemptRef.current;
      if (!att || !user) return;

      // Save & lock active question first
      const qId = att.questionOrder[currentIdxRef.current];
      const q = qId ? questionsMap.get(qId) : undefined;
      if (q) {
        await saveAnswerDoc(q, true, status !== 'submitted');
      }

      const dur = Math.max(1, Math.round((Date.now() + clockOffsetMs - examStartMs) / 1000));
      const tabCount = overrideViolations?.tab ?? att.tabSwitchCount;
      const fsCount = overrideViolations?.fs ?? att.fullscreenExitCount;
      const copyCount = overrideViolations?.copy ?? att.copyAttemptCount;
      const totVio = overrideViolations?.total ?? att.totalViolations;

      try {
        await updateDoc(doc(db, 'examAttempts', att.attemptId), {
          status,
          submittedAt: serverTimestamp(),
          answeredCount: answeredIdsRef.current.size,
          lastHeartbeatAt: serverTimestamp(),
          durationSec: dur,
          tabSwitchCount: tabCount,
          fullscreenExitCount: fsCount,
          copyAttemptCount: copyCount,
          totalViolations: totVio,
          connectionStatus: navigator.onLine ? 'online' : 'offline',
        });

        const evt: ViolationEventType =
          status === 'disqualified'
            ? 'disqualified'
            : status === 'auto_submitted'
              ? 'auto_submitted'
              : 'exam_submitted';
        await logEvent(att, evt, reasonDetail, totVio);

        const updatedAtt: ExamAttempt = {
          ...att,
          status,
          durationSec: dur,
          totalViolations: totVio,
          answeredCount: answeredIdsRef.current.size,
        };
        setAttempt(updatedAtt);
        setFinalStatus(status);
        setFinalDurationSec(dur);
        setFinalViolations(totVio);

        // Exit fullscreen cleanly
        if (document.fullscreenElement) {
          await document.exitFullscreen().catch(() => {});
        }

        // In Admin Test Mode, immediately auto-evaluate using admin-only questionKeys
        if (att.isTestMode) {
          try {
            const keysSnap = await getDocs(query(collection(db, 'questionKeys'), limit(300)));
            const kMap = new Map<string, QuestionKey>();
            keysSnap.forEach((d) => kMap.set(d.id, d.data() as QuestionKey));
            setTestKeysMap(kMap);

            const evaluated = await evaluateAttempt({
              attempt: updatedAtt,
              exam,
              questionsMap,
              keysMap: kMap,
              applicant,
              evaluatorEmail: user.email || 'admin_test',
            });
            setTestResult(evaluated);

            const ansSnap = await getDocs(
              query(collection(db, 'answers'), where('attemptId', '==', att.attemptId), limit(200))
            );
            setTestAnswers(
              ansSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AnswerDoc, 'id'>) }))
            );
          } catch (evalErr) {
            console.error('Test evaluation error:', evalErr);
          }
        }

        setPhase('finished');
      } catch (err) {
        console.error('Finalize exam error:', err);
        notify('পরীক্ষা জমা দিতে সমস্যা হয়েছে। আবার চেষ্টা করা হচ্ছে।', 'error');
        submittingRef.current = false;
        setPhase('active');
      }
    },
    [user, questionsMap, saveAnswerDoc, clockOffsetMs, examStartMs, logEvent, exam, applicant, notify]
  );

  const advanceQuestion = useCallback(
    async (isAutoTimeout: boolean) => {
      if (advancingRef.current || submittingRef.current) return;
      const att = attemptRef.current;
      if (!att) return;
      advancingRef.current = true;

      try {
        const curQId = att.questionOrder[currentIdxRef.current];
        const curQ = curQId ? questionsMap.get(curQId) : undefined;
        if (curQ) {
          await saveAnswerDoc(curQ, true, isAutoTimeout);
        }

        const nextIndex = currentIdxRef.current + 1;
        if (nextIndex >= att.questionOrder.length) {
          advancingRef.current = false;
          await finalizeExam(
            isAutoTimeout ? 'auto_submitted' : 'submitted',
            isAutoTimeout ? 'সর্বশেষ প্রশ্নের সময় শেষ হওয়ায় স্বয়ংক্রিয় জমা' : 'পরীক্ষার্থী নিজে জমা দিয়েছেন'
          );
          return;
        }

        const dur = Math.max(0, Math.round((Date.now() + clockOffsetMs - examStartMs) / 1000));
        await updateDoc(doc(db, 'examAttempts', att.attemptId), {
          currentQuestionIndex: nextIndex,
          currentQuestionStartedAt: serverTimestamp(),
          answeredCount: answeredIdsRef.current.size,
          lastHeartbeatAt: serverTimestamp(),
          durationSec: dur,
        });

        const nextQ = questionsMap.get(att.questionOrder[nextIndex]);
        const nowServer = Date.now() + clockOffsetMs;
        setSelectedOption('');
        setResponseText('');
        selectedOptRef.current = '';
        responseTextRef.current = '';
        draftDirtyRef.current = false;
        setCurrentIdx(nextIndex);
        currentIdxRef.current = nextIndex;
        setQuestionStartMs(nowServer);
        setRemainingSec(nextQ?.timeLimitSec ?? 30);
        setAttempt((prev) => (prev ? { ...prev, currentQuestionIndex: nextIndex } : prev));
      } catch (err) {
        console.error('Advance question error:', err);
        notify('পরবর্তী প্রশ্নে যেতে সাময়িক সমস্যা হয়েছে।', 'error');
      } finally {
        advancingRef.current = false;
      }
    },
    [questionsMap, saveAnswerDoc, finalizeExam, clockOffsetMs, examStartMs, notify]
  );

  // Record anti-cheating violation with debounce and progressive warning policy
  const recordViolation = useCallback(
    async (
      kind: 'tab_switch' | 'fullscreen_exit' | 'copy_attempt' | 'window_blur',
      detail: string,
      requireFullscreen = false
    ) => {
      if (phase !== 'active' || submittingRef.current) return;
      // Ignore tiny grace window (1.5s) right as fullscreen activates
      if (Date.now() - startedActiveTsRef.current < 1500) return;

      // Debounce simultaneous visibilitychange + window.blur firing together
      const now = Date.now();
      if (
        (kind === 'tab_switch' || kind === 'window_blur') &&
        now - lastViolationTsRef.current < 1500
      ) {
        return;
      }
      lastViolationTsRef.current = now;

      const att = attemptRef.current;
      if (!att) return;

      const nextTab =
        kind === 'tab_switch' || kind === 'window_blur'
          ? att.tabSwitchCount + 1
          : att.tabSwitchCount;
      const nextFs =
        kind === 'fullscreen_exit' ? att.fullscreenExitCount + 1 : att.fullscreenExitCount;
      const nextCopy =
        kind === 'copy_attempt' ? att.copyAttemptCount + 1 : att.copyAttemptCount;
      const nextTotal = att.totalViolations + 1;

      const dur = Math.max(0, Math.round((Date.now() + clockOffsetMs - examStartMs) / 1000));

      const updated: ExamAttempt = {
        ...att,
        status: 'warning',
        tabSwitchCount: nextTab,
        fullscreenExitCount: nextFs,
        copyAttemptCount: nextCopy,
        totalViolations: nextTotal,
      };
      setAttempt(updated);
      attemptRef.current = updated;

      await logEvent(
        att,
        kind === 'tab_switch' ? 'tab_switch' : kind,
        detail,
        nextTotal
      );

      if (nextTotal >= maxViolations) {
        const finalAction: AttemptStatus =
          settings.autoSubmitPolicy === 'disqualify' ? 'disqualified' : 'auto_submitted';
        await finalizeExam(
          finalAction,
          `সর্বোচ্চ অনুমোদিত নিয়ম ভঙ্গ (${maxViolations} বার) অতিক্রম করায় পরীক্ষা সমাপ্ত: ${detail}`,
          { tab: nextTab, fs: nextFs, copy: nextCopy, total: nextTotal }
        );
        return;
      }

      try {
        await updateDoc(doc(db, 'examAttempts', att.attemptId), {
          status: 'warning',
          tabSwitchCount: nextTab,
          fullscreenExitCount: nextFs,
          copyAttemptCount: nextCopy,
          totalViolations: nextTotal,
          lastHeartbeatAt: serverTimestamp(),
          durationSec: dur,
        });
      } catch (err) {
        console.error('Violation update error:', err);
      }

      const isFinalWarning = nextTotal === maxViolations - 1;
      setWarningModal({
        title: isFinalWarning
          ? `চূড়ান্ত সতর্কবার্তা (${toBnDigits(nextTotal)}/${toBnDigits(maxViolations)})`
          : `সতর্কবার্তা (${toBnDigits(nextTotal)}/${toBnDigits(maxViolations)})`,
        message:
          kind === 'fullscreen_exit'
            ? 'আপনি ফুলস্ক্রিন মোড থেকে বের হয়ে গেছেন। পরীক্ষা চালিয়ে যেতে পুনরায় ফুলস্ক্রিন চালু করুন।'
            : isFinalWarning
              ? settings.warningMessage2
              : 'সতর্কবার্তা! পরীক্ষার সময় অন্য ট্যাবে যাওয়া নিষিদ্ধ।',
        count: nextTotal,
        requireFullscreen: requireFullscreen || (!fullscreenUnsupported && !document.fullscreenElement),
      });
    },
    [
      phase,
      clockOffsetMs,
      examStartMs,
      logEvent,
      maxViolations,
      settings.autoSubmitPolicy,
      settings.warningMessage2,
      finalizeExam,
      fullscreenUnsupported,
    ]
  );

  // Individual server-synced countdown timer tick
  useEffect(() => {
    if (phase !== 'active' || !currentQuestion) return;

    const tick = () => {
      const nowServer = Date.now() + clockOffsetMs;
      const elapsedSec = Math.floor((nowServer - questionStartMs) / 1000);
      const rem = Math.max(0, currentQuestion.timeLimitSec - elapsedSec);
      setRemainingSec(rem);
      if (rem <= 0 && !advancingRef.current && !submittingRef.current) {
        void advanceQuestion(true);
      }
    };

    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [phase, currentQuestion, questionStartMs, clockOffsetMs, advanceQuestion]);

  // Periodic debounced auto-save for text/typing answers (quota-friendly)
  useEffect(() => {
    if (phase !== 'active' || !currentQuestion) return;
    if (currentQuestion.type === 'mcq' || currentQuestion.type === 'true_false') return;
    const id = setInterval(() => {
      if (draftDirtyRef.current && !advancingRef.current && !submittingRef.current) {
        void saveAnswerDoc(currentQuestion, false, true);
      }
    }, 3000);
    return () => clearInterval(id);
  }, [phase, currentQuestion, saveAnswerDoc]);

  // Periodic live monitoring heartbeat (every 25 seconds)
  useEffect(() => {
    if (phase !== 'active') return;
    const id = setInterval(async () => {
      const att = attemptRef.current;
      if (!att || submittingRef.current) return;
      const dur = Math.max(0, Math.round((Date.now() + clockOffsetMs - examStartMs) / 1000));
      try {
        await updateDoc(doc(db, 'examAttempts', att.attemptId), {
          lastHeartbeatAt: serverTimestamp(),
          connectionStatus: navigator.onLine ? 'online' : 'reconnecting',
          answeredCount: answeredIdsRef.current.size,
          durationSec: dur,
        });
      } catch {
        // Ignore transient offline heartbeat failure
      }
    }, 25000);
    return () => clearInterval(id);
  }, [phase, clockOffsetMs, examStartMs]);

  // Anti-cheating browser event listeners
  useEffect(() => {
    if (phase !== 'active') return;

    const handleVisibility = () => {
      if (document.hidden) {
        void recordViolation('tab_switch', 'ব্রাউজার ট্যাব পরিবর্তন বা মিনিমাইজ করা হয়েছে');
      }
    };

    const handleBlur = () => {
      if (!document.hidden) {
        void recordViolation('window_blur', 'পরীক্ষার উইন্ডো থেকে ফোকাস সরে গেছে');
      }
    };

    const handleFullscreenChange = () => {
      const activeFs = Boolean(document.fullscreenElement);
      setIsFullscreen(activeFs);
      if (!activeFs && !fullscreenUnsupported && !submittingRef.current) {
        void recordViolation('fullscreen_exit', 'ফুলস্ক্রিন মোড থেকে বের হয়ে যাওয়া হয়েছে', true);
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      if (attemptRef.current) {
        void logEvent(attemptRef.current, 'right_click', 'রাইট-ক্লিক ব্লক করা হয়েছে', attemptRef.current.totalViolations);
      }
    };

    const handleCopyCutPaste = (e: ClipboardEvent) => {
      e.preventDefault();
      const mapType: Record<string, ViolationEventType> = {
        copy: 'copy_attempt',
        cut: 'cut_attempt',
        paste: 'paste_attempt',
      };
      if (attemptRef.current) {
        void logEvent(
          attemptRef.current,
          mapType[e.type] || 'copy_attempt',
          `ক্লিপবোর্ড চেষ্টা (${e.type}) ব্লক করা হয়েছে`,
          attemptRef.current.totalViolations
        );
      }
      notify('পরীক্ষার সময় Copy, Cut বা Paste করা নিষিদ্ধ।', 'warning');
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const keyLower = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'x', 'u', 's', 'p'].includes(keyLower)) {
        e.preventDefault();
        void recordViolation('copy_attempt', `নিষিদ্ধ শর্টকাট Ctrl+${keyLower.toUpperCase()} ব্যবহার`);
      }
      if (e.key === 'F12') {
        e.preventDefault();
      }
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    const handleOnline = () => {
      setIsOnline(true);
      if (attemptRef.current) {
        void logEvent(attemptRef.current, 'reconnect', 'ইন্টারনেট পুনঃসংযোগ হয়েছে', attemptRef.current.totalViolations);
        void updateDoc(doc(db, 'examAttempts', attemptRef.current.attemptId), {
          connectionStatus: 'online',
          lastHeartbeatAt: serverTimestamp(),
        }).catch(() => {});
      }
    };

    const handleOffline = () => setIsOnline(false);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleCopyCutPaste);
    document.addEventListener('cut', handleCopyCutPaste);
    document.addEventListener('paste', handleCopyCutPaste);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleCopyCutPaste);
      document.removeEventListener('cut', handleCopyCutPaste);
      document.removeEventListener('paste', handleCopyCutPaste);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [phase, recordViolation, logEvent, notify, fullscreenUnsupported]);

  // OTP handlers
  const handleSendOtp = async () => {
    setOtpBusy(true);
    setOtpMessage('');
    try {
      const res = await fetch('/api/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mobile: applicant.normalizedMobile,
          applicantId: applicant.applicantId,
          examId: exam.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOtpMessage(data.error || 'OTP পাঠাতে ব্যর্থ হয়েছে।');
        return;
      }
      setOtpRequested(true);
      setOtpResendTimer(60);
      if (data.deliveryMode === 'preview_sandbox' && data.previewCode) {
        setOtpPreviewCode(data.previewCode);
        setOtpMessage(
          `SMS গেটওয়ে কনফিগার না থাকায় পরীক্ষামূলক OTP জেনারেট হয়েছে (${data.maskedMobile})।`
        );
      } else {
        setOtpPreviewCode(null);
        setOtpMessage(`${data.maskedMobile} নম্বরে ৬ ডিজিটের OTP পাঠানো হয়েছে।`);
      }
    } catch {
      setOtpMessage('সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    const clean = otpInput.replace(/\D/g, '');
    if (clean.length !== 6) {
      setOtpMessage('৬ ডিজিটের সঠিক OTP কোড লিখুন।');
      return;
    }
    setOtpBusy(true);
    setOtpMessage('');
    try {
      const res = await fetch('/api/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mobile: applicant.normalizedMobile,
          applicantId: applicant.applicantId,
          examId: exam.id,
          code: clean,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOtpMessage(data.error || 'OTP যাচাই ব্যর্থ হয়েছে।');
        return;
      }
      setOtpVerified(true);
      setOtpPreviewCode(null);
      notify('মোবাইল OTP সফলভাবে যাচাই হয়েছে।', 'success');
    } catch {
      setOtpMessage('OTP যাচাই করতে সার্ভার ত্রুটি ঘটেছে।');
    } finally {
      setOtpBusy(false);
    }
  };

  const requestFullscreenSafe = async (): Promise<boolean> => {
    try {
      if (!document.documentElement.requestFullscreen || document.fullscreenEnabled === false) {
        setFullscreenUnsupported(true);
        return false;
      }
      await document.documentElement.requestFullscreen();
      setIsFullscreen(true);
      setFullscreenUnsupported(false);
      return true;
    } catch {
      // Some embedded preview iframes disallow fullscreen API
      setFullscreenUnsupported(true);
      return false;
    }
  };

  // Start or resume examination
  const handleStartExam = async () => {
    setStartError('');
    if (!user) return;
    if (!rulesChecked) {
      setStartError('পরীক্ষা শুরু করার আগে নিয়মাবলিতে সম্মতি দিন।');
      return;
    }
    if (needsOtp && !otpVerified) {
      setStartError('অনুগ্রহ করে প্রথমে আপনার নিবন্ধিত মোবাইল নম্বর OTP দিয়ে যাচাই করুন।');
      return;
    }
    if (!exam.questionIds || exam.questionIds.length === 0) {
      setStartError('এই পরীক্ষায় এখনো কোনো প্রশ্ন যুক্ত করা হয়নি।');
      return;
    }

    // Attempt fullscreen inside direct user gesture
    await requestFullscreenSafe();
    setPhase('loading');

    try {
      const offset = await fetchServerClockOffsetMs();
      setClockOffsetMs(offset);

      // Load safe public questions (ZERO correct answers ever read!)
      const qMap = new Map<string, Question>();
      await Promise.all(
        exam.questionIds.map(async (qId) => {
          const snap = await getDoc(doc(db, 'questions', qId));
          if (snap.exists()) {
            const qData = snap.data() as Omit<Question, 'id'>;
            qMap.set(qId, { id: snap.id, ...qData });
          }
        })
      );

      const validIds = exam.questionIds.filter((id) => qMap.has(id));
      if (validIds.length === 0) {
        setStartError('সক্রিয় কোনো প্রশ্ন পাওয়া যায়নি। কর্তৃপক্ষের সাথে যোগাযোগ করুন।');
        setPhase('briefing');
        return;
      }
      setQuestionsMap(qMap);

      // Case 1: Resume an existing in-progress attempt (page refresh / reconnect)
      if (
        existingAttempt &&
        (existingAttempt.status === 'in_progress' || existingAttempt.status === 'warning')
      ) {
        const freshSnap = await getDoc(doc(db, 'examAttempts', existingAttempt.attemptId));
        if (!freshSnap.exists()) {
          setStartError('পূর্বের পরীক্ষার তথ্য পাওয়া যায়নি।');
          setPhase('briefing');
          return;
        }
        const fresh = freshSnap.data() as ExamAttempt;
        if (fresh.status !== 'in_progress' && fresh.status !== 'warning') {
          setStartError('এই পরীক্ষাটি ইতিমধ্যেই জমা হয়ে গেছে।');
          setPhase('briefing');
          return;
        }

        const nextRefresh = (fresh.refreshCount || 0) + 1;
        await updateDoc(doc(db, 'examAttempts', fresh.attemptId), {
          refreshCount: nextRefresh,
          connectionStatus: 'online',
          lastHeartbeatAt: serverTimestamp(),
        });
        await logEvent(
          fresh,
          'page_refresh',
          `পরীক্ষার্থী পুনরায় সংযুক্ত হয়েছেন (মোট রিফ্রেশ: ${nextRefresh})`,
          fresh.totalViolations
        );

        // Load already saved answers
        const ansSnap = await getDocs(
          query(collection(db, 'answers'), where('attemptId', '==', fresh.attemptId), limit(200))
        );
        const answered = new Set<string>();
        const activeQId = fresh.questionOrder[fresh.currentQuestionIndex];
        ansSnap.forEach((d) => {
          const a = d.data() as AnswerDoc;
          if (a.selectedOption || a.responseText) answered.add(a.questionId);
          if (a.questionId === activeQId && !a.locked) {
            setSelectedOption(a.selectedOption || '');
            setResponseText(a.responseText || '');
            selectedOptRef.current = a.selectedOption || '';
            responseTextRef.current = a.responseText || '';
          }
        });
        setAnsweredIds(answered);
        answeredIdsRef.current = answered;

        const qStartedMs = fresh.currentQuestionStartedAt?.toMillis() ?? Date.now() + offset;
        const exStartedMs = fresh.startedAt?.toMillis() ?? Date.now() + offset;

        const resumed: ExamAttempt = { ...fresh, refreshCount: nextRefresh };
        setAttempt(resumed);
        attemptRef.current = resumed;
        setCurrentIdx(fresh.currentQuestionIndex);
        currentIdxRef.current = fresh.currentQuestionIndex;
        setQuestionStartMs(qStartedMs);
        setExamStartMs(exStartedMs);
        startedActiveTsRef.current = Date.now();
        setPhase('active');
        return;
      }

      // Case 2: Create a brand new examination attempt (with atomic lock in live mode!)
      const questionOrder = exam.randomQuestionOrder ? shuffleArray(validIds) : validIds;
      const totalMarks = validIds.reduce((sum, id) => sum + (qMap.get(id)?.marks || 0), 0);
      const attemptId = generateDocId(isTestMode ? 'test_att' : 'att');

      const newAttemptPayload = {
        attemptId,
        examId: exam.id,
        examTitle: exam.title.slice(0, 240),
        applicantId: applicant.applicantId,
        applicantName: applicant.fullName.slice(0, 160),
        normalizedMobile: applicant.normalizedMobile,
        ownerUid: user.uid,
        isTestMode,
        status: 'in_progress' as const,
        questionOrder,
        currentQuestionIndex: 0,
        currentQuestionStartedAt: serverTimestamp(),
        startedAt: serverTimestamp(),
        lastHeartbeatAt: serverTimestamp(),
        submittedAt: null,
        answeredCount: 0,
        totalQuestions: questionOrder.length,
        totalMarks,
        tabSwitchCount: 0,
        fullscreenExitCount: 0,
        copyAttemptCount: 0,
        refreshCount: 0,
        totalViolations: 0,
        connectionStatus: 'online' as const,
        rulesAccepted: true,
        otpVerified: Boolean(otpVerified),
        evaluated: false,
        durationSec: 0,
      };

      const batch = writeBatch(db);
      if (!isTestMode) {
        // MANDATORY: Atomic ONE MOBILE NUMBER = ONE EXAM ATTEMPT lock
        const lockId = `${exam.id}_${applicant.normalizedMobile}`;
        batch.set(doc(db, 'examAttemptLocks', lockId), {
          examId: exam.id,
          normalizedMobile: applicant.normalizedMobile,
          applicantId: applicant.applicantId,
          ownerUid: user.uid,
          attemptId,
          isTestMode: false,
          createdAt: serverTimestamp(),
        });
      }
      batch.set(doc(db, 'examAttempts', attemptId), newAttemptPayload);
      await batch.commit();

      const localAtt: ExamAttempt = {
        ...(newAttemptPayload as unknown as ExamAttempt),
      };
      setAttempt(localAtt);
      attemptRef.current = localAtt;
      setCurrentIdx(0);
      currentIdxRef.current = 0;

      const nowServer = Date.now() + offset;
      setQuestionStartMs(nowServer);
      setExamStartMs(nowServer);
      setRemainingSec(qMap.get(questionOrder[0])?.timeLimitSec ?? 30);
      startedActiveTsRef.current = Date.now();

      await logEvent(
        localAtt,
        'exam_started',
        isTestMode ? 'অ্যাডমিন টেস্ট পরীক্ষা শুরু হয়েছে' : 'লাইভ বাছাই পরীক্ষা শুরু হয়েছে',
        0
      );

      setPhase('active');
    } catch (err) {
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
      const errCode = getFirebaseErrorCode(err);
      if (isPermissionDeniedError(err)) {
        setStartError(
          'এই মোবাইল নম্বর দিয়ে এই পরীক্ষায় ইতিমধ্যেই একবার অংশগ্রহণ করা হয়েছে অথবা আপনার আবেদনটি এখনো অনুমোদিত নয়। প্রতিটি মোবাইল নম্বরের জন্য মাত্র ১ বার পরীক্ষার সুযোগ রয়েছে।'
        );
      } else if (errCode === 'unavailable' || errCode === 'deadline-exceeded') {
        setStartError(`ডাটাবেস সার্ভারে সাময়িক সংযোগ সমস্যা হয়েছে (${errCode})। ইন্টারনেট সংযোগ যাচাই করে পুনরায় চেষ্টা করুন।`);
      } else {
        setStartError(
          `পরীক্ষা শুরু করা যায়নি${errCode ? ` (কোড: ${errCode})` : ''}। অনুগ্রহ করে আবার চেষ্টা করুন।`
        );
      }
      setPhase('briefing');
    }
  };

  // ==================== RENDER BRIEFING ====================
  if (phase === 'briefing') {
    const isResume = Boolean(
      existingAttempt &&
        (existingAttempt.status === 'in_progress' || existingAttempt.status === 'warning')
    );

    return (
      <div className="min-h-screen bg-[#F5F7FA] py-8 px-4">
        <div className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-xl overflow-hidden">
          {isTestMode && (
            <div className="bg-amber-700 text-white px-6 py-2.5 text-xs font-semibold flex items-center justify-between">
              <span>টেস্ট এক্সাম মোড (TEST MODE) — এটি প্রকৃত পরীক্ষার্থীদের ফলাফলে প্রভাব ফেলবে না</span>
              <span>অ্যাডমিন প্রিভিউ</span>
            </div>
          )}

          <div className="p-6 sm:p-8 border-b border-slate-200">
            <p className="text-xs text-slate-500">
              {settings.officeName} · {settings.location}
            </p>
            <h1 className="text-2xl font-bold text-[#0F294A] mt-1">{exam.title}</h1>
            {exam.description && (
              <p className="text-sm text-slate-600 mt-1.5">{exam.description}</p>
            )}
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            {/* Candidate Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 bg-[#F2F6FA] border border-slate-200 rounded-lg text-sm">
              <div>
                <span className="text-xs text-slate-500 block">পরীক্ষার্থীর নাম</span>
                <span className="font-bold text-slate-900">{applicant.fullName}</span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">আবেদন আইডি</span>
                <span className="font-mono font-semibold text-[#0F294A] tabular-nums">
                  {applicant.applicantId}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">নিবন্ধিত মোবাইল</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {toBnDigits(applicant.normalizedMobile)}
                </span>
              </div>
            </div>

            {/* Exam Quick Specs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <SpecCell label="মোট প্রশ্ন" value={`${toBnDigits(exam.totalQuestions)} টি`} />
              <SpecCell label="মোট নম্বর" value={toBnDigits(exam.totalMarks)} />
              <SpecCell label="পাস নম্বর" value={toBnDigits(exam.passMarks)} />
              <SpecCell
                label="সর্বোচ্চ সতর্কতা"
                value={`${toBnDigits(maxViolations)} বার`}
              />
            </div>

            {/* Rules */}
            <div className="space-y-3 text-sm text-slate-700">
              <h2 className="font-bold text-slate-900">পরীক্ষার নির্দেশাবলি ও নিরাপত্তা বিধি</h2>
              {exam.instructions && (
                <p className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg whitespace-pre-line text-slate-800">
                  {exam.instructions}
                </p>
              )}
              <ul className="space-y-1.5 list-disc list-inside text-slate-700 leading-relaxed">
                <li>প্রতিটি প্রশ্নের জন্য আলাদা কাউন্টডাউন টাইমার থাকবে। সময় শেষ হলে উত্তর স্বয়ংক্রিয়ভাবে সংরক্ষিত ও লক হয়ে পরবর্তী প্রশ্ন আসবে।</li>
                <li>পেজ রিফ্রেশ করলেও সার্ভার-নিয়ন্ত্রিত টাইমার রিসেট হবে না।</li>
                <li>পরবর্তী প্রশ্নে চলে গেলে আর পূর্বের প্রশ্নে ফিরে যাওয়া যাবে না।</li>
                <li>পরীক্ষাটি ফুলস্ক্রিন মোডে অনুষ্ঠিত হবে। অন্য ট্যাবে যাওয়া, ব্রাউজার মিনিমাইজ করা, Copy/Paste বা Right-Click নিষিদ্ধ এবং প্রতিটি ঘটনা অডিট লগে সংরক্ষিত হবে।</li>
                <li>সর্বোচ্চ {toBnDigits(maxViolations)} বার নিয়ম ভঙ্গ করলে পরীক্ষা স্বয়ংক্রিয়ভাবে {settings.autoSubmitPolicy === 'disqualify' ? 'বাতিল (অযোগ্য)' : 'জমা'} হয়ে যাবে।</li>
                {!isTestMode && (
                  <li>একটি মোবাইল নম্বর দিয়ে এই পরীক্ষায় কেবলমাত্র একবারই অংশগ্রহণ করা যাবে।</li>
                )}
              </ul>
              <p className="text-xs text-slate-500 pt-1">
                নোট: একটি সাধারণ ওয়েব ব্রাউজার ডিভাইসের অপারেটিং সিস্টেম সম্পূর্ণ লক করতে পারে না; তবে
                সকল ট্যাব পরিবর্তন, ফুলস্ক্রিন ত্যাগ, রিফ্রেশ ও ক্লিপবোর্ড কার্যক্রম ব্রাউজার ও সার্ভার
                পর্যায়ে পর্যবেক্ষণ ও সংরক্ষণ করা হয়। কোনো গোপন ক্যামেরা বা অননুমোদিত ডিভাইস অ্যাক্সেস
                ব্যবহার করা হয় না।
              </p>
            </div>

            {/* Mobile OTP Verification Step */}
            {needsOtp && (
              <div className="p-4 sm:p-5 border border-slate-200 rounded-lg bg-[#F8FAFC] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-sm text-[#0F294A]">
                    <KeyRound className="w-4 h-4" />
                    <span>মোবাইল নম্বর OTP যাচাইকরণ (বাধ্যতামূলক)</span>
                  </div>
                  {otpVerified && (
                    <span className="text-xs font-semibold text-[#15803D] inline-flex items-center gap-1">
                      <CheckCircle2 className="w-4 h-4" />
                      যাচাইকৃত
                    </span>
                  )}
                </div>

                {!otpVerified && (
                  <>
                    <p className="text-xs text-slate-600">
                      আপনার নিবন্ধিত নম্বর{' '}
                      <strong className="font-mono tabular-nums">
                        {toBnDigits(applicant.normalizedMobile)}
                      </strong>{' '}
                      যাচাই করতে নিচের বাটনে ক্লিক করে ৬ ডিজিটের কোড সংগ্রহ করুন।
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleSendOtp}
                        disabled={otpBusy || otpResendTimer > 0}
                        className="px-4 py-2 text-xs font-semibold bg-[#0F294A] text-white rounded-lg hover:bg-[#173B66] disabled:opacity-50"
                      >
                        {otpResendTimer > 0
                          ? `পুনরায় পাঠান (${toBnDigits(otpResendTimer)} সে.)`
                          : otpRequested
                            ? 'নতুন OTP পাঠান'
                            : 'OTP কোড পাঠান'}
                      </button>

                      {otpRequested && (
                        <>
                          <input
                            type="text"
                            maxLength={6}
                            value={otpInput}
                            onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                            placeholder="৬ ডিজিট কোড"
                            className="w-36 px-3 py-1.5 text-sm font-mono tabular-nums tracking-widest border border-slate-300 rounded-lg bg-white"
                          />
                          <button
                            type="button"
                            onClick={handleVerifyOtp}
                            disabled={otpBusy}
                            className="px-4 py-2 text-xs font-semibold bg-[#15803D] text-white rounded-lg hover:bg-[#166534] disabled:opacity-50"
                          >
                            যাচাই করুন
                          </button>
                        </>
                      )}
                    </div>
                    {otpMessage && <p className="text-xs text-slate-700">{otpMessage}</p>}
                    {otpPreviewCode && (
                      <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900">
                        স্যান্ডবক্স পরীক্ষামূলক OTP কোড:{' '}
                        <strong className="font-mono text-sm tracking-widest">
                          {otpPreviewCode}
                        </strong>{' '}
                        (প্রোডাকশনে `.env`-এ SMS গেটওয়ে যুক্ত করলে সরাসরি মোবাইলে SMS যাবে)
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Confirmation Checkbox */}
            <label className="flex items-start gap-3 p-4 rounded-lg bg-[#F2F6FA] border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={rulesChecked}
                onChange={(e) => setRulesChecked(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-400 text-[#0F294A]"
              />
              <span className="text-sm font-medium text-slate-900">
                আমি উপরের সকল পরীক্ষার নিয়ম-কানুন ও নিরাপত্তা নীতিমালা পড়েছি এবং মেনে চলতে সম্মত।
              </span>
            </label>

            {startError && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{startError}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onExit}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
              >
                ফিরে যান
              </button>
              <button
                type="button"
                onClick={handleStartExam}
                disabled={!rulesChecked || (needsOtp && !otpVerified)}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] disabled:opacity-50 transition-colors"
              >
                <Maximize2 className="w-4 h-4" />
                {isResume
                  ? 'ফুলস্ক্রিনে পরীক্ষা পুনরায় চালু করুন'
                  : isTestMode
                    ? 'টেস্ট পরীক্ষা শুরু করুন'
                    : 'ফুলস্ক্রিনে পরীক্ষা শুরু করুন'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== LOADING / SUBMITTING ====================
  if (phase === 'loading' || phase === 'submitting') {
    return (
      <div className="min-h-screen bg-[#F5F7FA] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-sm w-full text-center">
          <div className="w-10 h-10 border-4 border-slate-200 border-t-[#0F294A] rounded-full animate-spin mx-auto mb-4" />
          <h2 className="text-base font-bold text-slate-900">
            {phase === 'loading'
              ? 'পরীক্ষা প্রস্তুত করা হচ্ছে...'
              : 'আপনার উত্তর নিরাপদে জমা হচ্ছে...'}
          </h2>
          <p className="text-xs text-slate-500 mt-1">অনুগ্রহ করে ব্রাউজার বন্ধ করবেন না।</p>
        </div>
      </div>
    );
  }

  // ==================== FINISHED ====================
  if (phase === 'finished') {
    return (
      <div className="min-h-screen bg-[#F5F7FA] py-8 px-4 space-y-6">
        <div className="no-print max-w-3xl mx-auto bg-white border border-slate-200 rounded-xl p-8 text-center">
          <div
            className={`w-14 h-14 rounded-full mx-auto mb-4 flex items-center justify-center ${
              finalStatus === 'disqualified'
                ? 'bg-red-50 text-[#B91C1C]'
                : 'bg-[#ECFDF3] text-[#15803D]'
            }`}
          >
            {finalStatus === 'disqualified' ? (
              <ShieldAlert className="w-7 h-7" />
            ) : (
              <CheckCircle2 className="w-7 h-7" />
            )}
          </div>
          <h1 className="text-2xl font-bold text-slate-900">
            {finalStatus === 'disqualified'
              ? 'নিয়ম ভঙ্গের কারণে পরীক্ষা বাতিল করা হয়েছে'
              : finalStatus === 'auto_submitted'
                ? 'পরীক্ষা স্বয়ংক্রিয়ভাবে জমা হয়েছে'
                : 'আপনার পরীক্ষা সফলভাবে সম্পন্ন হয়েছে!'}
          </h1>
          <p className="text-sm text-slate-600 mt-2 max-w-lg mx-auto leading-relaxed">
            {isTestMode
              ? 'এটি অ্যাডমিন টেস্ট এক্সাম মোড। নিচে স্বয়ংক্রিয় মূল্যায়নের পূর্ণাঙ্গ ফলাফল দেখানো হয়েছে।'
              : 'আপনার সকল উত্তর নিরাপদে সার্ভারে সংরক্ষিত হয়েছে। কর্তৃপক্ষ কর্তৃক মূল্যায়ন ও প্রকাশনার পর আপনি আপনার ড্যাশবোর্ডে ফলাফল দেখতে পারবেন।'}
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-6 text-sm">
            <SpecCell label="অবস্থা" value={ATTEMPT_STATUS_LABELS[finalStatus]} />
            <SpecCell
              label="উত্তর প্রদান"
              value={`${toBnDigits(answeredIds.size)} / ${toBnDigits(attempt?.totalQuestions || 0)}`}
            />
            <SpecCell label="ব্যয়িত সময়" value={formatDurationBn(finalDurationSec)} />
            <SpecCell label="নিয়ম ভঙ্গ" value={`${toBnDigits(finalViolations)} বার`} />
          </div>

          <button
            type="button"
            onClick={onExit}
            className="px-6 py-2.5 bg-[#0F294A] text-white text-sm font-semibold rounded-lg hover:bg-[#173B66]"
          >
            {isTestMode ? 'অ্যাডমিন প্যানেলে ফিরে যান' : 'আমার ড্যাশবোর্ডে ফিরে যান'}
          </button>
        </div>

        {isTestMode && testResult && (
          <PrintableResultCard
            result={testResult}
            applicant={applicant}
            settings={settings}
            answers={testAnswers}
            questionsMap={questionsMap}
            keysMap={testKeysMap}
            showAnswerKeys
            embedded
          />
        )}
      </div>
    );
  }

  // ==================== ACTIVE DISTRACTION-FREE EXAM ====================
  const totalQ = attempt?.questionOrder.length || 1;
  const progressPct = Math.round(((currentIdx + 1) / totalQ) * 100);
  const timerUrgent = remainingSec <= 10;
  const timerWarn = remainingSec > 10 && remainingSec <= 20;

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col exam-no-select">
      {isTestMode && (
        <div className="bg-amber-700 text-white px-4 py-1.5 text-xs font-semibold text-center">
          TEST MODE — অ্যাডমিন পরীক্ষামূলক পরীক্ষা (প্রকৃত ফলাফলে যুক্ত হবে না)
        </div>
      )}

      {/* Distraction-free top bar */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5 sticky top-0 z-30">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#0F294A] truncate">{applicant.fullName}</p>
            <p className="text-xs text-slate-500 flex items-center gap-2">
              <span className="font-mono tabular-nums">{applicant.applicantId}</span>
              <span>·</span>
              <span>
                প্রশ্ন {toBnDigits(currentIdx + 1)} / {toBnDigits(totalQ)}
              </span>
              {savedNotice && (
                <>
                  <span>·</span>
                  <span className="text-[#15803D] font-medium">{savedNotice}</span>
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-600">
              {isOnline ? (
                <Wifi className="w-3.5 h-3.5 text-[#15803D]" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-[#B91C1C]" />
              )}
              <span>{isOnline ? 'সংযুক্ত' : 'অফলাইন'}</span>
              <span className="mx-1 text-slate-300">|</span>
              <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
              <span className="font-mono tabular-nums">
                সতর্কতা: {toBnDigits(attempt?.totalViolations ?? 0)}/{toBnDigits(maxViolations)}
              </span>
            </div>

            {/* Individual Question Countdown Timer */}
            <div
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg border font-mono text-lg font-bold tabular-nums ${
                timerUrgent
                  ? 'bg-red-50 border-red-300 text-[#B91C1C]'
                  : timerWarn
                    ? 'bg-amber-50 border-amber-300 text-[#B45309]'
                    : 'bg-[#F2F6FA] border-slate-300 text-[#0F294A]'
              }`}
              aria-live="off"
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>{formatDurationSec(remainingSec)}</span>
            </div>
          </div>
        </div>

        {/* Clean thin progress line */}
        <div className="max-w-4xl mx-auto mt-3 h-1.5 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-[#0F294A] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </header>

      {/* Main Question Canvas */}
      <main className="flex-1 flex items-start justify-center px-4 py-8 sm:py-12">
        {currentQuestion && (
          <div className="max-w-3xl w-full bg-white border border-slate-200 rounded-xl p-6 sm:p-10 space-y-6">
            {/* Unboxed metadata row */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#0F294A]">
                  প্রশ্ন {toBnDigits(currentIdx + 1)}
                </span>
                <span>·</span>
                <span>{QUESTION_TYPE_LABELS[currentQuestion.type]}</span>
                <span>·</span>
                <span>{currentQuestion.category}</span>
              </div>
              <div className="font-mono tabular-nums font-semibold text-slate-700">
                নম্বর: {toBnDigits(currentQuestion.marks)} · সময়:{' '}
                {toBnDigits(currentQuestion.timeLimitSec)} সেকেন্ড
              </div>
            </div>

            {/* Question Stem */}
            <h2 className="text-xl sm:text-2xl font-semibold text-slate-900 leading-relaxed whitespace-pre-line">
              {currentQuestion.questionText}
            </h2>

            {/* Answer Input by Question Type */}
            {currentQuestion.type === 'mcq' && (
              <div className="space-y-3 pt-1">
                {currentOptions.map((opt) => {
                  const active = selectedOption === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => {
                        setSelectedOption(opt.code);
                        selectedOptRef.current = opt.code;
                        void saveAnswerDoc(currentQuestion, false, true);
                      }}
                      className={`w-full text-left flex items-start gap-3.5 p-4 rounded-xl border transition-colors ${
                        active
                          ? 'bg-[#F2F6FA] border-[#0F294A] text-[#0F294A]'
                          : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50 hover:border-slate-300'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-md flex items-center justify-center text-sm font-bold shrink-0 ${
                          active
                            ? 'bg-[#0F294A] text-white'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {opt.bnLetter}
                      </span>
                      <span className="text-base leading-snug pt-0.5">{opt.text}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {currentQuestion.type === 'true_false' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                {[
                  { code: 'TRUE', label: 'সত্য (True)' },
                  { code: 'FALSE', label: 'মিথ্যা (False)' },
                ].map((opt) => {
                  const active = selectedOption === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => {
                        setSelectedOption(opt.code);
                        selectedOptRef.current = opt.code;
                        void saveAnswerDoc(currentQuestion, false, true);
                      }}
                      className={`p-5 rounded-xl border text-center text-base font-semibold transition-colors ${
                        active
                          ? 'bg-[#0F294A] border-[#0F294A] text-white'
                          : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}

            {currentQuestion.type === 'fill_blank' && (
              <div className="pt-1">
                <label className="block text-xs font-semibold text-slate-600 mb-2">
                  সঠিক শব্দ / উত্তর লিখুন:
                </label>
                <input
                  type="text"
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  value={responseText}
                  onChange={(e) => {
                    setResponseText(e.target.value);
                    responseTextRef.current = e.target.value;
                    draftDirtyRef.current = true;
                  }}
                  onBlur={() => {
                    if (draftDirtyRef.current) void saveAnswerDoc(currentQuestion, false, true);
                  }}
                  placeholder="এখানে আপনার উত্তর লিখুন..."
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base text-slate-900 focus:border-[#0F294A] focus:outline-none select-text"
                />
              </div>
            )}

            {currentQuestion.type === 'short_answer' && (
              <div className="pt-1">
                <label className="block text-xs font-semibold text-slate-600 mb-2">
                  আপনার সংক্ষিপ্ত উত্তর লিখুন (স্বয়ংক্রিয়ভাবে সংরক্ষিত হবে):
                </label>
                <textarea
                  rows={6}
                  autoFocus
                  autoComplete="off"
                  maxLength={5000}
                  value={responseText}
                  onChange={(e) => {
                    setResponseText(e.target.value);
                    responseTextRef.current = e.target.value;
                    draftDirtyRef.current = true;
                  }}
                  onBlur={() => {
                    if (draftDirtyRef.current) void saveAnswerDoc(currentQuestion, false, true);
                  }}
                  placeholder="স্পষ্ট ও সংক্ষেপে উত্তর লিখুন..."
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base text-slate-900 leading-relaxed focus:border-[#0F294A] focus:outline-none select-text"
                />
                <div className="text-right text-xs text-slate-400 mt-1 font-mono tabular-nums">
                  {toBnDigits(responseText.length)} / ৫০০০ অক্ষর
                </div>
              </div>
            )}

            {(currentQuestion.type === 'english_typing' ||
              currentQuestion.type === 'bangla_typing') && (
              <div className="space-y-4 pt-1">
                <div className="p-4 sm:p-5 rounded-xl bg-[#F8FAFC] border border-slate-200 leading-loose text-base sm:text-lg tracking-wide exam-no-select">
                  <TypingReferenceDisplay
                    target={currentQuestion.typingText || currentQuestion.questionText}
                    typed={responseText}
                  />
                </div>

                <textarea
                  rows={4}
                  autoFocus
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={responseText}
                  onPaste={(e) => e.preventDefault()}
                  onChange={(e) => {
                    setResponseText(e.target.value);
                    responseTextRef.current = e.target.value;
                    draftDirtyRef.current = true;
                  }}
                  placeholder={
                    currentQuestion.type === 'bangla_typing'
                      ? 'উপরের বাংলা লেখাটি হুবহু এখানে টাইপ করুন...'
                      : 'Type the exact English passage shown above...'
                  }
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base text-slate-900 leading-relaxed focus:border-[#0F294A] focus:outline-none select-text"
                />

                {liveTypingStats && (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center text-xs">
                    <TypingStatCell label="গতি (WPM)" value={toBnDigits(liveTypingStats.wpm)} />
                    <TypingStatCell
                      label="নির্ভুলতা"
                      value={`${toBnDigits(liveTypingStats.accuracy)}%`}
                    />
                    <TypingStatCell
                      label="সঠিক অক্ষর"
                      value={toBnDigits(liveTypingStats.correctChars)}
                      tone="green"
                    />
                    <TypingStatCell
                      label="ভুল অক্ষর"
                      value={toBnDigits(liveTypingStats.incorrectChars)}
                      tone="red"
                    />
                    <TypingStatCell
                      label="বাকি / অতিরিক্ত"
                      value={`${toBnDigits(liveTypingStats.missingChars)} / ${toBnDigits(liveTypingStats.extraChars)}`}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Action Footer */}
            <div className="flex items-center justify-between gap-4 pt-5 border-t border-slate-200">
              <div className="text-xs text-slate-500">
                {currentIdx + 1 < totalQ
                  ? `পরবর্তী: প্রশ্ন ${toBnDigits(currentIdx + 2)} (পূর্বের প্রশ্নে ফেরা যাবে না)`
                  : 'এটিই পরীক্ষার সর্বশেষ প্রশ্ন'}
              </div>
              <button
                type="button"
                onClick={() => void advanceQuestion(false)}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#0F294A] text-white text-sm font-semibold rounded-lg hover:bg-[#173B66] transition-colors whitespace-nowrap shrink-0"
              >
                <span>
                  {currentIdx + 1 < totalQ ? 'সংরক্ষণ ও পরবর্তী প্রশ্ন' : 'পরীক্ষা জমা দিন'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Fullscreen indicator helper if not in fullscreen and no modal open */}
      {!isFullscreen && !fullscreenUnsupported && !warningModal && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 bg-red-800 text-white px-4 py-2.5 rounded-lg shadow-lg flex items-center gap-3 text-xs font-semibold">
          <span>ফুলস্ক্রিন বন্ধ রয়েছে!</span>
          <button
            type="button"
            onClick={() => void requestFullscreenSafe()}
            className="px-2.5 py-1 bg-white text-red-900 rounded font-bold"
          >
            ফুলস্ক্রিন চালু করুন
          </button>
        </div>
      )}

      {/* Anti-Cheating Warning Modal */}
      {warningModal && (
        <div
          className="fixed inset-0 z-[95] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="bg-white border-2 border-[#B91C1C] rounded-xl max-w-md w-full p-6 text-center shadow-2xl">
            <div className="w-12 h-12 rounded-full bg-red-50 text-[#B91C1C] flex items-center justify-center mx-auto mb-3">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-[#991B1B]">{warningModal.title}</h3>
            <p className="text-sm text-slate-700 mt-2 leading-relaxed">{warningModal.message}</p>
            <p className="text-xs text-slate-500 mt-3">
              এই ঘটনাটি সময়সহ পরীক্ষার অডিট লগে সংরক্ষণ করা হয়েছে।
            </p>
            <button
              type="button"
              onClick={async () => {
                if (warningModal.requireFullscreen && !fullscreenUnsupported) {
                  await requestFullscreenSafe();
                }
                setWarningModal(null);
              }}
              className="mt-5 w-full px-5 py-2.5 bg-[#0F294A] text-white text-sm font-semibold rounded-lg hover:bg-[#173B66]"
            >
              {warningModal.requireFullscreen && !fullscreenUnsupported
                ? 'ফুলস্ক্রিনে ফিরে পরীক্ষা চালিয়ে যান'
                : 'বুঝেছি, পরীক্ষায় ফিরে যান'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function TypingReferenceDisplay({ target, typed }: { target: string; typed: string }) {
  const targetArr = Array.from(target.trim());
  const typedArr = Array.from(typed);
  return (
    <span>
      {targetArr.map((ch, idx) => {
        if (idx < typedArr.length) {
          const ok = typedArr[idx] === ch;
          return (
            <span
              key={idx}
              className={
                ok ? 'text-[#15803D] bg-[#ECFDF3]' : 'text-[#B91C1C] bg-[#FEF2F2] underline'
              }
            >
              {ch}
            </span>
          );
        }
        if (idx === typedArr.length) {
          return (
            <span key={idx} className="bg-[#0F294A] text-white px-[1px] rounded-[2px]">
              {ch}
            </span>
          );
        }
        return (
          <span key={idx} className="text-slate-600">
            {ch}
          </span>
        );
      })}
    </span>
  );
}

function SpecCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
      <span className="text-xs text-slate-500 block">{label}</span>
      <span className="text-sm font-bold text-slate-900 font-mono tabular-nums mt-0.5 block">
        {value}
      </span>
    </div>
  );
}

function TypingStatCell({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  tone?: 'neutral' | 'green' | 'red';
}) {
  const cls =
    tone === 'green'
      ? 'text-[#15803D]'
      : tone === 'red'
        ? 'text-[#B91C1C]'
        : 'text-slate-900';
  return (
    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
      <span className="text-[11px] text-slate-500 block">{label}</span>
      <span className={`text-sm font-bold font-mono tabular-nums ${cls}`}>{value}</span>
    </div>
  );
}
