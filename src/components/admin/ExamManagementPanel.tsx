import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Edit3, Plus, Shuffle, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { useApp } from '../../context/AppContext';
import { recordAuditLog } from '../../lib/audit';
import { formatDateBn, formatDurationBn, generateDocId, shuffleArray, toBnDigits } from '../../lib/utils';
import {
  DIFFICULTY_LABELS,
  QUESTION_TYPE_LABELS,
  type Exam,
  type ExamDifficultyMode,
  type QuestionWithKey,
} from '../../types';
import { ConfirmDialog } from '../ConfirmDialog';

interface ExamManagementPanelProps {
  exams: Exam[];
  questions: QuestionWithKey[];
  onRefresh: () => Promise<void>;
}

export function ExamManagementPanel({
  exams,
  questions,
  onRefresh,
}: ExamManagementPanelProps) {
  const { notify } = useApp();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Exam | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Exam | null>(null);
  const [busy, setBusy] = useState(false);

  const toggleActive = async (ex: Exam) => {
    try {
      await updateDoc(doc(db, 'exams', ex.id), {
        isActive: !ex.isActive,
        updatedAt: serverTimestamp(),
      });
      notify(ex.isActive ? 'পরীক্ষাটি নিষ্ক্রিয় করা হয়েছে।' : 'পরীক্ষাটি সক্রিয় করা হয়েছে।', 'info');
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `exams/${ex.id}`);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'exams', deleteTarget.id));
      await recordAuditLog({
        action: 'DELETE_EXAM',
        targetType: 'exam',
        targetId: deleteTarget.id,
        reason: deleteTarget.title,
      });
      notify('পরীক্ষাটি মুছে ফেলা হয়েছে।', 'info');
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `exams/${deleteTarget.id}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F294A]">পরীক্ষা সেটিংস ও ব্যবস্থাপনা</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            একাধিক পরীক্ষা তৈরি, প্রশ্ন নির্বাচন, ক্যাটাগরিভিত্তিক স্বয়ংক্রিয় প্রশ্ন সেট, পাস নম্বর ও
            আলাদা টাইমার নিয়ন্ত্রণ করুন।
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setEditorOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          নতুন পরীক্ষা তৈরি করুন
        </button>
      </div>

      {exams.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <p className="text-base font-bold text-slate-900">এখনো কোনো পরীক্ষা তৈরি করা হয়নি</p>
          <p className="text-sm text-slate-600">
            প্রশ্নব্যাংক থেকে প্রশ্ন নির্বাচন করে আপনার প্রথম অনলাইন বাছাই পরীক্ষা তৈরি করুন।
          </p>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setEditorOpen(true);
            }}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66]"
          >
            প্রথম পরীক্ষা তৈরি করুন
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {exams.map((ex) => (
            <div
              key={ex.id}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">{ex.title}</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      তারিখ: {formatDateBn(ex.examDate)} · {ex.startTime || '০৯:০০'} –{' '}
                      {ex.endTime || '১৭:০০'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleActive(ex)}
                    className={`text-xs font-semibold hover:underline whitespace-nowrap shrink-0 ${
                      ex.isActive ? 'text-[#15803D]' : 'text-slate-400'
                    }`}
                  >
                    {ex.isActive ? 'সক্রিয় (চালু)' : 'নিষ্ক্রিয়'}
                  </button>
                </div>

                {ex.description && (
                  <p className="text-xs text-slate-600 mt-2 line-clamp-2">{ex.description}</p>
                )}

                <div className="grid grid-cols-4 gap-2 mt-4 pt-3 border-t border-slate-100 text-xs font-mono tabular-nums">
                  <div>
                    <span className="text-[11px] font-sans text-slate-500 block">প্রশ্ন</span>
                    <strong>{toBnDigits(ex.totalQuestions)} টি</strong>
                  </div>
                  <div>
                    <span className="text-[11px] font-sans text-slate-500 block">মোট নম্বর</span>
                    <strong>{toBnDigits(ex.totalMarks)}</strong>
                  </div>
                  <div>
                    <span className="text-[11px] font-sans text-slate-500 block">পাস নম্বর</span>
                    <strong>{toBnDigits(ex.passMarks)}</strong>
                  </div>
                  <div>
                    <span className="text-[11px] font-sans text-slate-500 block">সময়</span>
                    <strong>{toBnDigits(ex.totalDurationMin)} মি.</strong>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500 mt-3">
                  {ex.randomQuestionOrder ? 'এলোমেলো প্রশ্ন' : 'ধারাবাহিক প্রশ্ন'} ·{' '}
                  {ex.randomOptionOrder ? 'এলোমেলো অপশন' : 'স্থির অপশন'} ·{' '}
                  {ex.negativeMarking
                    ? `নেগেটিভ (-${toBnDigits(ex.negativeMarkValue)})`
                    : 'নেগেটিভ নেই'}{' '}
                  · {ex.strictSequential ? 'পিছনে ফেরা নিষিদ্ধ' : 'নমনীয়'}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(ex);
                    setEditorOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F294A] bg-[#F2F6FA] border border-slate-200 rounded-lg hover:bg-[#E7EEF6]"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  সম্পাদনা ও প্রশ্ন
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(ex)}
                  className="p-1.5 text-slate-400 hover:text-[#B91C1C] rounded"
                  title="মুছে ফেলুন"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editorOpen && (
        <ExamEditorModal
          initial={editing}
          questions={questions.filter((q) => q.enabled)}
          onSaved={onRefresh}
          onClose={() => {
            setEditorOpen(false);
            setEditing(null);
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="পরীক্ষা মুছে ফেলুন"
        description={`আপনি কি "${deleteTarget?.title}" পরীক্ষাটি মুছে ফেলতে চান?`}
        confirmLabel="মুছে ফেলুন"
        variant="danger"
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

function ExamEditorModal({
  initial,
  questions,
  onSaved,
  onClose,
}: {
  initial: Exam | null;
  questions: QuestionWithKey[];
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const { user, settings, notify } = useApp();

  const [title, setTitle] = useState(initial?.title || settings.examTitle);
  const [description, setDescription] = useState(
    initial?.description || '৩০ দিনব্যাপী সরকারি সহায়তাপুষ্ট ফ্রিল্যান্সিং প্রশিক্ষণের প্রাথমিক বাছাই পরীক্ষা।'
  );
  const [examDate, setExamDate] = useState(initial?.examDate || settings.examDate || '2026-12-20');
  const [startTime, setStartTime] = useState(initial?.startTime || '10:00');
  const [endTime, setEndTime] = useState(initial?.endTime || '17:00');
  const [difficultyMode, setDifficultyMode] = useState<ExamDifficultyMode>(
    initial?.difficultyMode || 'mixed'
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(initial?.questionIds || []);
  const [passMarks, setPassMarks] = useState(initial?.passMarks ?? 10);
  const [randomQuestionOrder, setRandomQuestionOrder] = useState(
    initial?.randomQuestionOrder ?? true
  );
  const [randomOptionOrder, setRandomOptionOrder] = useState(initial?.randomOptionOrder ?? true);
  const [negativeMarking, setNegativeMarking] = useState(initial?.negativeMarking ?? false);
  const [negativeMarkValue, setNegativeMarkValue] = useState(initial?.negativeMarkValue ?? 0.25);
  const [strictSequential, setStrictSequential] = useState(initial?.strictSequential ?? true);
  const [isActive, setIsActive] = useState(initial?.isActive ?? true);
  const [accessMode, setAccessMode] = useState<'login_required' | 'guest_open'>(
    initial?.accessMode || 'login_required'
  );
  const [instructions, setInstructions] = useState(
    initial?.instructions ||
      '১. নিরবচ্ছিন্ন ইন্টারনেট সংযোগ নিশ্চিত করুন।\n২. প্রতিটি প্রশ্নের জন্য আলাদা সময় নির্ধারিত থাকবে।\n৩. কোনো ধরনের অসদুপায় অবলম্বন করলে পরীক্ষা বাতিল বলে গণ্য হবে।'
  );

  // Auto-generator controls
  const [autoCount, setAutoCount] = useState(Math.min(10, Math.max(1, questions.length)));
  const [autoCat, setAutoCat] = useState('all');
  const [saving, setSaving] = useState(false);

  const categories = useMemo(
    () => Array.from(new Set(questions.map((q) => q.category))).sort(),
    [questions]
  );

  const qMap = useMemo(() => {
    const m = new Map<string, QuestionWithKey>();
    questions.forEach((q) => m.set(q.id, q));
    return m;
  }, [questions]);

  const validSelected = useMemo(
    () => selectedIds.filter((id) => qMap.has(id)),
    [selectedIds, qMap]
  );

  const totalMarks = useMemo(
    () =>
      Math.round(
        validSelected.reduce((sum, id) => sum + (qMap.get(id)?.marks || 0), 0) * 100
      ) / 100,
    [validSelected, qMap]
  );

  const totalSec = useMemo(
    () => validSelected.reduce((sum, id) => sum + (qMap.get(id)?.timeLimitSec || 0), 0),
    [validSelected, qMap]
  );

  const toggleQ = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleAutoGenerate = () => {
    const pool = questions.filter((q) => {
      if (difficultyMode !== 'mixed' && q.difficulty !== difficultyMode) return false;
      if (autoCat !== 'all' && q.category !== autoCat) return false;
      return true;
    });
    const picked = shuffleArray(pool)
      .slice(0, Math.max(1, autoCount))
      .map((q) => q.id);
    setSelectedIds(picked);
    const pickedMarks = picked.reduce((s, id) => s + (qMap.get(id)?.marks || 0), 0);
    setPassMarks(Math.round(pickedMarks * 0.4 * 10) / 10);
    notify(`${toBnDigits(picked.length)}টি প্রশ্ন স্বয়ংক্রিয়ভাবে নির্বাচন করা হয়েছে।`, 'info');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (validSelected.length === 0) {
      notify('কমপক্ষে ১টি সক্রিয় প্রশ্ন নির্বাচন করুন।', 'warning');
      return;
    }

    setSaving(true);
    const id = initial?.id || generateDocId('exam');
    const actor = user.email || user.uid;
    const computedMin = Math.max(1, Math.ceil(totalSec / 60));

    try {
      await setDoc(doc(db, 'exams', id), {
        title: title.trim().slice(0, 240),
        description: description.trim().slice(0, 1500),
        examDate,
        startTime,
        endTime,
        totalDurationMin: computedMin,
        questionIds: validSelected,
        totalQuestions: validSelected.length,
        totalMarks,
        passMarks: Math.min(totalMarks, Math.max(0, Number(passMarks) || 0)),
        difficultyMode,
        randomQuestionOrder,
        randomOptionOrder,
        negativeMarking,
        negativeMarkValue: negativeMarking ? Math.max(0, Number(negativeMarkValue) || 0) : 0,
        strictSequential,
        maxAttempts: 1,
        isActive,
        accessMode,
        instructions: instructions.trim().slice(0, 4000),
        createdAt: initial?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: initial?.createdBy || actor,
      });

      notify(initial ? 'পরীক্ষা হালনাগাদ হয়েছে।' : 'নতুন পরীক্ষা তৈরি হয়েছে!', 'success');
      await onSaved();
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `exams/${id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-slate-950/60 overflow-y-auto p-4 flex items-start justify-center"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full my-4 overflow-hidden shadow-2xl"
      >
        <div className="px-6 py-4 bg-[#0F294A] text-white flex items-center justify-between">
          <h2 className="text-base font-bold">
            {initial ? 'পরীক্ষা সম্পাদনা করুন' : 'নতুন পরীক্ষা তৈরি করুন'}
          </h2>
          <button type="button" onClick={onClose} className="text-white/80 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[76vh] overflow-y-auto text-sm">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                পরীক্ষার শিরোনাম *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">বিবরণ</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">তারিখ</label>
              <input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">শুরুর সময়</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">শেষের সময়</label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">কাঠিন্যের ধরন</label>
              <select
                value={difficultyMode}
                onChange={(e) => setDifficultyMode(e.target.value as ExamDifficultyMode)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="mixed">মিশ্র (Mixed)</option>
                <option value="easy">সহজ (Easy)</option>
                <option value="medium">মাঝারি (Medium)</option>
                <option value="hard">কঠিন (Hard)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                পাস নম্বর (মোট নম্বর: {toBnDigits(totalMarks)})
              </label>
              <input
                type="number"
                min={0}
                max={totalMarks || 1000}
                step={0.5}
                value={passMarks}
                onChange={(e) => setPassMarks(Number(e.target.value))}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 font-mono"
              />
            </div>
          </div>

          {/* Access Mode Selector */}
          <div className="p-4 bg-white border border-slate-200 rounded-lg space-y-2">
            <label className="block text-xs font-semibold text-slate-700">পরীক্ষার্থীর প্রবেশাধিকার পদ্ধতি (Access Mode)</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer text-xs ${accessMode === 'login_required' ? 'bg-[#F2F6FA] border-[#0F294A] font-semibold text-[#0F294A]' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
                <input
                  type="radio"
                  name="examAccessMode"
                  checked={accessMode === 'login_required'}
                  onChange={() => setAccessMode('login_required')}
                  className="mt-0.5"
                />
                <div>
                  <p className="font-bold">লগইন ও অনুমোদন আবশ্যক (Login Required)</p>
                  <p className="text-[11px] font-normal text-slate-500 mt-0.5">পরীক্ষার্থীকে Google লগইন করতে হবে এবং আবেদন অনুমোদিত হতে হবে।</p>
                </div>
              </label>
              <label className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer text-xs ${accessMode === 'guest_open' ? 'bg-[#F2F6FA] border-[#0F294A] font-semibold text-[#0F294A]' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
                <input
                  type="radio"
                  name="examAccessMode"
                  checked={accessMode === 'guest_open'}
                  onChange={() => setAccessMode('guest_open')}
                  className="mt-0.5"
                />
                <div>
                  <p className="font-bold">লগইন ছাড়া / Guest Mode (Google Forms স্টাইল)</p>
                  <p className="text-[11px] font-normal text-slate-500 mt-0.5">লগইন বা অনুমোদন ছাড়াই পোর্টালে এসে নাম ও মোবাইল নম্বর দিয়ে সরাসরি পরীক্ষা শুরু করা যাবে।</p>
                </div>
              </label>
            </div>
          </div>

          {/* Toggle Options */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={randomQuestionOrder}
                onChange={(e) => setRandomQuestionOrder(e.target.checked)}
              />
              এলোমেলো প্রশ্ন ক্রম
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={randomOptionOrder}
                onChange={(e) => setRandomOptionOrder(e.target.checked)}
              />
              এলোমেলো অপশন ক্রম
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={strictSequential}
                onChange={(e) => setStrictSequential(e.target.checked)}
              />
              পূর্বের প্রশ্নে ফেরা নিষিদ্ধ
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              পরীক্ষা সক্রিয় (উন্মুক্ত)
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={negativeMarking}
                onChange={(e) => setNegativeMarking(e.target.checked)}
              />
              নেগেটিভ মার্কিং
            </label>
            {negativeMarking && (
              <div className="flex items-center gap-1.5">
                <span>ভুল প্রতি:</span>
                <input
                  type="number"
                  min={0}
                  max={5}
                  step={0.25}
                  value={negativeMarkValue}
                  onChange={(e) => setNegativeMarkValue(Number(e.target.value))}
                  className="w-16 border border-slate-300 rounded px-1.5 py-0.5 bg-white font-mono"
                />
              </div>
            )}
          </div>

          {/* Question Selector + Auto-Generator */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-slate-900">প্রশ্নব্যাংক থেকে প্রশ্ন নির্বাচন</h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  নির্বাচিত: {toBnDigits(validSelected.length)} টি · মোট নম্বর:{' '}
                  {toBnDigits(totalMarks)} · মোট সময়: {formatDurationBn(totalSec)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={autoCat}
                  onChange={(e) => setAutoCat(e.target.value)}
                  className="border border-slate-300 rounded-md px-2 py-1.5 bg-white"
                >
                  <option value="all">সকল ক্যাটাগরি</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, questions.length)}
                  value={autoCount}
                  onChange={(e) => setAutoCount(Number(e.target.value) || 1)}
                  className="w-16 border border-slate-300 rounded-md px-2 py-1.5 font-mono"
                />
                <button
                  type="button"
                  onClick={handleAutoGenerate}
                  className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-[#0F294A] bg-[#F2F6FA] border border-slate-300 rounded-md hover:bg-[#E7EEF6]"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  স্বয়ংক্রিয় বাছাই
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(questions.map((q) => q.id))}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  সব নিন
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  খালি করুন
                </button>
              </div>
            </div>

            {questions.length === 0 ? (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 p-3 rounded-lg">
                প্রশ্নব্যাংকে কোনো সক্রিয় প্রশ্ন নেই। আগে প্রশ্নব্যাংক থেকে প্রশ্ন যোগ বা ইমপোর্ট করুন।
              </p>
            ) : (
              <div className="border border-slate-200 rounded-lg max-h-60 overflow-y-auto divide-y divide-slate-100">
                {questions.map((q) => {
                  const checked = selectedIds.includes(q.id);
                  return (
                    <label
                      key={q.id}
                      className={`flex items-start gap-3 p-2.5 px-3 text-xs cursor-pointer ${
                        checked ? 'bg-[#F2F6FA]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleQ(q.id)}
                        className="mt-0.5 rounded border-slate-300 text-[#0F294A]"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-slate-900 truncate">{q.questionText}</p>
                        <p className="text-[11px] text-slate-500">
                          {QUESTION_TYPE_LABELS[q.type]} · {q.category} ·{' '}
                          {DIFFICULTY_LABELS[q.difficulty]}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums text-slate-700 shrink-0">
                        {toBnDigits(q.marks)} নম্বর · {toBnDigits(q.timeLimitSec)}সে.
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              পরীক্ষা শুরুর পূর্বে নির্দেশাবলি
            </label>
            <textarea
              rows={3}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
          >
            বাতিল
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] disabled:opacity-60"
          >
            {saving ? 'সংরক্ষণ হচ্ছে...' : initial ? 'হালনাগাদ করুন' : 'পরীক্ষা সংরক্ষণ করুন'}
          </button>
        </div>
      </form>
    </div>
  );
}
