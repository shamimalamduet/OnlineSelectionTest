import React, { useMemo, useState } from 'react';
import {
  doc,
  getDoc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Calculator,
  Check,
  Download,
  Eye,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { useApp } from '../../context/AppContext';
import { recordAuditLog } from '../../lib/audit';
import { exportApplicantsToExcel } from '../../lib/excel';
import { calculateApplicantScore, formatScoreBn } from '../../lib/formConfig';
import { toBnDigits } from '../../lib/utils';
import {
  APPLICANT_STATUS_LABELS,
  DEVICE_OPTIONS,
  EXPERIENCE_OPTIONS,
  QUALIFICATION_OPTIONS,
  type Applicant,
  type ApplicantStatus,
  type CalculatedApplicantScore,
  type ExamAttempt,
} from '../../types';
import { ConfirmDialog } from '../ConfirmDialog';
import { PrintableApplicationSummary } from '../PrintableApplicationSummary';

interface ApplicantManagementPanelProps {
  applicants: Applicant[];
  attempts: ExamAttempt[];
  onRefresh: () => Promise<void>;
}

export function ApplicantManagementPanel({
  applicants,
  attempts,
  onRefresh,
}: ApplicantManagementPanelProps) {
  const {
    user,
    settings,
    formConfig,
    scoringConfig,
    registrationForms,
    formScoringsById,
    notify,
  } = useApp();

  const [search, setSearch] = useState('');
  const [formFilter, setFormFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [eduFilter, setEduFilter] = useState<string>('all');
  const [deviceFilter, setDeviceFilter] = useState<string>('all');
  const [expFilter, setExpFilter] = useState<string>('all');
  const [typingFilter, setTypingFilter] = useState<string>('all');
  const [commitFilter, setCommitFilter] = useState<string>('all');
  const [minScore, setMinScore] = useState<string>('');
  const [sortBy, setSortBy] = useState<'latest' | 'score_desc' | 'score_asc' | 'name'>('latest');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<{ applicant: Applicant; photo: string | null } | null>(
    null
  );
  const [scoreModalTarget, setScoreModalTarget] = useState<{
    applicant: Applicant;
    score: CalculatedApplicantScore;
  } | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Applicant | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Applicant | null>(null);
  const [resetTarget, setResetTarget] = useState<{
    applicant: Applicant;
    attempt: ExamAttempt;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const liveAttemptByApplicant = useMemo(() => {
    const map = new Map<string, ExamAttempt>();
    attempts
      .filter((a) => !a.isTestMode)
      .forEach((a) => {
        map.set(a.applicantId, a);
      });
    return map;
  }, [attempts]);

  const formFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    registrationForms.forEach((f) => map.set(f.id, f.title));
    applicants.forEach((a) => {
      if (a.formId && !map.has(a.formId)) {
        map.set(a.formId, a.formTitle || a.formId);
      }
    });
    return Array.from(map.entries());
  }, [registrationForms, applicants]);

  const scoreByApplicant = useMemo(() => {
    const map = new Map<string, CalculatedApplicantScore>();
    const formsById = new Map(registrationForms.map((f) => [f.id, f.config]));
    applicants.forEach((a) => {
      const aFormCfg = (a.formId ? formsById.get(a.formId) : undefined) || formConfig;
      const aScoreCfg = (a.formId ? formScoringsById[a.formId] : undefined) || scoringConfig;
      map.set(a.applicantId, calculateApplicantScore(a, aScoreCfg, aFormCfg));
    });
    return map;
  }, [applicants, registrationForms, formScoringsById, scoringConfig, formConfig]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minScoreNum = minScore.trim() !== '' ? Number(minScore) : null;
    const defaultFormId =
      registrationForms.find((f) => f.isDefault)?.id || registrationForms[0]?.id || 'default';
    const list = applicants.filter((a) => {
      if (formFilter !== 'all') {
        const aFid = a.formId || defaultFormId;
        if (aFid !== formFilter) return false;
      }
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (
        eduFilter !== 'all' &&
        a.latestEducation !== eduFilter &&
        !(a.qualifications || []).includes(eduFilter)
      ) {
        return false;
      }
      if (deviceFilter !== 'all' && a.deviceOwnership !== deviceFilter) return false;
      if (expFilter !== 'all' && a.computerExperience !== expFilter) return false;
      if (typingFilter === 'bn' && a.banglaTyping !== 'হ্যাঁ') return false;
      if (typingFilter === 'en' && a.englishTyping !== 'হ্যাঁ') return false;
      if (typingFilter === 'both' && (a.banglaTyping !== 'হ্যাঁ' || a.englishTyping !== 'হ্যাঁ')) {
        return false;
      }
      if (commitFilter === 'full') {
        const allYes =
          a.allCommitmentsYes ??
          Object.values(a.commitment || {}).every((v) => v === 'হ্যাঁ');
        if (!allYes) return false;
      }
      if (commitFilter === '30days' && a.commitment?.full30Days !== 'হ্যাঁ') return false;
      if (minScoreNum !== null && Number.isFinite(minScoreNum) && scoringConfig.enabled) {
        const s = scoreByApplicant.get(a.applicantId)?.total ?? 0;
        if (s < minScoreNum) return false;
      }
      if (q) {
        const hay = `${a.fullName} ${a.normalizedMobile} ${a.mobile} ${a.applicantId} ${a.institutionName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'score_desc') {
      return [...list].sort(
        (a, b) =>
          (scoreByApplicant.get(b.applicantId)?.total ?? 0) -
          (scoreByApplicant.get(a.applicantId)?.total ?? 0)
      );
    }
    if (sortBy === 'score_asc') {
      return [...list].sort(
        (a, b) =>
          (scoreByApplicant.get(a.applicantId)?.total ?? 0) -
          (scoreByApplicant.get(b.applicantId)?.total ?? 0)
      );
    }
    if (sortBy === 'name') {
      return [...list].sort((a, b) => a.fullName.localeCompare(b.fullName, 'bn'));
    }
    return list;
  }, [
    applicants,
    search,
    formFilter,
    registrationForms,
    statusFilter,
    eduFilter,
    deviceFilter,
    expFilter,
    typingFilter,
    commitFilter,
    minScore,
    sortBy,
    scoringConfig.enabled,
    scoreByApplicant,
  ]);

  const openDetails = async (app: Applicant) => {
    let photo: string | null = null;
    if (app.hasPhoto) {
      try {
        const snap = await getDoc(doc(db, 'applicants', app.applicantId, 'private', 'photo'));
        if (snap.exists()) {
          photo = (snap.data() as { photoDataUrl?: string }).photoDataUrl || null;
        }
      } catch {
        photo = null;
      }
    }
    setViewing({ applicant: app, photo });
  };

  const updateStatus = async (app: Applicant, status: ApplicantStatus, note = '') => {
    if (!user) return;
    setBusy(true);
    try {
      await updateDoc(doc(db, 'applicants', app.applicantId), {
        status,
        adminNote: note.slice(0, 500),
        reviewedBy: (user.email || user.uid).slice(0, 160),
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        action: `APPLICANT_STATUS_${status.toUpperCase()}`,
        targetType: 'applicant',
        targetId: app.applicantId,
        reason: note || `অবস্থা পরিবর্তন: ${APPLICANT_STATUS_LABELS[status]}`,
        metadata: `mobile=${app.normalizedMobile}`,
      });
      notify(
        `${app.fullName}-এর আবেদন "${APPLICANT_STATUS_LABELS[status]}" করা হয়েছে।`,
        'success'
      );
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `applicants/${app.applicantId}`);
    } finally {
      setBusy(false);
      setRejectTarget(null);
    }
  };

  const handleBulkApprove = async () => {
    if (!user || selectedIds.size === 0) return;
    setBusy(true);
    try {
      const batch = writeBatch(db);
      const actor = (user.email || user.uid).slice(0, 160);
      selectedIds.forEach((id) => {
        batch.update(doc(db, 'applicants', id), {
          status: 'approved',
          reviewedBy: actor,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      await recordAuditLog({
        action: 'BULK_APPROVE_APPLICANTS',
        targetType: 'applicant',
        targetId: `${selectedIds.size}_records`,
        reason: `${selectedIds.size} জন আবেদনকারীকে একত্রে অনুমোদন দেওয়া হয়েছে`,
      });
      notify(`${toBnDigits(selectedIds.size)} জন আবেদনকারী অনুমোদিত হয়েছেন।`, 'success');
      setSelectedIds(new Set());
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'applicants');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteApplicant = async (reason?: string) => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'applicants', deleteTarget.applicantId));
      batch.delete(doc(db, 'mobileLocks', deleteTarget.normalizedMobile));
      if (deleteTarget.hasPhoto) {
        batch.delete(doc(db, 'applicants', deleteTarget.applicantId, 'private', 'photo'));
      }
      await batch.commit();
      await recordAuditLog({
        action: 'DELETE_APPLICANT',
        targetType: 'applicant',
        targetId: deleteTarget.applicantId,
        reason: reason || 'অ্যাডমিন কর্তৃক আবেদন মুছে ফেলা হয়েছে',
        metadata: `mobile=${deleteTarget.normalizedMobile}`,
      });
      notify('আবেদনকারী ও মোবাইল লক মুছে ফেলা হয়েছে।', 'info');
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `applicants/${deleteTarget.applicantId}`);
    } finally {
      setBusy(false);
    }
  };

  const handleResetExamAttempt = async (reason?: string) => {
    if (!resetTarget || !reason) return;
    setBusy(true);
    const { applicant, attempt } = resetTarget;
    const lockId = `${attempt.examId}_${applicant.normalizedMobile}`;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'examAttemptLocks', lockId));
      batch.delete(doc(db, 'examAttempts', attempt.attemptId));
      batch.delete(doc(db, 'results', attempt.attemptId));
      await batch.commit();

      await recordAuditLog({
        action: 'RESET_EXAM_ATTEMPT',
        targetType: 'examAttemptLock',
        targetId: lockId,
        reason,
        metadata: `applicantId=${applicant.applicantId};attemptId=${attempt.attemptId};mobile=${applicant.normalizedMobile}`,
      });

      notify(
        `${applicant.fullName}-এর পরীক্ষার প্রচেষ্টা রিসেট ও অডিট লগে সংরক্ষণ করা হয়েছে।`,
        'success'
      );
      setResetTarget(null);
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `examAttemptLocks/${lockId}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSyncScoresToDb = async () => {
    if (!user || applicants.length === 0 || !scoringConfig.enabled) return;
    setBusy(true);
    try {
      const chunkSize = 400;
      let updated = 0;
      for (let i = 0; i < applicants.length; i += chunkSize) {
        const slice = applicants.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        let ops = 0;
        slice.forEach((a) => {
          const calc = scoreByApplicant.get(a.applicantId)?.total ?? 0;
          if (a.screeningScore !== calc) {
            batch.update(doc(db, 'applicants', a.applicantId), {
              screeningScore: calc,
              updatedAt: serverTimestamp(),
            });
            ops += 1;
            updated += 1;
          }
        });
        if (ops > 0) await batch.commit();
      }
      if (updated > 0) {
        await recordAuditLog({
          action: 'SYNC_APPLICANT_SCORES',
          targetType: 'applicants',
          targetId: `${updated}_records`,
          reason: `${updated} জন আবেদনকারীর স্ক্রিনিং স্কোর ডেটাবেসে হালনাগাদ করা হয়েছে`,
        });
        notify(`${toBnDigits(updated)} জন আবেদনকারীর স্কোর ডেটাবেসে সংরক্ষিত হয়েছে।`, 'success');
        await onRefresh();
      } else {
        notify('সকল আবেদনকারীর স্কোর ইতিমধ্যেই হালনাগাদ রয়েছে।', 'info');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'applicants');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F294A]">আবেদনকারী ব্যবস্থাপনা</h1>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            মোট প্রদর্শিত: {toBnDigits(filtered.length)} / {toBnDigits(applicants.length)} জন
            {scoringConfig.enabled && (
              <>
                {' '}
                · বাছাই স্কোর সীমা: ≥ {formatScoreBn(scoringConfig.passThreshold)}
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.size > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleBulkApprove()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] rounded-lg hover:bg-[#166534] whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              নির্বাচিত ({toBnDigits(selectedIds.size)}) অনুমোদন করুন
            </button>
          )}
          {scoringConfig.enabled && applicants.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSyncScoresToDb()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              title="বর্তমান স্কোরিং নিয়ম অনুযায়ী সকল আবেদনকারীর স্কোর ডেটাবেসে সংরক্ষণ করুন"
            >
              <Calculator className="w-3.5 h-3.5 text-[#0F294A]" />
              স্কোর সংরক্ষণ
            </button>
          )}
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => void exportApplicantsToExcel(filtered, { formConfig, scoringConfig })}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0F294A] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            এক্সেল ডাউনলোড (.xlsx)
          </button>
        </div>
      </div>

      {/* Filters Grid */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative sm:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="নাম, মোবাইল নম্বর বা আবেদন আইডি দিয়ে খুঁজুন..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:border-[#0F294A] focus:outline-none"
          />
        </div>
        {formFilterOptions.length > 1 && (
          <select
            value={formFilter}
            onChange={(e) => setFormFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
          >
            <option value="all">সকল নিবন্ধন ফরম</option>
            {formFilterOptions.map(([fid, ftitle]) => (
              <option key={fid} value={fid}>
                {ftitle}
              </option>
            ))}
          </select>
        )}
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">সকল অবস্থা</option>
          {(Object.keys(APPLICANT_STATUS_LABELS) as ApplicantStatus[]).map((st) => (
            <option key={st} value={st}>
              {APPLICANT_STATUS_LABELS[st]}
            </option>
          ))}
        </select>
        <select
          value={eduFilter}
          onChange={(e) => setEduFilter(e.target.value)}
          className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">সকল শিক্ষাগত যোগ্যতা</option>
          {QUALIFICATION_OPTIONS.map((q) => (
            <option key={q} value={q}>
              {q}
            </option>
          ))}
        </select>
        <select
          value={deviceFilter}
          onChange={(e) => setDeviceFilter(e.target.value)}
          className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">ল্যাপটপ / ডেস্কটপ (সব)</option>
          {DEVICE_OPTIONS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select
          value={expFilter}
          onChange={(e) => setExpFilter(e.target.value)}
          className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">কম্পিউটার অভিজ্ঞতা (সব)</option>
          {EXPERIENCE_OPTIONS.map((ex) => (
            <option key={ex} value={ex}>
              {ex}
            </option>
          ))}
        </select>
        <select
          value={typingFilter}
          onChange={(e) => setTypingFilter(e.target.value)}
          className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">টাইপিং দক্ষতা (সব)</option>
          <option value="en">ইংরেজি টাইপিং জানে</option>
          <option value="bn">বাংলা টাইপিং জানে</option>
          <option value="both">বাংলা ও ইংরেজি উভয়ই</option>
        </select>
        <select
          value={commitFilter}
          onChange={(e) => setCommitFilter(e.target.value)}
          className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">প্রশিক্ষণ প্রাপ্যতা (সব)</option>
          <option value="30days">টানা ৩০ দিন উপস্থিত থাকতে পারবে</option>
          <option value="full">সকল অঙ্গীকারে সম্মত (৭/৭)</option>
        </select>
        {scoringConfig.enabled && (
          <input
            type="number"
            step="0.5"
            min={0}
            value={minScore}
            onChange={(e) => setMinScore(e.target.value)}
            placeholder="ন্যূনতম স্কোর (যেমন: 5)"
            className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white tabular-nums focus:border-[#0F294A] focus:outline-none"
          />
        )}
        <select
          value={sortBy}
          onChange={(e) =>
            setSortBy(e.target.value as 'latest' | 'score_desc' | 'score_asc' | 'name')
          }
          className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="latest">ক্রম: সর্বশেষ আবেদন</option>
          {scoringConfig.enabled && (
            <>
              <option value="score_desc">ক্রম: সর্বোচ্চ স্কোর আগে</option>
              <option value="score_asc">ক্রম: সর্বনিম্ন স্কোর আগে</option>
            </>
          )}
          <option value="name">ক্রম: নাম অনুযায়ী (ক-হ)</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            {applicants.length === 0
              ? 'এখনো কোনো আবেদনকারী নিবন্ধন করেননি।'
              : 'নির্বাচিত ফিল্টারে কোনো আবেদনকারী পাওয়া যায়নি।'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-3 text-center w-10">
                    <input
                      type="checkbox"
                      checked={selectedIds.size > 0 && selectedIds.size === filtered.length}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds(new Set(filtered.map((a) => a.applicantId)));
                        } else {
                          setSelectedIds(new Set());
                        }
                      }}
                    />
                  </th>
                  <th className="py-3 px-3 text-left">আবেদনকারী ও আইডি</th>
                  <th className="py-3 px-3 text-left">মোবাইল</th>
                  <th className="py-3 px-3 text-left">শিক্ষাগত যোগ্যতা</th>
                  <th className="py-3 px-3 text-left">ডিভাইস ও অভিজ্ঞতা</th>
                  <th className="py-3 px-3 text-center">টাইপিং</th>
                  {scoringConfig.enabled && (
                    <th className="py-3 px-3 text-center whitespace-nowrap">স্কোর</th>
                  )}
                  <th className="py-3 px-3 text-center">অবস্থা</th>
                  <th className="py-3 px-3 text-right">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((a) => {
                  const att = liveAttemptByApplicant.get(a.applicantId);
                  const score = scoreByApplicant.get(a.applicantId);
                  const statusColor =
                    a.status === 'approved' || a.status === 'selected'
                      ? 'text-[#15803D]'
                      : a.status === 'shortlisted'
                        ? 'text-[#0F294A]'
                        : a.status === 'rejected'
                          ? 'text-[#B91C1C]'
                          : 'text-[#B45309]';
                  return (
                    <tr key={a.applicantId} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(a.applicantId)}
                          onChange={() =>
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(a.applicantId)) next.delete(a.applicantId);
                              else next.add(a.applicantId);
                              return next;
                            })
                          }
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-slate-900">{a.fullName}</p>
                        <p className="text-xs font-mono tabular-nums text-slate-500">
                          {a.applicantId}
                          {a.upazila ? ` · ${a.upazila}` : ''}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs tabular-nums text-slate-800 whitespace-nowrap">
                        {toBnDigits(a.normalizedMobile)}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-700">
                        <p className="font-medium">{a.latestEducation || (a.qualifications || []).join(', ') || '—'}</p>
                        <p className="text-slate-500 truncate max-w-[180px]">{a.institutionName || '—'}</p>
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-700">
                        <p>{a.deviceOwnership || '—'}</p>
                        <p className="text-slate-500">{a.computerExperience || '—'}</p>
                      </td>
                      <td className="py-2.5 px-3 text-center text-xs text-slate-700 whitespace-nowrap">
                        বাং: {a.banglaTyping || '—'} · ইং: {a.englishTyping || '—'}
                      </td>
                      {scoringConfig.enabled && score && (
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setScoreModalTarget({ applicant: a, score })}
                            className={`text-xs font-bold tabular-nums underline-offset-2 hover:underline ${
                              score.meetsThreshold ? 'text-[#15803D]' : 'text-slate-700'
                            }`}
                            title="বিস্তারিত স্কোর বিভাজন দেখুন"
                          >
                            {formatScoreBn(score.total)} / {formatScoreBn(score.maxPossible)}
                          </button>
                        </td>
                      )}
                      <td className={`py-2.5 px-3 text-center text-xs font-semibold ${statusColor}`}>
                        {APPLICANT_STATUS_LABELS[a.status]}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void openDetails(a)}
                            className="p-1.5 text-slate-500 hover:text-[#0F294A] rounded"
                            title="বিস্তারিত ও প্রিন্ট"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {a.status !== 'approved' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void updateStatus(a, 'approved')}
                              className="p-1.5 text-[#15803D] hover:bg-green-50 rounded"
                              title="অনুমোদন করুন"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          )}
                          {a.status !== 'shortlisted' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void updateStatus(a, 'shortlisted')}
                              className="p-1.5 text-[#0F294A] hover:bg-slate-100 rounded"
                              title="সংক্ষিপ্ত তালিকাভুক্ত (Shortlist)"
                            >
                              <Star className="w-4 h-4" />
                            </button>
                          )}
                          {a.status !== 'rejected' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setRejectTarget(a)}
                              className="p-1.5 text-[#B91C1C] hover:bg-red-50 rounded"
                              title="বাতিল করুন"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                          {att && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setResetTarget({ applicant: a, attempt: att })}
                              className="p-1.5 text-amber-700 hover:bg-amber-50 rounded"
                              title="পরীক্ষার প্রচেষ্টা রিসেট করুন (অডিট লগসহ)"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setDeleteTarget(a)}
                            className="p-1.5 text-slate-400 hover:text-[#B91C1C] rounded"
                            title="মুছে ফেলুন"
                          >
                            <Trash2 className="w-4 h-4" />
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

      {viewing && (
        <PrintableApplicationSummary
          applicant={viewing.applicant}
          photoDataUrl={viewing.photo}
          settings={settings}
          formConfig={formConfig}
          scoreInfo={
            scoringConfig.enabled
              ? scoreByApplicant.get(viewing.applicant.applicantId) || null
              : null
          }
          onClose={() => setViewing(null)}
        />
      )}

      {scoreModalTarget && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 mb-3">
              <div>
                <h3 className="text-base font-bold text-[#0F294A]">স্ক্রিনিং স্কোর বিভাজন</h3>
                <p className="text-xs text-slate-500">
                  {scoreModalTarget.applicant.fullName} · {scoreModalTarget.applicant.applicantId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScoreModalTarget(null)}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {scoreModalTarget.score.breakdown.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                বর্তমান নিয়ম অনুযায়ী কোনো নম্বর যুক্ত হয়নি।
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
                {scoreModalTarget.score.breakdown.map((b, i) => (
                  <div key={`${b.label}-${i}`} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 truncate">{b.label}</p>
                      <p className="text-[11px] text-slate-500">
                        {b.category} · {b.value}
                      </p>
                    </div>
                    <span className="font-bold text-[#0F294A] tabular-nums shrink-0">
                      {b.points > 0 ? `+${formatScoreBn(b.points)}` : formatScoreBn(b.points)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3 text-sm">
              <span className="font-semibold text-slate-700">মোট স্ক্রিনিং স্কোর</span>
              <span
                className={`font-bold tabular-nums ${
                  scoreModalTarget.score.meetsThreshold ? 'text-[#15803D]' : 'text-[#0F294A]'
                }`}
              >
                {formatScoreBn(scoreModalTarget.score.total)} /{' '}
                {formatScoreBn(scoreModalTarget.score.maxPossible)}
              </span>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(rejectTarget)}
        title="আবেদন বাতিল করুন"
        description={`${rejectTarget?.fullName} (${rejectTarget?.applicantId})-এর আবেদনটি বাতিল করতে চান?`}
        confirmLabel="বাতিল নিশ্চিত করুন"
        variant="danger"
        requireReason
        reasonLabel="বাতিলের কারণ (আবেদনকারী দেখতে পাবেন)"
        busy={busy}
        onConfirm={(reason) => {
          if (rejectTarget) return updateStatus(rejectTarget, 'rejected', reason || '');
        }}
        onCancel={() => setRejectTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(resetTarget)}
        title="পরীক্ষার প্রচেষ্টা রিসেট করুন"
        description={`${resetTarget?.applicant.fullName} (${toBnDigits(resetTarget?.applicant.normalizedMobile)})-এর "${resetTarget?.attempt.examTitle}" পরীক্ষার লক ও পূর্বের প্রচেষ্টা মুছে পুনরায় পরীক্ষা দেওয়ার সুযোগ দিতে চান? এই কার্যক্রম অ্যাডমিন আইডি ও কারণসহ অডিট লগে স্থায়ীভাবে সংরক্ষিত হবে।`}
        confirmLabel="রিসেট করুন"
        variant="danger"
        requireReason
        reasonLabel="রিসেটের সুস্পষ্ট কারণ (বাধ্যতামূলক অডিট লগ)"
        reasonPlaceholder="যেমন: বিদ্যুৎ বিচ্ছিন্ন হওয়ায় বা প্রযুক্তিগত ত্রুটির কারণে পুনঃপরীক্ষার অনুমতি"
        busy={busy}
        onConfirm={handleResetExamAttempt}
        onCancel={() => setResetTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="আবেদনকারী মুছে ফেলুন"
        description={`${deleteTarget?.fullName}-এর নিবন্ধন ও মোবাইল নম্বর লক সম্পূর্ণভাবে মুছে ফেলতে চান?`}
        confirmLabel="মুছে ফেলুন"
        variant="danger"
        requireReason
        reasonLabel="মুছে ফেলার কারণ"
        busy={busy}
        onConfirm={handleDeleteApplicant}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
