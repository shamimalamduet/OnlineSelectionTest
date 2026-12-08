import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  Building2,
  RotateCcw,
  Save,
  Shield,
  Sliders,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { recordAuditLog } from '../../lib/audit';
import {
  db,
  handleFirestoreError,
  isQuotaExceededError,
  OperationType,
} from '../../lib/firebase';
import {
  compressPassportPhoto,
  formatTimestampBn,
  isSafeImageSrc,
  toBnDigits,
} from '../../lib/utils';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  DEFAULT_SYSTEM_SETTINGS,
  EMBLEM_IMAGE_PATH,
  type AdminUser,
  type SystemSettings,
} from '../../types';
import { ConfirmDialog } from '../ConfirmDialog';

const ADMIN_ROLE_LABELS: Record<AdminUser['role'], string> = {
  super_admin: 'সুপার অ্যাডমিন',
  admin: 'অ্যাডমিন',
  evaluator: 'মূল্যায়নকারী',
};

const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function SystemSettingsPanel() {
  const { user, firebaseAdminReady, settings, refreshSettings, notify, setQuotaExceeded } = useApp();

  const [form, setForm] = useState<SystemSettings>({
    ...DEFAULT_SYSTEM_SETTINGS,
    ...settings,
  });
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [newAdmin, setNewAdmin] = useState<{
    uid: string;
    email: string;
    displayName: string;
    role: AdminUser['role'];
  }>({
    uid: '',
    email: '',
    displayName: '',
    role: 'admin',
  });
  const [addingAdmin, setAddingAdmin] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null);
  const [deletingAdmin, setDeletingAdmin] = useState(false);

  useEffect(() => {
    setForm({
      ...DEFAULT_SYSTEM_SETTINGS,
      ...settings,
    });
  }, [settings]);

  const loadAdmins = useCallback(async () => {
    if (!firebaseAdminReady) {
      setAdmins([]);
      setLoadingAdmins(false);
      return;
    }
    setLoadingAdmins(true);
    try {
      const snap = await getDocs(query(collection(db, 'adminUsers'), limit(50)));
      const rows: AdminUser[] = snap.docs.map((d) => ({
        ...(d.data() as AdminUser),
        uid: d.id,
      }));
      rows.sort((a, b) => a.email.localeCompare(b.email));
      setAdmins(rows);
    } catch (err) {
      if (isQuotaExceededError(err)) setQuotaExceeded(true);
      try {
        handleFirestoreError(err, OperationType.LIST, 'adminUsers');
      } catch {
        notify('অ্যাডমিন তালিকা লোড করা যায়নি।', 'error');
      }
    } finally {
      setLoadingAdmins(false);
    }
  }, [firebaseAdminReady, notify, setQuotaExceeded]);

  useEffect(() => {
    void loadAdmins();
  }, [loadAdmins]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingLogo(true);
    try {
      const dataUrl = await compressPassportPhoto(file, 200, 200);
      if (dataUrl.length > 47500) {
        notify('লোগো ফাইলের আকার অনেক বড়। অপেক্ষাকৃত ছোট ছবি আপলোড করুন।', 'warning');
        return;
      }
      setForm((prev) => ({ ...prev, logoUrl: dataUrl }));
      notify('লোগো প্রস্তুত করা হয়েছে। স্থায়ী করতে সেটিংস সংরক্ষণ করুন।', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'লোগো আপলোড ব্যর্থ হয়েছে।', 'error');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const org = form.organizationName.trim();
    const office = form.officeName.trim();
    const loc = form.location.trim();
    const program = form.programName.trim();
    const title = form.examTitle.trim();
    const warn1 = form.warningMessage1.trim();
    const warn2 = form.warningMessage2.trim();

    if (!org || !office || !loc || !program || !title) {
      notify('প্রাতিষ্ঠানিক নাম, কার্যালয়, ঠিকানা, প্রোগ্রাম ও পরীক্ষার শিরোনাম আবশ্যক।', 'warning');
      return;
    }
    if (!warn1 || !warn2) {
      notify('সতর্কবার্তা ১ ও ২ পূরণ করা আবশ্যক।', 'warning');
      return;
    }

    const duration = Math.min(600, Math.max(1, Math.round(Number(form.defaultDurationMin) || 30)));
    const passMarks = Math.min(1000, Math.max(0, Number(form.defaultPassMarks) || 0));
    const maxAttempts = Math.min(5, Math.max(1, Math.round(Number(form.maxAttempts) || 1)));
    const maxViolations = Math.min(20, Math.max(1, Math.round(Number(form.maxViolations) || 3)));

    const logoVal = isSafeImageSrc(form.logoUrl) ? form.logoUrl.slice(0, 48000) : EMBLEM_IMAGE_PATH;

    // Exact keys permitted by isValidSystemSettings in firestore.rules
    const payload = {
      organizationName: org.slice(0, 200),
      officeName: office.slice(0, 200),
      location: loc.slice(0, 200),
      programName: program.slice(0, 250),
      examTitle: title.slice(0, 250),
      examDate: (form.examDate || '').trim().slice(0, 40),
      defaultDurationMin: duration,
      defaultPassMarks: passMarks,
      maxAttempts,
      maxViolations,
      warningMessage1: warn1.slice(0, 500),
      warningMessage2: warn2.slice(0, 500),
      autoSubmitPolicy: form.autoSubmitPolicy === 'disqualify' ? 'disqualify' : 'auto_submit',
      registrationOpen: Boolean(form.registrationOpen),
      examOpen: Boolean(form.examOpen),
      resultsPublished: Boolean(form.resultsPublished),
      otpRequired: Boolean(form.otpRequired),
      logoUrl: logoVal,
      contactPhone: (form.contactPhone || '').trim().slice(0, 40),
      contactEmail: (form.contactEmail || '').trim().slice(0, 120),
      noticeText: (form.noticeText || '').trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
      updatedBy: (user.email || user.uid).slice(0, 160),
    };

    setSaving(true);
    try {
      await setDoc(doc(db, 'systemSettings', 'main'), payload);
      await recordAuditLog({
        action: 'UPDATE_SYSTEM_SETTINGS',
        targetType: 'systemSettings',
        targetId: 'main',
        reason: 'সিস্টেম সেটিংস হালনাগাদ করা হয়েছে',
        metadata: JSON.stringify({
          registrationOpen: payload.registrationOpen,
          examOpen: payload.examOpen,
          resultsPublished: payload.resultsPublished,
          otpRequired: payload.otpRequired,
          maxViolations: payload.maxViolations,
          autoSubmitPolicy: payload.autoSubmitPolicy,
        }),
      });
      await refreshSettings();
      notify('সিস্টেম সেটিংস সফলভাবে সংরক্ষণ করা হয়েছে।', 'success');
    } catch (err) {
      if (isQuotaExceededError(err)) setQuotaExceeded(true);
      try {
        handleFirestoreError(err, OperationType.WRITE, 'systemSettings/main');
      } catch {
        notify('সেটিংস সংরক্ষণ করা যায়নি। আপনার অনুমতি যাচাই করুন।', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const uid = newAdmin.uid.trim();
    const email = newAdmin.email.trim().toLowerCase();
    const displayName = newAdmin.displayName.trim();

    if (!VALID_UID_REGEX.test(uid)) {
      notify('সঠিক Firebase UID দিন (শুধুমাত্র ইংরেজি অক্ষর, সংখ্যা, _ বা -)।', 'warning');
      return;
    }
    if (!email || !email.includes('@') || email.length < 5) {
      notify('সঠিক ই-মেইল ঠিকানা দিন।', 'warning');
      return;
    }
    if (!displayName) {
      notify('কর্মকর্তার নাম লিখুন।', 'warning');
      return;
    }

    setAddingAdmin(true);
    try {
      await setDoc(doc(db, 'adminUsers', uid), {
        uid,
        email: email.slice(0, 160),
        displayName: displayName.slice(0, 160),
        role: newAdmin.role,
        createdAt: serverTimestamp(),
        addedBy: (user.email || user.uid).slice(0, 160),
      });
      await recordAuditLog({
        action: 'ADD_ADMIN_USER',
        targetType: 'adminUsers',
        targetId: uid,
        reason: `${displayName} (${email}) কে ${ADMIN_ROLE_LABELS[newAdmin.role]} হিসেবে যুক্ত করা হয়েছে`,
      });
      setNewAdmin({ uid: '', email: '', displayName: '', role: 'admin' });
      await loadAdmins();
      notify('নতুন অনুমোদিত অ্যাডমিন যুক্ত করা হয়েছে।', 'success');
    } catch (err) {
      if (isQuotaExceededError(err)) setQuotaExceeded(true);
      try {
        handleFirestoreError(err, OperationType.CREATE, `adminUsers/${uid}`);
      } catch {
        notify('অ্যাডমিন যুক্ত করা যায়নি। আগে থেকে একই UID থাকলে তা মুছে পুনরায় চেষ্টা করুন।', 'error');
      }
    } finally {
      setAddingAdmin(false);
    }
  };

  const handleConfirmDeleteAdmin = async (reason?: string) => {
    if (!deleteTarget) return;
    setDeletingAdmin(true);
    try {
      await deleteDoc(doc(db, 'adminUsers', deleteTarget.uid));
      await recordAuditLog({
        action: 'REMOVE_ADMIN_USER',
        targetType: 'adminUsers',
        targetId: deleteTarget.uid,
        reason: reason || 'অ্যাডমিন অনুমোদন বাতিল করা হয়েছে',
        metadata: JSON.stringify({ email: deleteTarget.email, role: deleteTarget.role }),
      });
      setDeleteTarget(null);
      await loadAdmins();
      notify('অ্যাডমিন অনুমোদন বাতিল করা হয়েছে।', 'info');
    } catch (err) {
      if (isQuotaExceededError(err)) setQuotaExceeded(true);
      try {
        handleFirestoreError(err, OperationType.DELETE, `adminUsers/${deleteTarget.uid}`);
      } catch {
        notify('অ্যাডমিন মুছে ফেলা যায়নি। নিজস্ব অ্যাকাউন্ট মুছে ফেলা অনুমোদিত নয়।', 'error');
      }
    } finally {
      setDeletingAdmin(false);
    }
  };

  const activeLogo = isSafeImageSrc(form.logoUrl) ? form.logoUrl : EMBLEM_IMAGE_PATH;

  return (
    <div className="space-y-6">
      <form onSubmit={handleSaveSettings} className="space-y-6">
        {/* Institutional Identity */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <Building2 className="h-5 w-5 text-[#0F294A]" />
              <div>
                <h2 className="text-base font-bold text-slate-900">প্রাতিষ্ঠানিক তথ্য ও পরিচিতি</h2>
                <p className="text-xs text-slate-500">
                  পোর্টাল হেডার, আবেদনপত্র, প্রবেশপত্র এবং মেধা তালিকায় প্রদর্শিত তথ্য
                </p>
              </div>
            </div>
            {settings.updatedAt && (
              <span className="text-xs text-slate-500 tabular-nums">
                সর্বশেষ হালনাগাদ: {formatTimestampBn(settings.updatedAt)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                অধিদপ্তর / সংস্থার নাম *
              </label>
              <input
                type="text"
                required
                maxLength={200}
                value={form.organizationName}
                onChange={(e) => setForm((p) => ({ ...p, organizationName: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                কার্যালয়ের নাম (সাবটাইটেল) *
              </label>
              <input
                type="text"
                required
                maxLength={200}
                value={form.officeName}
                onChange={(e) => setForm((p) => ({ ...p, officeName: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                অবস্থান / ঠিকানা *
              </label>
              <input
                type="text"
                required
                maxLength={200}
                value={form.location}
                onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                প্রোগ্রাম / পোর্টালের শিরোনাম *
              </label>
              <input
                type="text"
                required
                maxLength={250}
                value={form.programName}
                onChange={(e) => setForm((p) => ({ ...p, programName: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                মূল পরীক্ষার শিরোনাম *
              </label>
              <input
                type="text"
                required
                maxLength={250}
                value={form.examTitle}
                onChange={(e) => setForm((p) => ({ ...p, examTitle: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                নির্ধারিত পরীক্ষার তারিখ
              </label>
              <input
                type="date"
                value={form.examDate}
                onChange={(e) => setForm((p) => ({ ...p, examDate: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                যোগাযোগের ফোন নম্বর
              </label>
              <input
                type="text"
                maxLength={40}
                value={form.contactPhone}
                onChange={(e) => setForm((p) => ({ ...p, contactPhone: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                দাপ্তরিক ই-মেইল
              </label>
              <input
                type="email"
                maxLength={120}
                value={form.contactEmail}
                onChange={(e) => setForm((p) => ({ ...p, contactEmail: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                হোমপেজ বিজ্ঞপ্তি / নোটিশ বার্তা
              </label>
              <textarea
                rows={3}
                maxLength={1000}
                value={form.noticeText}
                onChange={(e) => setForm((p) => ({ ...p, noticeText: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div className="md:col-span-2 flex flex-wrap items-center gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
              <img
                src={activeLogo}
                alt="কার্যালয়ের লোগো"
                className="h-16 w-16 rounded-lg border border-slate-200 bg-white object-cover"
              />
              <div className="flex-1 min-w-[200px]">
                <p className="text-sm font-semibold text-slate-800">দাপ্তরিক লোগো / প্রতীক</p>
                <p className="text-xs text-slate-500">
                  JPG, PNG বা WebP (স্বয়ংক্রিয়ভাবে ২০০×২০০ পিক্সেলে সংকুচিত হবে)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingLogo ? 'প্রক্রিয়াকরণ...' : 'লোগো পরিবর্তন'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={uploadingLogo}
                    onChange={handleLogoUpload}
                  />
                </label>
                {form.logoUrl !== EMBLEM_IMAGE_PATH && (
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, logoUrl: EMBLEM_IMAGE_PATH }))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    ডিফল্ট লোগো
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Exam & Anti-Cheating Policies */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-2.5 border-b border-slate-100 pb-4">
            <Sliders className="h-5 w-5 text-[#0F294A]" />
            <div>
              <h2 className="text-base font-bold text-slate-900">পরীক্ষা ও নিরাপত্তা নীতিমালা</h2>
              <p className="text-xs text-slate-500">
                ডিফল্ট সময়সীমা, পাস নম্বর, অসদুপায় সতর্কতা এবং স্বয়ংক্রিয় জমা দেওয়ার নিয়ম
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                ডিফল্ট সময় (মিনিট)
              </label>
              <input
                type="number"
                min={1}
                max={600}
                value={form.defaultDurationMin}
                onChange={(e) =>
                  setForm((p) => ({ ...p, defaultDurationMin: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                ডিফল্ট পাস নম্বর
              </label>
              <input
                type="number"
                min={0}
                max={1000}
                step="0.5"
                value={form.defaultPassMarks}
                onChange={(e) =>
                  setForm((p) => ({ ...p, defaultPassMarks: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                সর্বোচ্চ পরীক্ষার সুযোগ (১–৫)
              </label>
              <input
                type="number"
                min={1}
                max={5}
                value={form.maxAttempts}
                onChange={(e) => setForm((p) => ({ ...p, maxAttempts: Number(e.target.value) }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                সর্বোচ্চ নিয়ম ভঙ্গ সীমা (১–২০)
              </label>
              <input
                type="number"
                min={1}
                max={20}
                value={form.maxViolations}
                onChange={(e) => setForm((p) => ({ ...p, maxViolations: Number(e.target.value) }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                সীমা অতিক্রম করলে করণীয় (Auto-Submit Policy)
              </label>
              <select
                value={form.autoSubmitPolicy}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    autoSubmitPolicy:
                      e.target.value === 'disqualify' ? 'disqualify' : 'auto_submit',
                  }))
                }
                className="w-full max-w-md rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0F294A] focus:outline-none"
              >
                <option value="auto_submit">
                  স্বয়ংক্রিয়ভাবে পরীক্ষা জমা দিন (Auto Submit)
                </option>
                <option value="disqualify">
                  পরীক্ষা বাতিল / অযোগ্য ঘোষণা করুন (Disqualify)
                </option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                প্রাথমিক সতর্কবার্তা (১ম বার নিয়ম ভঙ্গ) *
              </label>
              <textarea
                rows={2}
                required
                maxLength={500}
                value={form.warningMessage1}
                onChange={(e) => setForm((p) => ({ ...p, warningMessage1: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                চূড়ান্ত সতর্কবার্তা (সীমার পূর্ববর্তী ভঙ্গ) *
              </label>
              <textarea
                rows={2}
                required
                maxLength={500}
                value={form.warningMessage2}
                onChange={(e) => setForm((p) => ({ ...p, warningMessage2: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F294A] focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-3 border-t border-slate-100 pt-5 sm:grid-cols-2">
            {[
              {
                key: 'registrationOpen' as const,
                title: 'অনলাইন নিবন্ধন চালু',
                desc: 'বন্ধ থাকলে নতুন আবেদনকারীরা ফর্ম জমা দিতে পারবেন না।',
              },
              {
                key: 'examOpen' as const,
                title: 'অনলাইন পরীক্ষা চালু',
                desc: 'চালু থাকলে অনুমোদিত আবেদনকারীরা সক্রিয় পরীক্ষায় অংশ নিতে পারবেন।',
              },
              {
                key: 'resultsPublished' as const,
                title: 'পোর্টালে ফলাফল প্রদর্শন',
                desc: 'প্রকাশিত ফলাফল পরীক্ষার্থীদের নিজস্ব ড্যাশবোর্ডে দেখাবে।',
              },
              {
                key: 'otpRequired' as const,
                title: 'পরীক্ষার পূর্বে মোবাইল OTP যাচাই',
                desc: 'চালু থাকলে পরীক্ষা শুরুর আগে ৬-অঙ্কের OTP যাচাই করতে হবে।',
              },
            ].map((item) => (
              <label
                key={item.key}
                className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3.5 hover:bg-slate-50"
              >
                <input
                  type="checkbox"
                  checked={Boolean(form[item.key])}
                  onChange={(e) => setForm((p) => ({ ...p, [item.key]: e.target.checked }))}
                  className="mt-0.5 h-4 w-4 accent-[#0F294A]"
                />
                <div>
                  <span className="block text-sm font-semibold text-slate-800">{item.title}</span>
                  <span className="block text-xs text-slate-500">{item.desc}</span>
                </div>
              </label>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <p className="text-xs text-slate-500">
              নোট: ওয়েব ব্রাউজারে ট্যাব পরিবর্তন, ফুলস্ক্রিন ত্যাগ, কপি-পেস্ট ও রাইট-ক্লিক পর্যবেক্ষণ করা যায়; তবে কোনো ব্রাউজার অপারেটিং সিস্টেমকে সম্পূর্ণ লক করতে পারে না।
            </p>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F294A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#163963] disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'সংরক্ষণ হচ্ছে...' : 'সেটিংস সংরক্ষণ করুন'}
            </button>
          </div>
        </section>
      </form>

      {/* Authorized Admin Users */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="mb-5 flex items-center gap-2.5 border-b border-slate-100 pb-4">
          <Shield className="h-5 w-5 text-[#0F294A]" />
          <div>
            <h2 className="text-base font-bold text-slate-900">অনুমোদিত অ্যাডমিন ব্যবস্থাপনা</h2>
            <p className="text-xs text-slate-500">
              শুধুমাত্র যাচাইকৃত Google অ্যাকাউন্টধারী অনুমোদিত কর্মকর্তারা ড্যাশবোর্ডে প্রবেশ করতে পারবেন
            </p>
          </div>
        </div>

        <div className="mb-5 overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-2.5">কর্মকর্তার নাম</th>
                <th className="px-4 py-2.5">ই-মেইল</th>
                <th className="px-4 py-2.5">Firebase UID</th>
                <th className="px-4 py-2.5">ভূমিকা</th>
                <th className="px-4 py-2.5 text-right">পদক্ষেপ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {/* Protected Bootstrapped Super Admin */}
              <tr className="bg-slate-50/40">
                <td className="px-4 py-3 font-semibold text-slate-900">প্রধান অ্যাডমিন (সিস্টেম)</td>
                <td className="px-4 py-3 font-mono text-xs text-slate-700">
                  {BOOTSTRAPPED_ADMIN_EMAIL}
                </td>
                <td className="px-4 py-3 text-xs text-slate-500">বুটস্ট্র্যাপড</td>
                <td className="px-4 py-3 text-xs font-semibold text-[#0F294A]">সুপার অ্যাডমিন</td>
                <td className="px-4 py-3 text-right text-xs text-slate-400">সুরক্ষিত</td>
              </tr>

              {loadingAdmins ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                    তালিকা লোড হচ্ছে...
                  </td>
                </tr>
              ) : admins.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-5 text-center text-xs text-slate-500">
                    অতিরিক্ত কোনো অ্যাডমিন এখনো যুক্ত করা হয়নি।
                  </td>
                </tr>
              ) : (
                admins.map((adm) => {
                  const isSelf = user?.uid === adm.uid;
                  return (
                    <tr key={adm.uid} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {adm.displayName}
                        {isSelf && (
                          <span className="ml-1.5 text-xs text-slate-500">· আপনি</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{adm.email}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{adm.uid}</td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-700">
                        {ADMIN_ROLE_LABELS[adm.role] || adm.role}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isSelf ? (
                          <span className="text-xs text-slate-400">নিজস্ব অ্যাকাউন্ট</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(adm)}
                            className="inline-flex items-center gap-1 rounded border border-red-200 px-2.5 py-1 text-xs font-medium text-[#B91C1C] hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            অপসারণ
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <form
          onSubmit={handleAddAdmin}
          className="rounded-lg border border-slate-200 bg-slate-50/60 p-4"
        >
          <p className="mb-3 flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <UserPlus className="h-4 w-4 text-[#0F294A]" />
            নতুন অ্যাডমিন / মূল্যায়নকারী যুক্ত করুন ({toBnDigits(admins.length + 1)} জন সক্রিয়)
          </p>
          <p className="mb-3 text-xs text-slate-500">
            সংশ্লিষ্ট কর্মকর্তা প্রথমে অ্যাডমিন লগইন পাতায় Google দিয়ে সাইন-ইন করলে তাঁর Firebase UID প্রদর্শিত হবে; সেই UID এখানে দিন।
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="text"
              required
              placeholder="Firebase UID"
              value={newAdmin.uid}
              onChange={(e) => setNewAdmin((p) => ({ ...p, uid: e.target.value }))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-[#0F294A] focus:outline-none"
            />
            <input
              type="email"
              required
              placeholder="Google ই-মেইল ঠিকানা"
              value={newAdmin.email}
              onChange={(e) => setNewAdmin((p) => ({ ...p, email: e.target.value }))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#0F294A] focus:outline-none"
            />
            <input
              type="text"
              required
              placeholder="কর্মকর্তার পূর্ণ নাম"
              value={newAdmin.displayName}
              onChange={(e) => setNewAdmin((p) => ({ ...p, displayName: e.target.value }))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#0F294A] focus:outline-none"
            />
            <div className="flex gap-2">
              <select
                value={newAdmin.role}
                onChange={(e) =>
                  setNewAdmin((p) => ({
                    ...p,
                    role: e.target.value as AdminUser['role'],
                  }))
                }
                className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-[#0F294A] focus:outline-none"
              >
                <option value="admin">অ্যাডমিন</option>
                <option value="evaluator">মূল্যায়নকারী</option>
                <option value="super_admin">সুপার অ্যাডমিন</option>
              </select>
              <button
                type="submit"
                disabled={addingAdmin}
                className="rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163963] disabled:opacity-60"
              >
                {addingAdmin ? 'যুক্ত হচ্ছে...' : 'যুক্ত করুন'}
              </button>
            </div>
          </div>
        </form>
      </section>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="অ্যাডমিন অনুমোদন বাতিল"
        description={
          deleteTarget
            ? `${deleteTarget.displayName} (${deleteTarget.email}) এর অ্যাডমিন ড্যাশবোর্ড প্রবেশাধিকার বাতিল করতে চান?`
            : ''
        }
        confirmLabel="অনুমোদন বাতিল করুন"
        variant="danger"
        requireReason
        reasonLabel="বাতিলের কারণ"
        reasonPlaceholder="যেমন: দায়িত্ব পরিবর্তন / বদলি"
        busy={deletingAdmin}
        onConfirm={handleConfirmDeleteAdmin}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
