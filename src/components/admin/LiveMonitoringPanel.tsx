import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Eye,
  RotateCcw,
  ShieldBan,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { useApp } from '../../context/AppContext';
import { recordAuditLog } from '../../lib/audit';
import { formatDurationSec, formatTimestampBn, toBnDigits } from '../../lib/utils';
import {
  ATTEMPT_STATUS_LABELS,
  type Applicant,
  type Exam,
  type ExamAttempt,
  type QuestionWithKey,
  type ViolationLog,
} from '../../types';
import { ConfirmDialog } from '../ConfirmDialog';

interface LiveMonitoringPanelProps {
  applicants: Applicant[];
  exams: Exam[];
  questions: QuestionWithKey[];
  onRefresh: () => Promise<void>;
}

const EVENT_LABELS: Record<string, string> = {
  tab_switch: 'ট্যাব পরিবর্তন',
  visibility_hidden: 'ব্রাউজার মিনিমাইজ/অদৃশ্য',
  window_blur: 'উইন্ডো ফোকাস হারানো',
  fullscreen_exit: 'ফুলস্ক্রিন ত্যাগ',
  copy_attempt: 'কপি করার চেষ্টা',
  paste_attempt: 'পেস্ট করার চেষ্টা',
  cut_attempt: 'কাট করার চেষ্টা',
  right_click: 'রাইট-ক্লিক ব্লক',
  page_refresh: 'পেজ রিফ্রেশ / পুনঃসংযোগ',
  reconnect: 'ইন্টারনেট পুনঃসংযোগ',
  exam_started: 'পরীক্ষা শুরু',
  exam_submitted: 'পরীক্ষা জমা',
  auto_submitted: 'স্বয়ংক্রিয় জমা',
  disqualified: 'অযোগ্য ঘোষিত',
};

export function LiveMonitoringPanel({
  applicants,
  exams,
  questions,
  onRefresh,
}: LiveMonitoringPanelProps) {
  const { authReady, firebaseAdminReady, notify } = useApp();

  const [liveAttempts, setLiveAttempts] = useState<ExamAttempt[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [nowTick, setNowTick] = useState(Date.now());

  const [inspectAttempt, setInspectAttempt] = useState<ExamAttempt | null>(null);
  const [inspectLogs, setInspectLogs] = useState<ViolationLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  const [disqualifyTarget, setDisqualifyTarget] = useState<ExamAttempt | null>(null);
  const [resetTarget, setResetTarget] = useState<ExamAttempt | null>(null);
  const [busy, setBusy] = useState(false);

  // Real-time Firestore listener for LIVE attempts only (never test mode)
  useEffect(() => {
    if (!authReady || !firebaseAdminReady) {
      setLiveAttempts([]);
      return;
    }
    const q = query(
      collection(db, 'examAttempts'),
      where('isTestMode', '==', false),
      limit(150)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ExamAttempt);
        list.sort((a, b) => (b.startedAt?.toMillis() ?? 0) - (a.startedAt?.toMillis() ?? 0));
        setLiveAttempts(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'examAttempts')
    );
    return unsub;
  }, [authReady, firebaseAdminReady]);

  // 1-second local UI countdown tick for live remaining times
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const qMap = useMemo(() => {
    const m = new Map<string, QuestionWithKey>();
    questions.forEach((q) => m.set(q.id, q));
    return m;
  }, [questions]);

  const approvedApplicants = useMemo(
    () =>
      applicants.filter(
        (a) => a.status === 'approved' || a.status === 'shortlisted' || a.status === 'selected'
      ),
    [applicants]
  );

  const scopedAttempts = useMemo(
    () =>
      liveAttempts.filter(
        (a) => selectedExamId === 'all' || a.examId === selectedExamId
      ),
    [liveAttempts, selectedExamId]
  );

  const attemptedApplicantIds = useMemo(
    () => new Set(scopedAttempts.map((a) => a.applicantId)),
    [scopedAttempts]
  );

  const notStartedApplicants = useMemo(
    () => approvedApplicants.filter((a) => !attemptedApplicantIds.has(a.applicantId)),
    [approvedApplicants, attemptedApplicantIds]
  );

  const counts = useMemo(() => {
    let inProgress = 0;
    let warning = 0;
    let submitted = 0;
    let autoSub = 0;
    let disq = 0;
    scopedAttempts.forEach((a) => {
      if (a.status === 'in_progress') inProgress += 1;
      else if (a.status === 'warning') warning += 1;
      else if (a.status === 'submitted') submitted += 1;
      else if (a.status === 'auto_submitted') autoSub += 1;
      else if (a.status === 'disqualified') disq += 1;
    });
    return {
      notStarted: notStartedApplicants.length,
      inProgress,
      warning,
      submitted,
      autoSub,
      disq,
    };
  }, [scopedAttempts, notStartedApplicants]);

  const visibleAttempts = useMemo(
    () =>
      scopedAttempts.filter(
        (a) => statusFilter === 'all' || statusFilter === 'not_started' || a.status === statusFilter
      ),
    [scopedAttempts, statusFilter]
  );

  const openLogs = async (att: ExamAttempt) => {
    setInspectAttempt(att);
    setLogsLoading(true);
    try {
      const snap = await getDocs(
        query(
          collection(db, 'violationLogs'),
          where('attemptId', '==', att.attemptId),
          limit(100)
        )
      );
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ViolationLog, 'id'>) }));
      list.sort((a, b) => (b.timestamp?.toMillis() ?? 0) - (a.timestamp?.toMillis() ?? 0));
      setInspectLogs(list);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'violationLogs');
    } finally {
      setLogsLoading(false);
    }
  };

  const handleForceDisqualify = async (reason?: string) => {
    if (!disqualifyTarget || !reason) return;
    setBusy(true);
    try {
      await updateDoc(doc(db, 'examAttempts', disqualifyTarget.attemptId), {
        status: 'disqualified',
        submittedAt: serverTimestamp(),
        lastHeartbeatAt: serverTimestamp(),
      });
      await recordAuditLog({
        action: 'FORCE_DISQUALIFY_ATTEMPT',
        targetType: 'examAttempt',
        targetId: disqualifyTarget.attemptId,
        reason,
        metadata: `applicantId=${disqualifyTarget.applicantId}`,
      });
      notify(`${disqualifyTarget.applicantName}-এর পরীক্ষা বাতিল (অযোগ্য) করা হয়েছে।`, 'warning');
      setDisqualifyTarget(null);
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `examAttempts/${disqualifyTarget.attemptId}`);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (reason?: string) => {
    if (!resetTarget || !reason) return;
    setBusy(true);
    const lockId = `${resetTarget.examId}_${resetTarget.normalizedMobile}`;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'examAttemptLocks', lockId));
      batch.delete(doc(db, 'examAttempts', resetTarget.attemptId));
      batch.delete(doc(db, 'results', resetTarget.attemptId));
      await batch.commit();
      await recordAuditLog({
        action: 'RESET_EXAM_ATTEMPT',
        targetType: 'examAttemptLock',
        targetId: lockId,
        reason,
        metadata: `applicantId=${resetTarget.applicantId};attemptId=${resetTarget.attemptId}`,
      });
      notify('পরীক্ষার প্রচেষ্টা রিসেট করা হয়েছে।', 'success');
      setResetTarget(null);
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `examAttemptLocks/${lockId}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F294A]">লাইভ পরীক্ষা পর্যবেক্ষণ (Real-Time)</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            সকল অনুমোদিত পরীক্ষার্থীর বর্তমান প্রশ্ন, অবশিষ্ট সময়, সংযোগ অবস্থা ও নিয়ম ভঙ্গের ঘটনা
            সরাসরি দেখুন।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedExamId}
            onChange={(e) => setSelectedExamId(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
          >
            <option value="all">সকল পরীক্ষা</option>
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
          >
            <option value="all">সকল অবস্থা</option>
            <option value="in_progress">চলমান</option>
            <option value="warning">সতর্কতা</option>
            <option value="submitted">সম্পন্ন</option>
            <option value="auto_submitted">স্বয়ংক্রিয় জমা</option>
            <option value="disqualified">অযোগ্য ঘোষিত</option>
            <option value="not_started">শুরু করেনি ({toBnDigits(counts.notStarted)})</option>
          </select>
        </div>
      </div>

      {/* Live Status Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <MonitorKpi label="শুরু করেনি" value={counts.notStarted} onClick={() => setStatusFilter('not_started')} />
        <MonitorKpi label="চলমান" value={counts.inProgress} tone="blue" onClick={() => setStatusFilter('in_progress')} />
        <MonitorKpi label="সতর্কতা" value={counts.warning} tone="amber" onClick={() => setStatusFilter('warning')} />
        <MonitorKpi label="সম্পন্ন" value={counts.submitted} tone="green" onClick={() => setStatusFilter('submitted')} />
        <MonitorKpi label="স্বয়ংক্রিয় জমা" value={counts.autoSub} onClick={() => setStatusFilter('auto_submitted')} />
        <MonitorKpi label="অযোগ্য ঘোষিত" value={counts.disq} tone="red" onClick={() => setStatusFilter('disqualified')} />
      </div>

      {statusFilter === 'not_started' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
            অনুমোদিত কিন্তু এখনো পরীক্ষা শুরু করেননি ({toBnDigits(notStartedApplicants.length)} জন)
          </div>
          {notStartedApplicants.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">
              সকল অনুমোদিত আবেদনকারী ইতিমধ্যেই পরীক্ষায় অংশগ্রহণ করেছেন।
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50/50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4 text-left">নাম</th>
                    <th className="py-2.5 px-4 text-left">আবেদন আইডি</th>
                    <th className="py-2.5 px-4 text-left">মোবাইল নম্বর</th>
                    <th className="py-2.5 px-4 text-left">শিক্ষাগত যোগ্যতা</th>
                    <th className="py-2.5 px-4 text-center">অবস্থা</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {notStartedApplicants.map((a) => (
                    <tr key={a.applicantId}>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{a.fullName}</td>
                      <td className="py-2.5 px-4 font-mono text-xs tabular-nums">{a.applicantId}</td>
                      <td className="py-2.5 px-4 font-mono text-xs tabular-nums">
                        {toBnDigits(a.normalizedMobile)}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">{a.latestEducation}</td>
                      <td className="py-2.5 px-4 text-center text-xs text-slate-500">শুরু করেনি</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {visibleAttempts.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              বর্তমানে প্রদর্শনের মতো কোনো লাইভ পরীক্ষার তথ্য নেই।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-3 px-3 text-left">পরীক্ষার্থী</th>
                    <th className="py-3 px-3 text-left">শুরুর সময়</th>
                    <th className="py-3 px-3 text-center">বর্তমান প্রশ্ন</th>
                    <th className="py-3 px-3 text-center">অবশিষ্ট সময়</th>
                    <th className="py-3 px-3 text-center">উত্তরিত / বাকি</th>
                    <th className="py-3 px-3 text-center">ট্যাব / ফুলস্ক্রিন</th>
                    <th className="py-3 px-3 text-center">সংযোগ</th>
                    <th className="py-3 px-3 text-center">অবস্থা</th>
                    <th className="py-3 px-3 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleAttempts.map((att) => {
                    const isActive = att.status === 'in_progress' || att.status === 'warning';
                    const activeQId = att.questionOrder?.[att.currentQuestionIndex];
                    const activeQ = activeQId ? qMap.get(activeQId) : undefined;
                    const qStartMs = att.currentQuestionStartedAt?.toMillis() ?? nowTick;
                    const remSec =
                      isActive && activeQ
                        ? Math.max(0, activeQ.timeLimitSec - Math.floor((nowTick - qStartMs) / 1000))
                        : 0;
                    const lastHb = att.lastHeartbeatAt?.toMillis() ?? 0;
                    const stale = isActive && nowTick - lastHb > 65_000;
                    const unanswered = Math.max(0, att.totalQuestions - att.answeredCount);

                    const statusCls =
                      att.status === 'in_progress'
                        ? 'text-[#0F294A]'
                        : att.status === 'warning'
                          ? 'text-[#B45309]'
                          : att.status === 'submitted'
                            ? 'text-[#15803D]'
                            : att.status === 'disqualified'
                              ? 'text-[#B91C1C]'
                              : 'text-slate-700';

                    return (
                      <tr key={att.attemptId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-slate-900">{att.applicantName}</p>
                          <p className="text-xs font-mono tabular-nums text-slate-500">
                            {att.applicantId} · {toBnDigits(att.normalizedMobile)}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap">
                          {formatTimestampBn(att.startedAt)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono text-xs tabular-nums">
                          {isActive
                            ? `${toBnDigits(att.currentQuestionIndex + 1)} / ${toBnDigits(att.totalQuestions)}`
                            : `${toBnDigits(att.totalQuestions)} / ${toBnDigits(att.totalQuestions)}`}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono text-xs font-semibold tabular-nums">
                          {isActive ? formatDurationSec(remSec) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono text-xs tabular-nums">
                          <span className="text-[#15803D] font-semibold">
                            {toBnDigits(att.answeredCount)}
                          </span>{' '}
                          / {toBnDigits(unanswered)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono text-xs tabular-nums">
                          <span
                            className={
                              att.totalViolations > 0 ? 'text-[#B91C1C] font-bold' : 'text-slate-600'
                            }
                          >
                            {toBnDigits(att.tabSwitchCount)} / {toBnDigits(att.fullscreenExitCount)}
                          </span>
                          {att.refreshCount > 0 && (
                            <span className="block text-[10px] text-amber-700">
                              রিফ্রেশ: {toBnDigits(att.refreshCount)}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center text-xs">
                          {isActive ? (
                            stale || att.connectionStatus === 'offline' ? (
                              <span className="inline-flex items-center gap-1 text-[#B91C1C]">
                                <WifiOff className="w-3.5 h-3.5" /> বিচ্ছিন্ন
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[#15803D]">
                                <Wifi className="w-3.5 h-3.5" /> অনলাইন
                              </span>
                            )
                          ) : (
                            <span className="text-slate-400">সমাপ্ত</span>
                          )}
                        </td>
                        <td className={`py-2.5 px-3 text-center text-xs font-semibold ${statusCls}`}>
                          {ATTEMPT_STATUS_LABELS[att.status]}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void openLogs(att)}
                              className="p-1.5 text-slate-500 hover:text-[#0F294A] rounded"
                              title="কার্যক্রম ও নিয়ম ভঙ্গের লগ দেখুন"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            {isActive && (
                              <button
                                type="button"
                                onClick={() => setDisqualifyTarget(att)}
                                className="p-1.5 text-[#B91C1C] hover:bg-red-50 rounded"
                                title="পরীক্ষা বাতিল (অযোগ্য) করুন"
                              >
                                <ShieldBan className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setResetTarget(att)}
                              className="p-1.5 text-amber-700 hover:bg-amber-50 rounded"
                              title="প্রচেষ্টা রিসেট করুন"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Activity & Violation Logs Modal */}
      {inspectAttempt && (
        <div
          className="fixed inset-0 z-[85] bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-[#0F294A] text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">
                  পরীক্ষা কার্যক্রম ও নিয়ম ভঙ্গের অডিট লগ — {inspectAttempt.applicantName}
                </h3>
                <p className="text-xs text-slate-200 font-mono tabular-nums">
                  {inspectAttempt.applicantId} · {toBnDigits(inspectAttempt.normalizedMobile)}
                </p>
              </div>
              <button type="button" onClick={() => setInspectAttempt(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 max-h-[65vh] overflow-y-auto">
              {logsLoading ? (
                <p className="text-sm text-slate-500 text-center py-6">লগ লোড হচ্ছে...</p>
              ) : inspectLogs.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">কোনো লগ পাওয়া যায়নি।</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {inspectLogs.map((log) => {
                    const isWarn = [
                      'tab_switch',
                      'fullscreen_exit',
                      'window_blur',
                      'copy_attempt',
                      'paste_attempt',
                      'disqualified',
                    ].includes(log.eventType);
                    return (
                      <div key={log.id} className="py-2.5 flex items-start justify-between gap-4">
                        <div className="flex items-start gap-2">
                          {isWarn && (
                            <AlertTriangle className="w-3.5 h-3.5 text-[#B91C1C] shrink-0 mt-0.5" />
                          )}
                          <div>
                            <p className={`font-semibold ${isWarn ? 'text-[#991B1B]' : 'text-slate-800'}`}>
                              {EVENT_LABELS[log.eventType] || log.eventType} (প্রশ্ন #
                              {toBnDigits(log.questionIndex + 1)})
                            </p>
                            <p className="text-slate-600">{log.details}</p>
                          </div>
                        </div>
                        <span className="text-slate-400 whitespace-nowrap shrink-0">
                          {formatTimestampBn(log.timestamp)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(disqualifyTarget)}
        title="পরীক্ষার্থীকে অযোগ্য ঘোষণা করুন"
        description={`${disqualifyTarget?.applicantName}-এর চলমান পরীক্ষা তাৎক্ষণিকভাবে বাতিল করতে চান?`}
        confirmLabel="অযোগ্য ঘোষণা করুন"
        variant="danger"
        requireReason
        busy={busy}
        onConfirm={handleForceDisqualify}
        onCancel={() => setDisqualifyTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(resetTarget)}
        title="পরীক্ষার প্রচেষ্টা রিসেট করুন"
        description={`${resetTarget?.applicantName}-এর মোবাইল লক (${toBnDigits(resetTarget?.normalizedMobile)}) ও প্রচেষ্টা মুছে পুনরায় পরীক্ষার অনুমতি দিতে চান?`}
        confirmLabel="রিসেট নিশ্চিত করুন"
        variant="danger"
        requireReason
        reasonLabel="রিসেটের কারণ (অডিট লগে সংরক্ষিত হবে)"
        busy={busy}
        onConfirm={handleReset}
        onCancel={() => setResetTarget(null)}
      />
    </div>
  );
}

function MonitorKpi({
  label,
  value,
  tone = 'neutral',
  onClick,
}: {
  label: string;
  value: number;
  tone?: 'neutral' | 'blue' | 'amber' | 'green' | 'red';
  onClick: () => void;
}) {
  const color =
    tone === 'blue'
      ? 'text-[#0F294A]'
      : tone === 'amber'
        ? 'text-[#B45309]'
        : tone === 'green'
          ? 'text-[#15803D]'
          : tone === 'red'
            ? 'text-[#B91C1C]'
            : 'text-slate-900';
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left bg-white border border-slate-200 hover:border-slate-400 rounded-xl p-3.5 transition-colors"
    >
      <span className="text-xs text-slate-500 block">{label}</span>
      <span className={`text-2xl font-bold font-mono tabular-nums mt-0.5 block ${color}`}>
        {toBnDigits(value)}
      </span>
    </button>
  );
}
