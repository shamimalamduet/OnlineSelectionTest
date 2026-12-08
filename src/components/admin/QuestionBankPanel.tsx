import React, { useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Copy,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FolderOpen,
  FolderPlus,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { useApp } from '../../context/AppContext';
import { recordAuditLog } from '../../lib/audit';
import {
  downloadSampleQuestionTemplate,
  exportQuestionsToExcel,
} from '../../lib/excel';
import { generateDocId, toBnDigits } from '../../lib/utils';
import {
  DIFFICULTY_LABELS,
  QUESTION_CLASS_LEVELS,
  QUESTION_CLASS_SHORT_LABELS,
  QUESTION_TYPE_LABELS,
  STARTER_QUESTION_CATEGORIES,
  type DifficultyLevel,
  type QuestionCategory,
  type QuestionClassLevel,
  type QuestionType,
  type QuestionWithKey,
} from '../../types';
import { ConfirmDialog } from '../ConfirmDialog';
import { ExcelQuestionImportModal } from './ExcelQuestionImportModal';
import { AiQuestionGeneratorModal } from './AiQuestionGeneratorModal';

interface QuestionBankPanelProps {
  questions: QuestionWithKey[];
  savedCategories?: QuestionCategory[];
  onRefresh: () => Promise<void>;
}

function difficultyColorClass(d: DifficultyLevel): string {
  if (d === 'easy') return 'text-[#15803D]';
  if (d === 'hard') return 'text-[#B91C1C]';
  return 'text-[#B45309]';
}

const STARTER_SAMPLE_QUESTIONS: Array<{
  questionText: string;
  type: QuestionType;
  optionA?: string;
  optionB?: string;
  optionC?: string;
  optionD?: string;
  correctAnswer: string;
  expectedAnswer: string;
  marks: number;
  timeLimitSec: number;
  difficulty: DifficultyLevel;
  category: string;
  language: 'bn' | 'en';
  typingText?: string;
  accuracyRequirement?: number;
  evaluationType: 'auto' | 'manual';
}> = [
  {
    questionText: 'কম্পিউটারের মস্তিষ্ক (Brain of Computer) বলা হয় কোন অংশকে?',
    type: 'mcq',
    optionA: 'RAM',
    optionB: 'CPU',
    optionC: 'Hard Disk',
    optionD: 'Monitor',
    correctAnswer: 'B',
    expectedAnswer: '',
    marks: 1,
    timeLimitSec: 30,
    difficulty: 'easy',
    category: 'কম্পিউটার মৌলিক',
    language: 'bn',
    evaluationType: 'auto',
  },
  {
    questionText: 'HTTP-এর পূর্ণরূপ কোনটি?',
    type: 'mcq',
    optionA: 'Hyper Text Transfer Protocol',
    optionB: 'High Tech Transmission Program',
    optionC: 'Hyperlink Tracking Process',
    optionD: 'Home Tool Transfer Protocol',
    correctAnswer: 'A',
    expectedAnswer: '',
    marks: 2,
    timeLimitSec: 40,
    difficulty: 'medium',
    category: 'ইন্টারনেট ও নেটওয়ার্কিং',
    language: 'bn',
    evaluationType: 'auto',
  },
  {
    questionText: 'কোনটি একটি জনপ্রিয় ক্লাউড স্টোরেজ সেবা?',
    type: 'mcq',
    optionA: 'Google Drive',
    optionB: 'MS Paint',
    optionC: 'Notepad',
    optionD: 'Calculator',
    correctAnswer: 'A',
    expectedAnswer: '',
    marks: 1,
    timeLimitSec: 30,
    difficulty: 'easy',
    category: 'ইন্টারনেট ও নেটওয়ার্কিং',
    language: 'bn',
    evaluationType: 'auto',
  },
  {
    questionText: 'Fiverr এবং Upwork জনপ্রিয় আন্তর্জাতিক ফ্রিল্যান্সিং মার্কেটপ্লেস।',
    type: 'true_false',
    correctAnswer: 'TRUE',
    expectedAnswer: '',
    marks: 1,
    timeLimitSec: 25,
    difficulty: 'easy',
    category: 'ফ্রিল্যান্সিং ধারণা',
    language: 'bn',
    evaluationType: 'auto',
  },
  {
    questionText: 'Microsoft Excel ফাইলের আধুনিক ডিফল্ট এক্সটেনশন হলো ______।',
    type: 'fill_blank',
    correctAnswer: '.xlsx|xlsx',
    expectedAnswer: '.xlsx',
    marks: 2,
    timeLimitSec: 45,
    difficulty: 'medium',
    category: 'এমএস অফিস',
    language: 'bn',
    evaluationType: 'auto',
  },
  {
    questionText: 'একজন সফল ফ্রিল্যান্সার হওয়ার জন্য কী কী মৌলিক দক্ষতা ও অভ্যাস জরুরি? ৩-৪ বাক্যে লিখুন।',
    type: 'short_answer',
    correctAnswer: '',
    expectedAnswer: 'নির্দিষ্ট কারিগরি দক্ষতা, ইংরেজি যোগাযোগ, সময়নিষ্ঠা, সততা এবং নিয়মিত অনুশীলন।',
    marks: 5,
    timeLimitSec: 90,
    difficulty: 'hard',
    category: 'ফ্রিল্যান্সিং ধারণা',
    language: 'bn',
    evaluationType: 'manual',
  },
  {
    questionText: 'নিচের ইংরেজি অনুচ্ছেদটি নির্ভুলভাবে টাইপ করুন:',
    type: 'english_typing',
    correctAnswer: '',
    expectedAnswer: '',
    marks: 5,
    timeLimitSec: 60,
    difficulty: 'medium',
    category: 'ইংরেজি টাইপিং',
    language: 'en',
    typingText: 'Consistent practice and clear communication help freelancers succeed worldwide.',
    accuracyRequirement: 75,
    evaluationType: 'auto',
  },
  {
    questionText: 'নিচের বাংলা বাক্যটি নির্ভুলভাবে টাইপ করুন:',
    type: 'bangla_typing',
    correctAnswer: '',
    expectedAnswer: '',
    marks: 5,
    timeLimitSec: 75,
    difficulty: 'medium',
    category: 'বাংলা টাইপিং',
    language: 'bn',
    typingText: 'দক্ষতা ও নিষ্ঠার মাধ্যমে অনলাইনে সম্মানজনক কর্মসংস্থান গড়া সম্ভব।',
    accuracyRequirement: 75,
    evaluationType: 'auto',
  },
];

export function QuestionBankPanel({
  questions,
  savedCategories = [],
  onRefresh,
}: QuestionBankPanelProps) {
  const { user, notify } = useApp();

  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterDiff, setFilterDiff] = useState<string>('all');
  const [filterClassLevel, setFilterClassLevel] = useState<string>('all');
  const [filterCat, setFilterCat] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<QuestionWithKey | null>(null);
  const [previewQ, setPreviewQ] = useState<QuestionWithKey | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [showCatStrip, setShowCatStrip] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<QuestionWithKey | null>(null);
  const [busy, setBusy] = useState(false);

  const categories = useMemo(() => {
    const s = new Set<string>();
    savedCategories.forEach((c) => {
      if (c.name?.trim()) s.add(c.name.trim());
    });
    questions.forEach((q) => {
      if (q.category?.trim()) s.add(q.category.trim());
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'bn'));
  }, [questions, savedCategories]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, { total: number; easy: number; medium: number; hard: number }>();
    categories.forEach((c) => map.set(c, { total: 0, easy: 0, medium: 0, hard: 0 }));
    questions.forEach((q) => {
      const cat = q.category?.trim() || 'অন্যান্য';
      const entry = map.get(cat) || { total: 0, easy: 0, medium: 0, hard: 0 };
      entry.total += 1;
      entry[q.difficulty] += 1;
      map.set(cat, entry);
    });
    return map;
  }, [categories, questions]);

  const filtered = useMemo(() => {
    const qLower = search.trim().toLowerCase();
    return questions.filter((item) => {
      if (filterType !== 'all' && item.type !== filterType) return false;
      if (filterClassLevel !== 'all') {
        const levelDiff = item.levelDifficultyTags?.[filterClassLevel];
        const inTargets = item.targetLevels?.includes(filterClassLevel);
        if (!levelDiff && !inTargets) return false;
        if (filterDiff !== 'all' && (levelDiff || item.difficulty) !== filterDiff) return false;
      } else if (filterDiff !== 'all' && item.difficulty !== filterDiff) {
        return false;
      }
      if (filterCat !== 'all' && item.category !== filterCat) return false;
      if (filterStatus === 'enabled' && !item.enabled) return false;
      if (filterStatus === 'disabled' && item.enabled) return false;
      if (qLower) {
        const hay = `${item.questionText} ${item.category} ${item.optionA || ''} ${item.optionB || ''}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
  }, [questions, search, filterType, filterDiff, filterClassLevel, filterCat, filterStatus]);

  const totalEnabledMarks = useMemo(
    () => questions.filter((q) => q.enabled).reduce((s, q) => s + q.marks, 0),
    [questions]
  );

  const handleToggleEnabled = async (q: QuestionWithKey) => {
    try {
      await updateDoc(doc(db, 'questions', q.id), {
        enabled: !q.enabled,
        updatedAt: serverTimestamp(),
      });
      notify(q.enabled ? 'প্রশ্ন নিষ্ক্রিয় করা হয়েছে।' : 'প্রশ্ন সক্রিয় করা হয়েছে।', 'info');
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `questions/${q.id}`);
    }
  };

  const handleDuplicate = async (q: QuestionWithKey) => {
    if (!user) return;
    const newId = generateDocId('q');
    const actor = user.email || user.uid;
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'questions', newId), {
        questionText: `${q.questionText} (কপি)`.slice(0, 2000),
        type: q.type,
        optionA: q.optionA || '',
        optionB: q.optionB || '',
        optionC: q.optionC || '',
        optionD: q.optionD || '',
        marks: q.marks,
        timeLimitSec: q.timeLimitSec,
        difficulty: q.difficulty,
        category: q.category,
        language: q.language,
        ...(q.targetLevels && q.targetLevels.length > 0 ? { targetLevels: q.targetLevels } : {}),
        ...(q.levelDifficultyTags && Object.keys(q.levelDifficultyTags).length > 0
          ? { levelDifficultyTags: q.levelDifficultyTags }
          : {}),
        typingText: q.typingText || '',
        accuracyRequirement: q.accuracyRequirement ?? 75,
        evaluationType: q.evaluationType,
        enabled: q.enabled,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor,
      });
      batch.set(doc(db, 'questionKeys', newId), {
        questionId: newId,
        correctAnswer: q.correctAnswer || '',
        expectedAnswer: q.expectedAnswer || '',
        updatedAt: serverTimestamp(),
        updatedBy: actor,
      });
      await batch.commit();
      notify('প্রশ্নটির একটি কপি তৈরি হয়েছে।', 'success');
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `questions/${newId}`);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'questions', deleteTarget.id));
      batch.delete(doc(db, 'questionKeys', deleteTarget.id));
      await batch.commit();
      await recordAuditLog({
        action: 'DELETE_QUESTION',
        targetType: 'question',
        targetId: deleteTarget.id,
        reason: deleteTarget.questionText.slice(0, 120),
      });
      notify('প্রশ্নটি মুছে ফেলা হয়েছে।', 'info');
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `questions/${deleteTarget.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleAddStarterQuestions = async () => {
    if (!user) return;
    setBusy(true);
    try {
      const actor = user.email || user.uid;
      const batch = writeBatch(db);
      for (const s of STARTER_SAMPLE_QUESTIONS) {
        const qId = generateDocId('q');
        batch.set(doc(db, 'questions', qId), {
          questionText: s.questionText,
          type: s.type,
          optionA: s.optionA || '',
          optionB: s.optionB || '',
          optionC: s.optionC || '',
          optionD: s.optionD || '',
          marks: s.marks,
          timeLimitSec: s.timeLimitSec,
          difficulty: s.difficulty,
          category: s.category,
          language: s.language,
          typingText: s.typingText || '',
          accuracyRequirement: s.accuracyRequirement ?? 75,
          evaluationType: s.evaluationType,
          enabled: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: actor,
        });
        batch.set(doc(db, 'questionKeys', qId), {
          questionId: qId,
          correctAnswer: s.correctAnswer,
          expectedAnswer: s.expectedAnswer,
          updatedAt: serverTimestamp(),
          updatedBy: actor,
        });
      }
      await batch.commit();
      notify('৮টি নমুনা প্রশ্ন (সকল ধরনসহ) সফলভাবে যুক্ত হয়েছে।', 'success');
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'questions');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F294A]">প্রশ্নব্যাংক ব্যবস্থাপনা</h1>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            মোট প্রশ্ন: {toBnDigits(questions.length)} টি · সক্রিয়:{' '}
            {toBnDigits(questions.filter((q) => q.enabled).length)} টি · সক্রিয় মোট নম্বর:{' '}
            {toBnDigits(totalEnabledMarks)} · উত্তরসমূহ পৃথক নিরাপদ কালেকশনে সংরক্ষিত
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAiModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            এআই প্রশ্ন তৈরি (AI)
          </button>
          <button
            type="button"
            onClick={() => setCatManagerOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F294A] bg-[#F2F6FA] border border-slate-300 rounded-lg hover:bg-[#E7EEF6] whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            ক্যাটাগরি ({toBnDigits(categories.length)})
          </button>
          <button
            type="button"
            onClick={() => void downloadSampleQuestionTemplate()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            নমুনা টেমপ্লেট
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#14532D] bg-[#ECFDF3] border border-[#BBF7D0] rounded-lg hover:bg-[#DCFCE7] whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            এক্সেল ইমপোর্ট
          </button>
          <button
            type="button"
            disabled={questions.length === 0}
            onClick={() => void exportQuestionsToExcel(filtered)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            এক্সপোর্ট
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setEditorOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            নতুন প্রশ্ন
          </button>
        </div>
      </div>

      {/* Collapsible Category Overview Strip */}
      {categories.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={() => setShowCatStrip((v) => !v)}
              className="inline-flex items-center gap-1.5 font-bold text-slate-800 hover:text-[#0F294A]"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#0F294A]" />
              ক্যাটাগরি অনুযায়ী প্রশ্নব্যাংক ({toBnDigits(categories.length)}টি)
              <span className="text-slate-400 font-normal">
                {showCatStrip ? '— সংকুচিত করুন' : '— দেখুন'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setCatManagerOpen(true)}
              className="text-[11px] font-semibold text-[#0F294A] hover:underline"
            >
              ক্যাটাগরি তৈরি / পরিচালনা করুন
            </button>
          </div>
          {showCatStrip && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setFilterCat('all')}
                className={`px-3 py-1.5 rounded-lg border text-xs transition-colors tabular-nums ${
                  filterCat === 'all'
                    ? 'bg-[#0F294A] text-white border-[#0F294A] font-semibold'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                সকল ({toBnDigits(questions.length)})
              </button>
              {categories.map((cat) => {
                const st = categoryCounts.get(cat) || { total: 0, easy: 0, medium: 0, hard: 0 };
                const active = filterCat === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFilterCat(active ? 'all' : cat)}
                    className={`px-3 py-1.5 rounded-lg border text-xs transition-colors tabular-nums text-left ${
                      active
                        ? 'bg-[#0F294A] text-white border-[#0F294A] font-semibold'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <span>{cat}</span>
                    <span className={`ml-1.5 text-[11px] ${active ? 'text-slate-200' : 'text-slate-500'}`}>
                      ({toBnDigits(st.total)} · স:{toBnDigits(st.easy)} ম:{toBnDigits(st.medium)} ক:{toBnDigits(st.hard)})
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="relative lg:col-span-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="প্রশ্ন খুঁজুন..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:border-[#0F294A] focus:outline-none"
          />
        </div>
        <select
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">সকল ধরন</option>
          {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
            <option key={t} value={t}>
              {QUESTION_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <select
          value={filterCat}
          onChange={(e) => setFilterCat(e.target.value)}
          className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">সকল ক্যাটাগরি</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={filterClassLevel}
          onChange={(e) => setFilterClassLevel(e.target.value)}
          className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">সকল শ্রেণি (ট্যাগ)</option>
          {QUESTION_CLASS_LEVELS.map((lvl) => (
            <option key={lvl} value={lvl}>
              {lvl}
            </option>
          ))}
        </select>
        <select
          value={filterDiff}
          onChange={(e) => setFilterDiff(e.target.value)}
          className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">
            {filterClassLevel === 'all' ? 'সকল কাঠিন্য' : `${QUESTION_CLASS_SHORT_LABELS[filterClassLevel as QuestionClassLevel] || ''} কাঠিন্য (সব)`}
          </option>
          <option value="easy">সহজ</option>
          <option value="medium">মধ্যম</option>
          <option value="hard">কঠিন</option>
        </select>
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">সকল অবস্থা</option>
          <option value="enabled">সক্রিয়</option>
          <option value="disabled">নিষ্ক্রিয়</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {questions.length === 0 ? (
          <div className="p-10 text-center space-y-4">
            <p className="text-base font-bold text-slate-900">প্রশ্নব্যাংক এখনো খালি রয়েছে</p>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              নতুন প্রশ্ন যোগ করুন, কলাম-ম্যাপিং সুবিধাসহ এক্সেল (.xlsx/.csv) আপলোড করুন, অথবা দ্রুত
              পরীক্ষা চালাতে ৮টি প্রাথমিক নমুনা প্রশ্ন যুক্ত করুন।
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setAiModalOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF]"
              >
                <Sparkles className="w-4 h-4" />
                এআই দিয়ে প্রশ্ন তৈরি করুন
              </button>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#15803D] rounded-lg hover:bg-[#166534]"
              >
                <FileSpreadsheet className="w-4 h-4" />
                এক্সেল থেকে আপলোড করুন
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAddStarterQuestions()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-[#0F294A] bg-[#F2F6FA] border border-slate-300 rounded-lg hover:bg-[#E7EEF6]"
              >
                <Plus className="w-4 h-4" />
                {busy ? 'যুক্ত হচ্ছে...' : '৮টি স্টার্টার প্রশ্ন যুক্ত করুন'}
              </button>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            ফিল্টার অনুযায়ী কোনো প্রশ্ন পাওয়া যায়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-3 text-center w-12">#</th>
                  <th className="py-3 px-3 text-left min-w-[280px]">প্রশ্ন ও ক্যাটাগরি</th>
                  <th className="py-3 px-3 text-left">ধরন</th>
                  <th className="py-3 px-3 text-left">সঠিক উত্তর</th>
                  <th className="py-3 px-3 text-right">নম্বর</th>
                  <th className="py-3 px-3 text-right">সময় (সে.)</th>
                  <th className="py-3 px-3 text-center">কাঠিন্য</th>
                  <th className="py-3 px-3 text-center">অবস্থা</th>
                  <th className="py-3 px-3 text-right">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((q, i) => (
                  <tr key={q.id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-3 text-center text-xs font-mono tabular-nums text-slate-500">
                      {toBnDigits(i + 1)}
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-medium text-slate-900 line-clamp-2">{q.questionText}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {q.category}
                        {q.levelDifficultyTags &&
                          Object.keys(q.levelDifficultyTags).length > 0 && (
                            <>
                              {' · '}
                              {QUESTION_CLASS_LEVELS.filter((lvl) => q.levelDifficultyTags?.[lvl]).map(
                                (lvl, lIdx) => {
                                  const ld = q.levelDifficultyTags![lvl];
                                  return (
                                    <span key={lvl}>
                                      {lIdx > 0 ? ' · ' : ''}
                                      {QUESTION_CLASS_SHORT_LABELS[lvl]}:{' '}
                                      <span className={`font-semibold ${difficultyColorClass(ld)}`}>
                                        {DIFFICULTY_LABELS[ld]}
                                      </span>
                                    </span>
                                  );
                                }
                              )}
                            </>
                          )}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-700 whitespace-nowrap">
                      {QUESTION_TYPE_LABELS[q.type]}
                    </td>
                    <td className="py-2.5 px-3 text-xs font-semibold text-[#15803D] max-w-[160px] truncate">
                      {q.correctAnswer ||
                        q.expectedAnswer ||
                        (q.type.includes('typing')
                          ? `নির্ভুলতা ≥ ${toBnDigits(q.accuracyRequirement ?? 75)}%`
                          : 'ম্যানুয়াল')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                      {toBnDigits(q.marks)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {toBnDigits(q.timeLimitSec)}
                    </td>
                    <td className="py-2.5 px-3 text-center text-xs font-semibold whitespace-nowrap">
                      {filterClassLevel !== 'all' && q.levelDifficultyTags?.[filterClassLevel] ? (
                        <span
                          className={difficultyColorClass(
                            q.levelDifficultyTags[filterClassLevel]
                          )}
                        >
                          {DIFFICULTY_LABELS[q.levelDifficultyTags[filterClassLevel]]}
                          <span className="block text-[10px] text-slate-400 font-normal">
                            ({QUESTION_CLASS_SHORT_LABELS[filterClassLevel as QuestionClassLevel]})
                          </span>
                        </span>
                      ) : (
                        <span className={difficultyColorClass(q.difficulty)}>
                          {DIFFICULTY_LABELS[q.difficulty]}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => void handleToggleEnabled(q)}
                        className={`text-xs font-semibold hover:underline ${
                          q.enabled ? 'text-[#15803D]' : 'text-slate-400'
                        }`}
                      >
                        {q.enabled ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewQ(q)}
                          className="p-1.5 text-slate-500 hover:text-[#0F294A] rounded"
                          title="প্রিভিউ"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(q);
                            setEditorOpen(true);
                          }}
                          className="p-1.5 text-slate-500 hover:text-[#0F294A] rounded"
                          title="সম্পাদনা"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDuplicate(q)}
                          className="p-1.5 text-slate-500 hover:text-[#0F294A] rounded"
                          title="ডুপ্লিকেট করুন"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(q)}
                          className="p-1.5 text-slate-500 hover:text-[#B91C1C] rounded"
                          title="মুছে ফেলুন"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {editorOpen && (
        <QuestionEditorModal
          initial={editing}
          existingCategories={categories}
          onSaved={onRefresh}
          onClose={() => {
            setEditorOpen(false);
            setEditing(null);
          }}
        />
      )}

      {/* Excel Column Mapping Import Modal */}
      {importOpen && (
        <ExcelQuestionImportModal
          existingQuestions={questions}
          onImported={onRefresh}
          onClose={() => setImportOpen(false)}
        />
      )}

      {/* AI Question Generator Modal */}
      {aiModalOpen && (
        <AiQuestionGeneratorModal
          existingQuestions={questions}
          categories={savedCategories}
          onSaved={onRefresh}
          onClose={() => setAiModalOpen(false)}
        />
      )}

      {/* Question Bank Category Manager Modal */}
      {catManagerOpen && (
        <CategoryManagerModal
          savedCategories={savedCategories}
          questions={questions}
          onSaved={onRefresh}
          onClose={() => setCatManagerOpen(false)}
        />
      )}

      {/* Preview Modal */}
      {previewQ && (
        <div
          className="fixed inset-0 z-[85] bg-slate-950/55 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3">
              <div>
                <p className="text-xs text-slate-500">
                  {QUESTION_TYPE_LABELS[previewQ.type]} · {previewQ.category} ·{' '}
                  {DIFFICULTY_LABELS[previewQ.difficulty]} · নম্বর: {toBnDigits(previewQ.marks)} ·
                  সময়: {toBnDigits(previewQ.timeLimitSec)} সে.
                </p>
                <h3 className="text-base font-bold text-[#0F294A] mt-0.5">প্রশ্ন প্রিভিউ</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewQ(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-lg font-semibold text-slate-900 whitespace-pre-line">
              {previewQ.questionText}
            </p>

            {previewQ.type === 'mcq' && (
              <div className="space-y-2 text-sm">
                {(
                  [
                    ['A', previewQ.optionA],
                    ['B', previewQ.optionB],
                    ['C', previewQ.optionC],
                    ['D', previewQ.optionD],
                  ] as const
                )
                  .filter(([, t]) => t)
                  .map(([code, t]) => (
                    <div
                      key={code}
                      className={`p-3 rounded-lg border ${
                        previewQ.correctAnswer === code
                          ? 'bg-[#ECFDF3] border-[#15803D] text-[#14532D] font-semibold'
                          : 'border-slate-200 text-slate-800'
                      }`}
                    >
                      <span className="font-mono mr-2">{code}.</span>
                      {t}
                      {previewQ.correctAnswer === code && ' ✓ (সঠিক উত্তর)'}
                    </div>
                  ))}
              </div>
            )}

            {previewQ.type === 'true_false' && (
              <p className="text-sm text-[#15803D] font-semibold">
                সঠিক উত্তর: {previewQ.correctAnswer === 'TRUE' ? 'সত্য (True)' : 'মিথ্যা (False)'}
              </p>
            )}

            {(previewQ.type === 'fill_blank' || previewQ.type === 'short_answer') && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-sm">
                <span className="text-xs text-slate-500 block">
                  {previewQ.type === 'fill_blank' ? 'গৃহীত সঠিক উত্তর' : 'প্রত্যাশিত নমুনা উত্তর'}
                </span>
                <span className="font-medium text-slate-900">
                  {previewQ.correctAnswer || previewQ.expectedAnswer || '—'}
                </span>
              </div>
            )}

            {(previewQ.type === 'english_typing' || previewQ.type === 'bangla_typing') && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-sm space-y-1">
                <p className="text-xs text-slate-500">
                  টাইপিং অনুচ্ছেদ (প্রয়োজনীয় নির্ভুলতা: {toBnDigits(previewQ.accuracyRequirement ?? 75)}%)
                </p>
                <p className="text-base text-slate-900 leading-relaxed">{previewQ.typingText}</p>
              </div>
            )}

            {previewQ.levelDifficultyTags &&
              Object.keys(previewQ.levelDifficultyTags).length > 0 && (
                <div className="pt-3 border-t border-slate-200">
                  <p className="text-xs font-semibold text-slate-600 mb-2">
                    শ্রেণি অনুযায়ী কাঠিন্য ট্যাগ:
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    {QUESTION_CLASS_LEVELS.map((lvl) => {
                      const ld = previewQ.levelDifficultyTags?.[lvl];
                      return (
                        <div
                          key={lvl}
                          className="p-2 rounded-lg bg-slate-50 border border-slate-200"
                        >
                          <div className="text-[11px] text-slate-500">{lvl}</div>
                          <div
                            className={`font-bold mt-0.5 ${
                              ld ? difficultyColorClass(ld) : 'text-slate-400 font-normal'
                            }`}
                          >
                            {ld ? DIFFICULTY_LABELS[ld] : 'প্রযোজ্য নয়'}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="প্রশ্ন মুছে ফেলুন"
        description={`আপনি কি নিশ্চিতভাবে "${deleteTarget?.questionText.slice(0, 70)}..." প্রশ্নটি মুছে ফেলতে চান? এটি পুনরুদ্ধার করা যাবে না।`}
        confirmLabel="মুছে ফেলুন"
        variant="danger"
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

function QuestionEditorModal({
  initial,
  existingCategories,
  onSaved,
  onClose,
}: {
  initial: QuestionWithKey | null;
  existingCategories: string[];
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const { user, notify } = useApp();

  const [type, setType] = useState<QuestionType>(initial?.type || 'mcq');
  const [questionText, setQuestionText] = useState(initial?.questionText || '');
  const [optionA, setOptionA] = useState(initial?.optionA || '');
  const [optionB, setOptionB] = useState(initial?.optionB || '');
  const [optionC, setOptionC] = useState(initial?.optionC || '');
  const [optionD, setOptionD] = useState(initial?.optionD || '');
  const [correctAnswer, setCorrectAnswer] = useState(
    initial?.correctAnswer || (initial?.type === 'true_false' ? 'TRUE' : 'A')
  );
  const [expectedAnswer, setExpectedAnswer] = useState(initial?.expectedAnswer || '');
  const [typingText, setTypingText] = useState(initial?.typingText || '');
  const [accuracyRequirement, setAccuracyRequirement] = useState(
    initial?.accuracyRequirement ?? 75
  );
  const [marks, setMarks] = useState(initial?.marks ?? 1);
  const [timeLimitSec, setTimeLimitSec] = useState(initial?.timeLimitSec ?? 45);
  const [difficulty, setDifficulty] = useState<DifficultyLevel>(initial?.difficulty || 'medium');
  const [levelDifficultyTags, setLevelDifficultyTags] = useState<
    Record<string, DifficultyLevel>
  >(() => (initial?.levelDifficultyTags ? { ...initial.levelDifficultyTags } : {}));
  const [category, setCategory] = useState(
    initial?.category || existingCategories[0] || 'কম্পিউটার মৌলিক জ্ঞান'
  );
  const [evaluationType, setEvaluationType] = useState<'auto' | 'manual'>(
    initial?.evaluationType || 'auto'
  );
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSetLevelDiff = (lvl: QuestionClassLevel, val: DifficultyLevel | '') => {
    setLevelDifficultyTags((prev) => {
      const next = { ...prev };
      if (!val) delete next[lvl];
      else next[lvl] = val;
      return next;
    });
  };

  const applyLevelPreset = (preset: 'ssc_hard' | 'all_easy' | 'all_medium' | 'all_hard' | 'clear') => {
    if (preset === 'clear') {
      setLevelDifficultyTags({});
      return;
    }
    if (preset === 'ssc_hard') {
      setLevelDifficultyTags({
        'SSC / সমমান': 'hard',
        'HSC / সমমান': 'medium',
        'Honours / স্নাতক': 'easy',
        'Masters / স্নাতকোত্তর': 'easy',
      });
      return;
    }
    const d: DifficultyLevel =
      preset === 'all_easy' ? 'easy' : preset === 'all_hard' ? 'hard' : 'medium';
    setLevelDifficultyTags({
      'SSC / সমমান': d,
      'HSC / সমমান': d,
      'Honours / স্নাতক': d,
      'Masters / স্নাতকোত্তর': d,
    });
  };

  const handleTypeChange = (next: QuestionType) => {
    setType(next);
    if (next === 'true_false') {
      setCorrectAnswer('TRUE');
      setEvaluationType('auto');
    } else if (next === 'mcq') {
      if (!['A', 'B', 'C', 'D'].includes(correctAnswer)) setCorrectAnswer('A');
      setEvaluationType('auto');
    } else if (next === 'short_answer') {
      setEvaluationType('manual');
    } else {
      setEvaluationType('auto');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError('');

    if (!questionText.trim()) {
      setError('প্রশ্নের লেখা প্রদান করুন।');
      return;
    }
    if (type === 'mcq' && (!optionA.trim() || !optionB.trim())) {
      setError('MCQ প্রশ্নের জন্য কমপক্ষে অপশন A ও B লিখুন।');
      return;
    }
    if ((type === 'english_typing' || type === 'bangla_typing') && !typingText.trim()) {
      setError('টাইপিং পরীক্ষার জন্য টাইপ করার অনুচ্ছেদ (Typing Text) লিখুন।');
      return;
    }

    setSaving(true);
    const qId = initial?.id || generateDocId('q');
    const actor = user.email || user.uid;

    try {
      const batch = writeBatch(db);
      const cleanLevelTags: Record<string, DifficultyLevel> = {};
      for (const lvl of QUESTION_CLASS_LEVELS) {
        const v = levelDifficultyTags[lvl];
        if (v === 'easy' || v === 'medium' || v === 'hard') {
          cleanLevelTags[lvl] = v;
        }
      }
      const cleanTargetLevels = Object.keys(cleanLevelTags);

      const qPayload = {
        questionText: questionText.trim().slice(0, 2000),
        type,
        optionA: type === 'mcq' ? optionA.trim().slice(0, 500) : '',
        optionB: type === 'mcq' ? optionB.trim().slice(0, 500) : '',
        optionC: type === 'mcq' ? optionC.trim().slice(0, 500) : '',
        optionD: type === 'mcq' ? optionD.trim().slice(0, 500) : '',
        marks: Math.min(100, Math.max(0.5, Number(marks) || 1)),
        timeLimitSec: Math.min(1800, Math.max(5, Math.round(Number(timeLimitSec) || 45))),
        difficulty,
        category: (category.trim() || 'সাধারণ আইসিটি').slice(0, 120),
        language: type === 'english_typing' ? 'en' : 'bn',
        targetLevels: cleanTargetLevels,
        levelDifficultyTags: cleanLevelTags,
        typingText:
          type === 'english_typing' || type === 'bangla_typing'
            ? typingText.trim().slice(0, 3000)
            : '',
        accuracyRequirement: Math.min(100, Math.max(0, Number(accuracyRequirement) || 75)),
        evaluationType: type === 'short_answer' ? evaluationType : 'auto',
        enabled,
        createdAt: initial?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: initial?.createdBy || actor,
      };

      const keyPayload = {
        questionId: qId,
        correctAnswer:
          type === 'mcq' || type === 'true_false' || type === 'fill_blank'
            ? correctAnswer.trim().slice(0, 1000)
            : '',
        expectedAnswer:
          type === 'short_answer' || type === 'fill_blank'
            ? expectedAnswer.trim().slice(0, 3000)
            : '',
        updatedAt: serverTimestamp(),
        updatedBy: actor,
      };

      batch.set(doc(db, 'questions', qId), qPayload);
      batch.set(doc(db, 'questionKeys', qId), keyPayload);
      await batch.commit();

      notify(initial ? 'প্রশ্নটি হালনাগাদ হয়েছে।' : 'নতুন প্রশ্ন যুক্ত হয়েছে।', 'success');
      await onSaved();
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `questions/${qId}`);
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
        className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full my-6 overflow-hidden shadow-2xl"
      >
        <div className="px-6 py-4 bg-[#0F294A] text-white flex items-center justify-between">
          <h2 className="text-base font-bold">
            {initial ? 'প্রশ্ন সম্পাদনা করুন' : 'নতুন প্রশ্ন যোগ করুন'}
          </h2>
          <button type="button" onClick={onClose} className="text-white/80 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto text-sm">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">প্রশ্নের ধরন *</label>
              <select
                value={type}
                onChange={(e) => handleTypeChange(e.target.value as QuestionType)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                  <option key={t} value={t}>
                    {QUESTION_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">ক্যাটাগরি *</label>
              <input
                type="text"
                list="q-categories"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
              <datalist id="q-categories">
                {existingCategories.map((c) => (
                  <option key={c} value={c} />
                ))}
                <option value="কম্পিউটার মৌলিক" />
                <option value="ইন্টারনেট ও নেটওয়ার্কিং" />
                <option value="এমএস অফিস" />
                <option value="ফ্রিল্যান্সিং ধারণা" />
                <option value="ইংরেজি দক্ষতা" />
                <option value="ইংরেজি টাইপিং" />
                <option value="বাংলা টাইপিং" />
              </datalist>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">প্রশ্নের লেখা *</label>
            <textarea
              required
              rows={3}
              maxLength={2000}
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              placeholder="প্রশ্নটি লিখুন..."
              className="w-full border border-slate-300 rounded-lg px-3 py-2"
            />
          </div>

          {type === 'mcq' && (
            <div className="space-y-3 p-4 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={optionA}
                  onChange={(e) => setOptionA(e.target.value)}
                  placeholder="অপশন A (ক) *"
                  className="border border-slate-300 rounded-lg px-3 py-2 bg-white"
                />
                <input
                  type="text"
                  required
                  value={optionB}
                  onChange={(e) => setOptionB(e.target.value)}
                  placeholder="অপশন B (খ) *"
                  className="border border-slate-300 rounded-lg px-3 py-2 bg-white"
                />
                <input
                  type="text"
                  value={optionC}
                  onChange={(e) => setOptionC(e.target.value)}
                  placeholder="অপশন C (গ)"
                  className="border border-slate-300 rounded-lg px-3 py-2 bg-white"
                />
                <input
                  type="text"
                  value={optionD}
                  onChange={(e) => setOptionD(e.target.value)}
                  placeholder="অপশন D (ঘ)"
                  className="border border-slate-300 rounded-lg px-3 py-2 bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">
                  সঠিক উত্তর *
                </label>
                <select
                  value={correctAnswer}
                  onChange={(e) => setCorrectAnswer(e.target.value)}
                  className="w-full sm:w-52 border border-[#15803D] rounded-lg px-3 py-2 bg-white font-semibold"
                >
                  <option value="A">অপশন A (ক)</option>
                  <option value="B">অপশন B (খ)</option>
                  <option value="C">অপশন C (গ)</option>
                  <option value="D">অপশন D (ঘ)</option>
                </select>
              </div>
            </div>
          )}

          {type === 'true_false' && (
            <div>
              <label className="block text-xs font-semibold text-[#14532D] mb-1">সঠিক উত্তর *</label>
              <select
                value={correctAnswer}
                onChange={(e) => setCorrectAnswer(e.target.value)}
                className="w-full sm:w-52 border border-[#15803D] rounded-lg px-3 py-2 bg-white font-semibold"
              >
                <option value="TRUE">সত্য (True)</option>
                <option value="FALSE">মিথ্যা (False)</option>
              </select>
            </div>
          )}

          {type === 'fill_blank' && (
            <div>
              <label className="block text-xs font-semibold text-[#14532D] mb-1">
                সঠিক উত্তর (একাধিক গ্রহণযোগ্য উত্তর `|` দিয়ে আলাদা করুন, যেমন: `.xlsx|xlsx`) *
              </label>
              <input
                type="text"
                required
                value={correctAnswer}
                onChange={(e) => setCorrectAnswer(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
          )}

          {type === 'short_answer' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  মূল্যায়ন পদ্ধতি
                </label>
                <select
                  value={evaluationType}
                  onChange={(e) => setEvaluationType(e.target.value as 'auto' | 'manual')}
                  className="w-full sm:w-64 border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="manual">ম্যানুয়াল (অ্যাডমিন নম্বর দিবেন)</option>
                  <option value="auto">স্বয়ংক্রিয় (Exact match)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  প্রত্যাশিত নমুনা উত্তর
                </label>
                <textarea
                  rows={2}
                  value={expectedAnswer}
                  onChange={(e) => setExpectedAnswer(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
            </div>
          )}

          {(type === 'english_typing' || type === 'bangla_typing') && (
            <div className="space-y-3 p-4 bg-slate-50 border border-slate-200 rounded-lg">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  টাইপ করার নির্ধারিত অনুচ্ছেদ (Text to Type) *
                </label>
                <textarea
                  rows={3}
                  required
                  value={typingText}
                  onChange={(e) => setTypingText(e.target.value)}
                  placeholder={
                    type === 'bangla_typing'
                      ? 'এখানে বাংলা টাইপিং অনুচ্ছেদটি লিখুন...'
                      : 'Enter the exact English passage candidates must type...'
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
                />
              </div>
              <div className="w-48">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ন্যূনতম নির্ভুলতা শর্ত (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={accuracyRequirement}
                  onChange={(e) => setAccuracyRequirement(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white font-mono"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">নম্বর (Marks) *</label>
              <input
                type="number"
                required
                min={0.5}
                max={100}
                step={0.5}
                value={marks}
                onChange={(e) => setMarks(Number(e.target.value))}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                সময়সীমা (সেকেন্ড) *
              </label>
              <input
                type="number"
                required
                min={5}
                max={1800}
                value={timeLimitSec}
                onChange={(e) => setTimeLimitSec(Number(e.target.value))}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">কাঠিন্য</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="easy">সহজ</option>
                <option value="medium">মধ্যম</option>
                <option value="hard">কঠিন</option>
              </select>
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-[#0F294A]"
                />
                সক্রিয় প্রশ্ন
              </label>
            </div>
          </div>

          {/* Class-level difficulty tags matrix */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-slate-800">
                  শ্রেণি অনুযায়ী কাঠিন্য ট্যাগ (কোন শ্রেণির জন্য সহজ / মধ্যম / কঠিন)
                </p>
                <p className="text-[11px] text-slate-500">
                  একই প্রশ্ন SSC শিক্ষার্থীদের জন্য কঠিন এবং Honours শিক্ষার্থীদের জন্য সহজ হতে পারে।
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => applyLevelPreset('ssc_hard')}
                  className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                >
                  SSC কঠিন → Masters সহজ
                </button>
                <button
                  type="button"
                  onClick={() => applyLevelPreset('all_easy')}
                  className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                >
                  সব সহজ
                </button>
                <button
                  type="button"
                  onClick={() => applyLevelPreset('all_medium')}
                  className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                >
                  সব মধ্যম
                </button>
                <button
                  type="button"
                  onClick={() => applyLevelPreset('all_hard')}
                  className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                >
                  সব কঠিন
                </button>
                <button
                  type="button"
                  onClick={() => applyLevelPreset('clear')}
                  className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-500 hover:bg-slate-100"
                >
                  মুছুন
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {QUESTION_CLASS_LEVELS.map((lvl) => (
                <div key={lvl}>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {lvl}
                  </label>
                  <select
                    value={levelDifficultyTags[lvl] || ''}
                    onChange={(e) =>
                      handleSetLevelDiff(lvl, e.target.value as DifficultyLevel | '')
                    }
                    className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                  >
                    <option value="">প্রযোজ্য নয়</option>
                    <option value="easy">সহজ</option>
                    <option value="medium">মধ্যম</option>
                    <option value="hard">কঠিন</option>
                  </select>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
          >
            বাতিল
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] disabled:opacity-60"
          >
            {saving ? 'সংরক্ষণ হচ্ছে...' : initial ? 'হালনাগাদ করুন' : 'প্রশ্ন সংরক্ষণ করুন'}
          </button>
        </div>
      </form>
    </div>
  );
}

function CategoryManagerModal({
  savedCategories,
  questions,
  onSaved,
  onClose,
}: {
  savedCategories: QuestionCategory[];
  questions: QuestionWithKey[];
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const { user, notify } = useApp();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [editingCat, setEditingCat] = useState<QuestionCategory | null>(null);
  const [renameQuestionsToo, setRenameQuestionsToo] = useState(true);
  const [deleteCatTarget, setDeleteCatTarget] = useState<QuestionCategory | null>(null);
  const [busy, setBusy] = useState(false);

  const countByName = useMemo(() => {
    const map = new Map<string, number>();
    questions.forEach((q) => {
      const k = q.category?.trim() || '';
      if (k) map.set(k, (map.get(k) || 0) + 1);
    });
    return map;
  }, [questions]);

  const savedNameSet = useMemo(
    () => new Set(savedCategories.map((c) => c.name.trim().toLowerCase())),
    [savedCategories]
  );

  // Unregistered categories already used on existing questions
  const orphanCategoryNames = useMemo(() => {
    const s = new Set<string>();
    questions.forEach((q) => {
      const k = q.category?.trim();
      if (k && !savedNameSet.has(k.toLowerCase())) s.add(k);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'bn'));
  }, [questions, savedNameSet]);

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const trimmedName = name.trim().slice(0, 120);
    const trimmedDesc = description.trim().slice(0, 300);
    if (!trimmedName) {
      notify('ক্যাটাগরির নাম লিখুন।', 'warning');
      return;
    }

    const duplicate = savedCategories.find(
      (c) =>
        c.name.trim().toLowerCase() === trimmedName.toLowerCase() &&
        c.id !== editingCat?.id
    );
    if (duplicate) {
      notify('এই নামে ইতিমধ্যে একটি ক্যাটাগরি রয়েছে।', 'warning');
      return;
    }

    setBusy(true);
    const actor = user.email || user.uid;
    try {
      if (editingCat) {
        const oldName = editingCat.name.trim();
        const batch = writeBatch(db);
        batch.set(doc(db, 'questionCategories', editingCat.id), {
          id: editingCat.id,
          name: trimmedName,
          description: trimmedDesc,
          createdAt: editingCat.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: editingCat.createdBy || actor,
        });
        if (renameQuestionsToo && oldName !== trimmedName) {
          const affected = questions.filter((q) => q.category?.trim() === oldName);
          affected.slice(0, 450).forEach((q) => {
            batch.update(doc(db, 'questions', q.id), {
              category: trimmedName,
              updatedAt: serverTimestamp(),
            });
          });
        }
        await batch.commit();
        notify('ক্যাটাগরি হালনাগাদ হয়েছে।', 'success');
      } else {
        const id = generateDocId('QCAT');
        await setDoc(doc(db, 'questionCategories', id), {
          id,
          name: trimmedName,
          description: trimmedDesc,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: actor,
        });
        notify('নতুন ক্যাটাগরি যুক্ত হয়েছে।', 'success');
      }
      setName('');
      setDescription('');
      setEditingCat(null);
      await onSaved();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'questionCategories');
    } finally {
      setBusy(false);
    }
  };

  const handleAddStarterCategories = async () => {
    if (!user) return;
    const toAdd = STARTER_QUESTION_CATEGORIES.filter(
      (s) => !savedNameSet.has(s.name.trim().toLowerCase())
    );
    if (toAdd.length === 0) {
      notify('সকল প্রাথমিক ক্যাটাগরি ইতিমধ্যে যুক্ত আছে।', 'info');
      return;
    }
    setBusy(true);
    try {
      const actor = user.email || user.uid;
      const batch = writeBatch(db);
      for (const s of toAdd) {
        const id = generateDocId('QCAT');
        batch.set(doc(db, 'questionCategories', id), {
          id,
          name: s.name.slice(0, 120),
          description: s.description.slice(0, 300),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: actor,
        });
      }
      await batch.commit();
      notify(`${toBnDigits(toAdd.length)}টি স্টার্টার ক্যাটাগরি যুক্ত হয়েছে।`, 'success');
      await onSaved();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'questionCategories');
    } finally {
      setBusy(false);
    }
  };

  const handleAdoptOrphan = async (catName: string) => {
    if (!user) return;
    setBusy(true);
    try {
      const id = generateDocId('QCAT');
      await setDoc(doc(db, 'questionCategories', id), {
        id,
        name: catName.slice(0, 120),
        description: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: user.email || user.uid,
      });
      notify(`"${catName}" সংরক্ষিত ক্যাটাগরিতে যুক্ত হয়েছে।`, 'success');
      await onSaved();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'questionCategories');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCat = async () => {
    if (!deleteCatTarget) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'questionCategories', deleteCatTarget.id));
      notify('ক্যাটাগরিটি তালিকা থেকে মুছে ফেলা হয়েছে (প্রশ্নগুলো অক্ষুণ্ণ থাকবে)।', 'info');
      setDeleteCatTarget(null);
      await onSaved();
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.DELETE,
        `questionCategories/${deleteCatTarget.id}`
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-slate-950/60 overflow-y-auto p-4 flex items-center justify-center"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-6 py-4 bg-[#0F294A] text-white flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-bold">প্রশ্নব্যাংক ক্যাটাগরি ব্যবস্থাপনা</h2>
            <p className="text-xs text-slate-200">
              বিষয়ভিত্তিক ক্যাটাগরি তৈরি, নাম পরিবর্তন ও পরিচালনা করুন
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-white/80 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto flex-1 text-sm">
          {/* Add / Edit Form */}
          <form
            onSubmit={handleSaveCategory}
            className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900">
                {editingCat ? 'ক্যাটাগরি সম্পাদনা' : 'নতুন ক্যাটাগরি তৈরি করুন'}
              </h3>
              {editingCat && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCat(null);
                    setName('');
                    setDescription('');
                  }}
                  className="text-[11px] text-slate-500 hover:underline"
                >
                  নতুন যোগে ফিরুন
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ক্যাটাগরির নাম (যেমন: MS Excel ও ডেটা এন্ট্রি) *"
                className="border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white"
              />
              <input
                type="text"
                maxLength={300}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="সংক্ষিপ্ত বিবরণ (ঐচ্ছিক)"
                className="border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white"
              />
            </div>
            {editingCat && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={renameQuestionsToo}
                  onChange={(e) => setRenameQuestionsToo(e.target.checked)}
                  className="rounded border-slate-300 text-[#0F294A]"
                />
                এই ক্যাটাগরির সকল বিদ্যমান প্রশ্নের ক্যাটাগরি নামও একসাথে পরিবর্তন করুন
              </label>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAddStarterCategories()}
                className="text-xs font-semibold text-[#0F294A] hover:underline disabled:opacity-50"
              >
                + স্টার্টার আইসিটি ক্যাটাগরি (৮টি) যুক্ত করুন
              </button>
              <button
                type="submit"
                disabled={busy || !name.trim()}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] disabled:opacity-50"
              >
                {busy ? 'সংরক্ষণ হচ্ছে...' : editingCat ? 'হালনাগাদ করুন' : 'যুক্ত করুন'}
              </button>
            </div>
          </form>

          {/* Saved Categories List */}
          <div>
            <h3 className="text-xs font-bold text-slate-700 mb-2">
              সংরক্ষিত ক্যাটাগরি ({toBnDigits(savedCategories.length)}টি)
            </h3>
            {savedCategories.length === 0 ? (
              <p className="text-xs text-slate-500 p-4 border border-slate-200 rounded-lg text-center">
                এখনো কোনো ক্যাটাগরি ডাটাবেজে সংরক্ষিত হয়নি। উপরে নতুন ক্যাটাগরি লিখুন অথবা স্টার্টার ক্যাটাগরি যুক্ত করুন।
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                {savedCategories.map((c) => (
                  <li
                    key={c.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        {c.name}{' '}
                        <span className="font-normal text-slate-500 tabular-nums">
                          · {toBnDigits(countByName.get(c.name.trim()) || 0)}টি প্রশ্ন
                        </span>
                      </div>
                      {c.description && (
                        <div className="text-[11px] text-slate-500 truncate">{c.description}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCat(c);
                          setName(c.name);
                          setDescription(c.description || '');
                        }}
                        className="p-1.5 text-slate-500 hover:text-[#0F294A]"
                        title="সম্পাদনা"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteCatTarget(c)}
                        className="p-1.5 text-slate-500 hover:text-[#B91C1C]"
                        title="মুছে ফেলুন"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Existing question categories not yet saved as managed docs */}
          {orphanCategoryNames.length > 0 && (
            <div>
              <h3 className="text-xs font-bold text-slate-700 mb-2">
                বিদ্যমান প্রশ্নে ব্যবহৃত (তালিকায় অসংরক্ষিত) ক্যাটাগরি
              </h3>
              <div className="flex flex-wrap gap-2">
                {orphanCategoryNames.map((o) => (
                  <button
                    key={o}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAdoptOrphan(o)}
                    className="px-2.5 py-1 text-xs rounded-lg border border-dashed border-slate-300 text-slate-700 hover:border-[#0F294A] hover:text-[#0F294A]"
                  >
                    + {o} ({toBnDigits(countByName.get(o) || 0)})
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
          >
            বন্ধ করুন
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteCatTarget)}
        title="ক্যাটাগরি মুছে ফেলুন"
        description={`"${deleteCatTarget?.name}" ক্যাটাগরিটি মুছে ফেলতে চান? এর অধীনে থাকা প্রশ্নগুলো মুছে যাবে না, শুধু ক্যাটাগরি তালিকা থেকে সরবে।`}
        confirmLabel="মুছে ফেলুন"
        variant="danger"
        busy={busy}
        onConfirm={handleDeleteCat}
        onCancel={() => setDeleteCatTarget(null)}
      />
    </div>
  );
}

