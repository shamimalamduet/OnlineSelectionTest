import React, { useMemo, useState } from 'react';
import {
  doc,
  getDoc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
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
import { toBnDigits } from '../../lib/utils';
import {
  APPLICANT_STATUS_LABELS,
  DEVICE_OPTIONS,
  EXPERIENCE_OPTIONS,
  QUALIFICATION_OPTIONS,
  type Applicant,
  type ApplicantStatus,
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
  const { user, settings, notify } = useApp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [eduFilter, setEduFilter] = useState<string>('all');
  const [deviceFilter, setDeviceFilter] = useState<string>('all');
  const [expFilter, setExpFilter] = useState<string>('all');
  const [typingFilter, setTypingFilter] = useState<string>('all');
  const [commitFilter, setCommitFilter] = useState<string>('all');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<{ applicant: Applicant; photo: string | null } | null>(
    null
  );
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applicants.filter((a) => {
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
      if (q) {
        const hay = `${a.fullName} ${a.normalizedMobile} ${a.mobile} ${a.applicantId} ${a.institutionName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    applicants,
    search,
    statusFilter,
    eduFilter,
    deviceFilter,
    expFilter,
    typingFilter,
    commitFilter,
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

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F294A]">আবেদনকারী ব্যবস্থাপনা</h1>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            মোট প্রদর্শিত: {toBnDigits(filtered.length)} / {toBnDigits(applicants.length)} জন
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
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => void exportApplicantsToExcel(filtered)}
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
                  <th className="py-3 px-3 text-center">অবস্থা</th>
                  <th className="py-3 px-3 text-right">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((a) => {
                  const att = liveAttemptByApplicant.get(a.applicantId);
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
                          {a.applicantId} · {a.upazila}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs tabular-nums text-slate-800 whitespace-nowrap">
                        {toBnDigits(a.normalizedMobile)}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-700">
                        <p className="font-medium">{a.latestEducation}</p>
                        <p className="text-slate-500 truncate max-w-[180px]">{a.institutionName}</p>
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-700">
                        <p>{a.deviceOwnership}</p>
                        <p className="text-slate-500">{a.computerExperience}</p>
                      </td>
                      <td className="py-2.5 px-3 text-center text-xs text-slate-700 whitespace-nowrap">
                        বাং: {a.banglaTyping} · ইং: {a.englishTyping}
                      </td>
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
          onClose={() => setViewing(null)}
        />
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
