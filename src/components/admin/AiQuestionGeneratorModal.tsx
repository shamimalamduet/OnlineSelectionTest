import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Edit3,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { useApp } from '../../context/AppContext';
import { recordAuditLog } from '../../lib/audit';
import { generateDocId, toBnDigits } from '../../lib/utils';
import {
  DIFFICULTY_LABELS,
  QUESTION_CLASS_LEVELS,
  QUESTION_CLASS_SHORT_LABELS,
  QUESTION_TYPE_LABELS,
  type AiGeneratedQuestionDraft,
  type DifficultyLevel,
  type QuestionCategory,
  type QuestionClassLevel,
  type QuestionType,
  type QuestionWithKey,
} from '../../types';

interface AiQuestionGeneratorModalProps {
  existingQuestions: QuestionWithKey[];
  categories: QuestionCategory[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

type WizardStep = 'audit' | 'command' | 'review';

const QUICK_COMMAND_TEMPLATES: Array<{
  title: string;
  command: string;
  category: string;
  types: QuestionType[];
  difficulty: DifficultyLevel | 'mixed';
  count: number;
}> = [
  {
    title: 'MS Excel ও ডেটা এন্ট্রি (১০টি MCQ)',
    command:
      'MS Excel ফর্মুলা (SUM, AVERAGE, IF, VLOOKUP), শর্টকাট কী, সেল ফরম্যাটিং এবং ডেটা এন্ট্রির বাস্তব ধারণা থেকে ১০টি মানসম্মত MCQ প্রশ্ন তৈরি করুন।',
    category: 'MS Excel ও ডেটা এন্ট্রি',
    types: ['mcq'],
    difficulty: 'mixed',
    count: 10,
  },
  {
    title: 'ফ্রিল্যান্সিং মার্কেটপ্লেস (৮টি মিশ্র)',
    command:
      'Fiverr, Upwork, বায়ার কমিউনিকেশন, প্রোফাইল তৈরি, অর্ডার ডেলিভারি ও অনলাইন পেমেন্ট নিরাপত্তা বিষয়ে MCQ ও সত্য/মিথ্যা প্রশ্ন তৈরি করুন।',
    category: 'ফ্রিল্যান্সিং ও মার্কেটপ্লেস',
    types: ['mcq', 'true_false'],
    difficulty: 'mixed',
    count: 8,
  },
  {
    title: 'কম্পিউটার মৌলিক (SSC/HSC উপযোগী)',
    command:
      'SSC ও HSC উত্তীর্ণ শিক্ষার্থীদের জন্য কম্পিউটার হার্ডওয়্যার, সফটওয়্যার, RAM/ROM, ইনপুট-আউটপুট ডিভাইস ও Windows শর্টকাট নিয়ে সহজ ও মধ্যম মানের প্রশ্ন তৈরি করুন।',
    category: 'কম্পিউটার মৌলিক জ্ঞান',
    types: ['mcq', 'fill_blank'],
    difficulty: 'easy',
    count: 8,
  },
  {
    title: 'সাইবার নিরাপত্তা ও ইন্টারনেট (কঠিন সেট)',
    command:
      'ফিশিং, টু-ফ্যাক্টর অথেনটিকেশন, DNS, HTTPS, ক্লাউড স্টোরেজ, ই-মেইল প্রোটোকল ও ব্রাউজার নিরাপত্তা বিষয়ে বিশ্লেষণধর্মী মধ্যম ও কঠিন প্রশ্ন তৈরি করুন।',
    category: 'ইন্টারনেট ও সাইবার নিরাপত্তা',
    types: ['mcq', 'short_answer'],
    difficulty: 'hard',
    count: 6,
  },
  {
    title: 'বাংলা ও ইংরেজি টাইপিং প্যাসেজ',
    command:
      'সরকারি ফ্রিল্যান্সিং প্রশিক্ষণ পরীক্ষার উপযোগী বাস্তবসম্মত ও পরিচ্ছন্ন বাংলা ও ইংরেজি টাইপিং টেস্ট প্যাসেজ তৈরি করুন।',
    category: 'টাইপিং দক্ষতা',
    types: ['english_typing', 'bangla_typing'],
    difficulty: 'medium',
    count: 4,
  },
];

function joinBanglaList(items: string[]): string {
  const clean = items.filter((s) => s.trim().length > 0);
  if (clean.length === 0) return '';
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} ও ${clean[1]}`;
  return `${clean.slice(0, -1).join(', ')} এবং ${clean[clean.length - 1]}`;
}

function getCategoryFocusHint(category: string): string {
  const c = category.toLowerCase();
  if (c.includes('excel') || c.includes('এক্সেল') || c.includes('ডেটা এন্ট্রি')) {
    return ' (যেমন: ফর্মুলা, শর্টকাট, সেল ফরম্যাটিং ও বাস্তব ডেটা এন্ট্রি)';
  }
  if (c.includes('word') || c.includes('ওয়ার্ড') || c.includes('অফিস')) {
    return ' (যেমন: ডকুমেন্ট ফরম্যাটিং, টেবিল, পেজ সেটআপ ও শর্টকাট)';
  }
  if (c.includes('ফ্রিল্যান্সিং') || c.includes('মার্কেটপ্লেস') || c.includes('fiverr') || c.includes('upwork')) {
    return ' (যেমন: মার্কেটপ্লেস নীতিমালা, বায়ার কমিউনিকেশন, প্রোফাইল ও পেমেন্ট নিরাপত্তা)';
  }
  if (c.includes('সাইবার') || c.includes('ইন্টারনেট') || c.includes('নেটওয়ার্ক')) {
    return ' (যেমন: ব্রাউজিং, ই-মেইল, ক্লাউড স্টোরেজ ও অনলাইন নিরাপত্তা)';
  }
  if (c.includes('গ্রাফিক্স') || c.includes('ডিজাইন') || c.includes('ক্যানভা') || c.includes('canva')) {
    return ' (যেমন: কালার থিওরি, ফাইল ফরম্যাট, রেজোলিউশন ও ডিজাইন টুলস)';
  }
  if (c.includes('ওয়েব') || c.includes('html') || c.includes('css') || c.includes('প্রোগ্রামিং')) {
    return ' (যেমন: মৌলিক কোডিং ধারণা, HTML/CSS ও বাস্তব ওয়েব ব্যবহার)';
  }
  if (c.includes('মার্কেটিং') || c.includes('ডিজিটাল') || c.includes('seo')) {
    return ' (যেমন: সোশ্যাল মিডিয়া মার্কেটিং, কনটেন্ট, SEO ও অ্যানালিটিক্স)';
  }
  if (c.includes('টাইপিং') || c.includes('typing')) {
    return ' (সরকারি ফ্রিল্যান্সিং বাছাই পরীক্ষার উপযোগী পরিচ্ছন্ন ও বাস্তবসম্মত অনুচ্ছেদ)';
  }
  if (c.includes('কম্পিউটার') || c.includes('মৌলিক') || c.includes('হার্ডওয়্যার')) {
    return ' (যেমন: হার্ডওয়্যার, সফটওয়্যার, অপারেটিং সিস্টেম ও দৈনন্দিন ব্যবহার)';
  }
  return '';
}

function buildAutoCommand(params: {
  category: string;
  count: number;
  selectedTypes: QuestionType[];
  difficultyMode: DifficultyLevel | 'mixed';
  targetLevels: string[];
  language: 'bn' | 'en' | 'mixed';
  defaultMarks: number;
  defaultTimeLimitSec: number;
  avoidDuplicates: boolean;
  existingCount: number;
}): string {
  const cat = params.category.trim() || 'কম্পিউটার ও ফ্রিল্যান্সিং';
  const focusHint = getCategoryFocusHint(cat);
  const typeNames = params.selectedTypes.map((t) => QUESTION_TYPE_LABELS[t] || t);
  const typesText = typeNames.length > 0 ? joinBanglaList(typeNames) : 'নৈর্ব্যক্তিক (MCQ)';

  const diffText =
    params.difficultyMode === 'mixed'
      ? 'মিশ্র মানের (সহজ, মধ্যম ও কঠিন)'
      : `${DIFFICULTY_LABELS[params.difficultyMode]} মানের`;

  const allLevelsSelected =
    params.targetLevels.length === 0 ||
    params.targetLevels.length === QUESTION_CLASS_LEVELS.length;
  const levelsText = allLevelsSelected
    ? 'সকল শিক্ষাগত যোগ্যতার (SSC, HSC, Honours ও Masters)'
    : `${joinBanglaList(
        params.targetLevels.map(
          (l) => QUESTION_CLASS_SHORT_LABELS[l as QuestionClassLevel] || l,
        ),
      )} শ্রেণির`;

  const langText =
    params.language === 'bn'
      ? 'প্রমিত বাংলা ভাষায় (প্রয়োজনীয় প্রযুক্তিগত শব্দ ইংরেজিতে রেখে)'
      : params.language === 'en'
        ? 'স্পষ্ট ও মানসম্মত ইংরেজি ভাষায়'
        : 'বাংলা ও ইংরেজি মিশ্র ভাষায়';

  const detailNotes: string[] = [];
  if (params.selectedTypes.includes('mcq')) {
    detailNotes.push('MCQ প্রশ্নে ৪টি যুক্তিসঙ্গত বিকল্প ও নির্ভুল সঠিক উত্তর দিন');
  }
  if (params.selectedTypes.includes('short_answer')) {
    detailNotes.push('সংক্ষিপ্ত প্রশ্নের সাথে সংক্ষিপ্ত আদর্শ উত্তর যুক্ত করুন');
  }
  if (
    params.selectedTypes.includes('english_typing') ||
    params.selectedTypes.includes('bangla_typing')
  ) {
    detailNotes.push('টাইপিং টেস্টের জন্য শুদ্ধ বানানসহ বাস্তবসম্মত অনুচ্ছেদ লিখুন');
  }

  const lines: string[] = [
    `"${cat}" ক্যাটাগরি${focusHint} থেকে ${levelsText} আবেদনকারীদের জন্য ${langText} মোট ${toBnDigits(params.count)}টি ${diffText} ${typesText} প্রশ্ন তৈরি করুন।`,
    `প্রতিটি প্রশ্ন বাস্তব কাজভিত্তিক ও স্পষ্ট হতে হবে (ডিফল্ট নম্বর: ${toBnDigits(params.defaultMarks)}, সময়সীমা: ${toBnDigits(params.defaultTimeLimitSec)} সেকেন্ড)।`,
    `প্রতিটি প্রশ্নে শ্রেণিভেদে (SSC, HSC, Honours, Masters) সহজ/মধ্যম/কঠিন কাঠিন্য ট্যাগ ও ১ লাইনের সংক্ষিপ্ত ব্যাখ্যা যুক্ত করুন।`,
  ];

  if (detailNotes.length > 0) {
    lines.push(`${detailNotes.join(' এবং ')}।`);
  }

  if (params.avoidDuplicates && params.existingCount > 0) {
    lines.push('প্রশ্নব্যাংকে ইতিমধ্যে সংরক্ষিত প্রশ্নগুলোর পুনরাবৃত্তি এড়িয়ে সম্পূর্ণ নতুন প্রশ্ন তৈরি করুন।');
  }

  return lines.join(' ').slice(0, 1500);
}

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[?.!,।;:'"()[\]{}\-_`~@#$%^&*+=<>\\/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeWords(text: string): Set<string> {
  const parts = normalizeForMatch(text)
    .split(' ')
    .filter((w) => w.length >= 2);
  return new Set(parts);
}

function checkDuplicateAgainstPool(
  candidateText: string,
  pool: string[],
): { status: 'none' | 'similar' | 'exact'; matched?: string } {
  const normCandidate = normalizeForMatch(candidateText);
  if (!normCandidate) return { status: 'none' };
  const candTokens = tokenizeWords(candidateText);

  let bestScore = 0;
  let bestMatch = '';

  for (const existing of pool) {
    const normEx = normalizeForMatch(existing);
    if (!normEx) continue;
    if (normCandidate === normEx) {
      return { status: 'exact', matched: existing };
    }
    if (
      normCandidate.length >= 24 &&
      normEx.length >= 24 &&
      (normCandidate.includes(normEx) || normEx.includes(normCandidate))
    ) {
      if (0.85 > bestScore) {
        bestScore = 0.85;
        bestMatch = existing;
      }
      continue;
    }
    if (candTokens.size >= 3) {
      const exTokens = tokenizeWords(existing);
      if (exTokens.size < 3) continue;
      let intersection = 0;
      for (const tok of candTokens) {
        if (exTokens.has(tok)) intersection += 1;
      }
      const union = candTokens.size + exTokens.size - intersection;
      const jaccard = union > 0 ? intersection / union : 0;
      if (jaccard > bestScore) {
        bestScore = jaccard;
        bestMatch = existing;
      }
    }
  }

  if (bestScore >= 0.85) return { status: 'exact', matched: bestMatch };
  if (bestScore >= 0.56) return { status: 'similar', matched: bestMatch };
  return { status: 'none' };
}

function diffTextColor(d: DifficultyLevel): string {
  if (d === 'easy') return 'text-[#15803D]';
  if (d === 'hard') return 'text-[#B91C1C]';
  return 'text-[#B45309]';
}

export function AiQuestionGeneratorModal({
  existingQuestions,
  categories,
  onClose,
  onSaved,
}: AiQuestionGeneratorModalProps) {
  const { user, adminAuthToken, firebaseAdminReady, notify } = useApp();

  const allCategoryNames = useMemo(() => {
    const set = new Set<string>();
    categories.forEach((c) => {
      if (c.name.trim()) set.add(c.name.trim());
    });
    existingQuestions.forEach((q) => {
      if (q.category?.trim()) set.add(q.category.trim());
    });
    if (set.size === 0) {
      set.add('কম্পিউটার মৌলিক জ্ঞান');
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'bn'));
  }, [categories, existingQuestions]);

  const savedCategoryNameSet = useMemo(
    () => new Set(categories.map((c) => c.name.trim().toLowerCase())),
    [categories],
  );

  // Step state (Starts at 'audit' so admin ALWAYS checks existing bank first!)
  const [step, setStep] = useState<WizardStep>('audit');

  // Step 1: Audit / Pre-generation Bank Check
  const [auditSearch, setAuditSearch] = useState('');
  const [auditCategory, setAuditCategory] = useState<string>('all');
  const [auditDifficulty, setAuditDifficulty] = useState<string>('all');
  const [avoidDuplicates, setAvoidDuplicates] = useState(true);

  // Step 2: AI Command & Settings
  const initialCategory = allCategoryNames[0] || 'কম্পিউটার মৌলিক জ্ঞান';
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory);
  const [useCustomCategory, setUseCustomCategory] = useState(false);
  const [customCategoryName, setCustomCategoryName] = useState('');
  const [saveNewCategoryToDb, setSaveNewCategoryToDb] = useState(true);
  const [selectedTypes, setSelectedTypes] = useState<QuestionType[]>(['mcq']);
  const [count, setCount] = useState(8);
  const [difficultyMode, setDifficultyMode] = useState<DifficultyLevel | 'mixed'>('mixed');
  const [targetLevels, setTargetLevels] = useState<string[]>([...QUESTION_CLASS_LEVELS]);
  const [language, setLanguage] = useState<'bn' | 'en' | 'mixed'>('bn');
  const [defaultMarks, setDefaultMarks] = useState(1);
  const [defaultTimeLimitSec, setDefaultTimeLimitSec] = useState(45);
  const [isCommandAutoSynced, setIsCommandAutoSynced] = useState(true);
  const [command, setCommand] = useState<string>(() =>
    buildAutoCommand({
      category: initialCategory,
      count: 8,
      selectedTypes: ['mcq'],
      difficultyMode: 'mixed',
      targetLevels: [...QUESTION_CLASS_LEVELS],
      language: 'bn',
      defaultMarks: 1,
      defaultTimeLimitSec: 45,
      avoidDuplicates: true,
      existingCount: existingQuestions.length,
    }),
  );
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState('');
  const [genElapsedSec, setGenElapsedSec] = useState(0);
  const [genStatusText, setGenStatusText] = useState('প্রশ্ন তৈরি হচ্ছে...');
  const abortControllerRef = useRef<AbortController | null>(null);
  const userCancelledRef = useRef(false);

  useEffect(() => {
    return () => {
      userCancelledRef.current = true;
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!generating) {
      setGenElapsedSec(0);
      return;
    }
    setGenElapsedSec(0);
    const timer = window.setInterval(() => {
      setGenElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [generating]);

  // Step 3: Generated Drafts Review
  const [drafts, setDrafts] = useState<AiGeneratedQuestionDraft[]>([]);
  const [expandedEditId, setExpandedEditId] = useState<string | null>(null);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'selected' | 'flagged'>('all');
  const [checkedSentCount, setCheckedSentCount] = useState(0);
  const [saving, setSaving] = useState(false);

  // Bank statistics for Step 1
  const bankStats = useMemo(() => {
    const byCategory = new Map<
      string,
      { total: number; easy: number; medium: number; hard: number }
    >();
    allCategoryNames.forEach((name) => {
      byCategory.set(name, { total: 0, easy: 0, medium: 0, hard: 0 });
    });

    let easy = 0;
    let medium = 0;
    let hard = 0;
    const byLevel: Record<string, { easy: number; medium: number; hard: number; total: number }> =
      {};
    QUESTION_CLASS_LEVELS.forEach((lvl) => {
      byLevel[lvl] = { easy: 0, medium: 0, hard: 0, total: 0 };
    });

    for (const q of existingQuestions) {
      if (q.difficulty === 'easy') easy += 1;
      else if (q.difficulty === 'hard') hard += 1;
      else medium += 1;

      const cat = q.category?.trim() || 'অন্যান্য';
      const entry = byCategory.get(cat) || { total: 0, easy: 0, medium: 0, hard: 0 };
      entry.total += 1;
      entry[q.difficulty] += 1;
      byCategory.set(cat, entry);

      if (q.levelDifficultyTags) {
        for (const lvl of QUESTION_CLASS_LEVELS) {
          const ld = q.levelDifficultyTags[lvl];
          if (ld === 'easy' || ld === 'medium' || ld === 'hard') {
            byLevel[lvl].total += 1;
            byLevel[lvl][ld] += 1;
          }
        }
      }
    }

    return {
      total: existingQuestions.length,
      easy,
      medium,
      hard,
      byCategory: Array.from(byCategory.entries()).sort((a, b) => b[1].total - a[1].total),
      byLevel,
    };
  }, [existingQuestions, allCategoryNames]);

  const filteredExisting = useMemo(() => {
    const s = auditSearch.trim().toLowerCase();
    return existingQuestions.filter((q) => {
      if (auditCategory !== 'all' && q.category !== auditCategory) return false;
      if (auditDifficulty !== 'all' && q.difficulty !== auditDifficulty) return false;
      if (s) {
        const hay = `${q.questionText} ${q.category} ${q.optionA || ''} ${q.optionB || ''} ${q.optionC || ''} ${q.optionD || ''}`.toLowerCase();
        if (!hay.includes(s)) return false;
      }
      return true;
    });
  }, [existingQuestions, auditCategory, auditDifficulty, auditSearch]);

  const effectiveCategory = useCustomCategory
    ? customCategoryName.trim()
    : selectedCategory.trim();

  // Prioritize existing questions from the chosen category first (capped at 80) when sending to AI
  const prioritizedExistingSamples = useMemo(() => {
    if (!avoidDuplicates || existingQuestions.length === 0) return [];
    const targetLower = effectiveCategory.toLowerCase();
    const sameCat: string[] = [];
    const otherCat: string[] = [];
    for (const q of existingQuestions) {
      const txt = q.questionText.replace(/\s+/g, ' ').trim().slice(0, 140);
      if (!txt) continue;
      if (targetLower && q.category?.trim().toLowerCase() === targetLower) {
        sameCat.push(txt);
      } else {
        otherCat.push(txt);
      }
    }
    return [...sameCat, ...otherCat].slice(0, 80);
  }, [avoidDuplicates, existingQuestions, effectiveCategory]);

  const toggleType = (t: QuestionType) => {
    setSelectedTypes((prev) => {
      if (prev.includes(t)) {
        if (prev.length === 1) return prev; // Keep at least 1
        return prev.filter((x) => x !== t);
      }
      return [...prev, t];
    });
  };

  const toggleTargetLevel = (lvl: string) => {
    setTargetLevels((prev) =>
      prev.includes(lvl) ? prev.filter((x) => x !== lvl) : [...prev, lvl],
    );
  };

  const autoGeneratedCommand = useMemo(
    () =>
      buildAutoCommand({
        category: effectiveCategory || initialCategory,
        count,
        selectedTypes,
        difficultyMode,
        targetLevels,
        language,
        defaultMarks,
        defaultTimeLimitSec,
        avoidDuplicates,
        existingCount: existingQuestions.length,
      }),
    [
      effectiveCategory,
      initialCategory,
      count,
      selectedTypes,
      difficultyMode,
      targetLevels,
      language,
      defaultMarks,
      defaultTimeLimitSec,
      avoidDuplicates,
      existingQuestions.length,
    ],
  );

  // Keep the command textarea synced with selected filters until the admin manually edits it
  useEffect(() => {
    if (isCommandAutoSynced) {
      setCommand(autoGeneratedCommand);
    }
  }, [isCommandAutoSynced, autoGeneratedCommand]);

  const handleRegenerateAutoCommand = () => {
    setCommand(autoGeneratedCommand);
    setIsCommandAutoSynced(true);
  };

  const applyTemplate = (tpl: (typeof QUICK_COMMAND_TEMPLATES)[number]) => {
    setIsCommandAutoSynced(false);
    setCommand(tpl.command);
    if (allCategoryNames.includes(tpl.category)) {
      setUseCustomCategory(false);
      setSelectedCategory(tpl.category);
    } else {
      setUseCustomCategory(true);
      setCustomCategoryName(tpl.category);
    }
    setSelectedTypes(tpl.types);
    setDifficultyMode(tpl.difficulty);
    setCount(tpl.count);
  };

  const handleProceedFromAudit = () => {
    if (auditCategory !== 'all') {
      setUseCustomCategory(false);
      setSelectedCategory(auditCategory);
    }
    setStep('command');
  };

  const handleCancelGenerate = () => {
    userCancelledRef.current = true;
    abortControllerRef.current?.abort();
  };

  const handleGenerate = async () => {
    setGenError('');
    if (!adminAuthToken && !user) {
      setGenError('পুনরায় অ্যাডমিন হিসেবে লগইন করুন।');
      return;
    }
    if (command.trim().length < 3) {
      setGenError('অনুগ্রহ করে এআই-এর জন্য অন্তত একটি স্পষ্ট কমান্ড/নির্দেশনা লিখুন।');
      return;
    }
    if (!effectiveCategory) {
      setGenError('অনুগ্রহ করে একটি ক্যাটাগরি নির্বাচন করুন বা নতুন নাম লিখুন।');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setGenError('আপনার ডিভাইসে ইন্টারনেট সংযোগ বিচ্ছিন্ন। সংযোগ চালু করে আবার চেষ্টা করুন।');
      return;
    }

    type AiPayload = {
      error?: string;
      questions?: Array<Omit<AiGeneratedQuestionDraft, 'tempId' | 'selected'>>;
      checkedExistingCount?: number;
    };
    type AttemptOutcome =
      | { ok: true; data: AiPayload }
      | { ok: false; error: string; transient: boolean };

    const mapHttpError = (status: number, serverMsg?: string): AttemptOutcome => {
      if (status === 401) {
        return {
          ok: false,
          transient: false,
          error: serverMsg || 'অ্যাডমিন সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে পুনরায় লগইন করুন।',
        };
      }
      if (status === 403) {
        return {
          ok: false,
          transient: false,
          error: serverMsg || 'এই কার্যক্রম পরিচালনার অনুমতি নেই।',
        };
      }
      if (status === 413) {
        return {
          ok: false,
          transient: false,
          error: 'পাঠানো তথ্যের আকার অনেক বড় হয়ে গেছে। কমান্ড সংক্ষিপ্ত করে আবার চেষ্টা করুন।',
        };
      }
      if (status === 429) {
        return {
          ok: false,
          transient: false,
          error: serverMsg || 'অতিরিক্ত অনুরোধ পাঠানো হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
        };
      }
      if ([408, 502, 503, 504].includes(status)) {
        return {
          ok: false,
          transient: true,
          error:
            serverMsg ||
            `সার্ভার থেকে উত্তর আসতে বেশি সময় লাগছে (HTTP ${status})। একসাথে ৫–৮টি প্রশ্ন দিয়ে আবার চেষ্টা করুন।`,
        };
      }
      return {
        ok: false,
        transient: status >= 500,
        error: serverMsg || `এআই প্রশ্ন তৈরি করতে ব্যর্থ হয়েছে (HTTP ${status})। আবার চেষ্টা করুন।`,
      };
    };

    const runSingleAttempt = async (
      bearerToken: string,
      requestBody: string,
      signal: AbortSignal,
    ): Promise<AttemptOutcome> => {
      const res = await fetch('/api/ai/generate-questions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
          Authorization: `Bearer ${bearerToken}`,
        },
        body: requestBody,
        signal,
      });

      const contentType = (res.headers.get('content-type') || '').toLowerCase();

      if (res.ok && contentType.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let finalOutcome: AttemptOutcome | null = null;

        const processBlock = (block: string) => {
          const dataLines = block
            .split('\n')
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trim());
          if (dataLines.length === 0) return;
          const rawJson = dataLines.join('\n');
          if (!rawJson) return;
          try {
            const evt = JSON.parse(rawJson) as {
              type?: string;
              attempt?: number;
              retrying?: boolean;
              status?: number;
              error?: string;
              questions?: Array<Omit<AiGeneratedQuestionDraft, 'tempId' | 'selected'>>;
              checkedExistingCount?: number;
            };
            if (evt.type === 'progress') {
              if (evt.retrying || (typeof evt.attempt === 'number' && evt.attempt > 1)) {
                setGenStatusText('এআই সার্ভারে পুনঃচেষ্টা চলছে...');
              }
            } else if (evt.type === 'result') {
              finalOutcome = {
                ok: true,
                data: {
                  questions: evt.questions,
                  checkedExistingCount: evt.checkedExistingCount,
                },
              };
            } else if (evt.type === 'error') {
              finalOutcome = mapHttpError(evt.status ?? 502, evt.error);
            }
          } catch {
            // Ignore malformed heartbeat chunk
          }
        };

        try {
          while (!finalOutcome) {
            const { value, done } = await reader.read();
            if (value) {
              buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, '\n');
              let sepIdx = buffer.indexOf('\n\n');
              while (sepIdx !== -1) {
                const block = buffer.slice(0, sepIdx);
                buffer = buffer.slice(sepIdx + 2);
                processBlock(block);
                if (finalOutcome) break;
                sepIdx = buffer.indexOf('\n\n');
              }
            }
            if (done) {
              buffer += decoder.decode().replace(/\r\n/g, '\n');
              if (!finalOutcome && buffer.trim()) {
                processBlock(buffer);
              }
              break;
            }
          }
        } finally {
          reader.releaseLock();
        }

        if (finalOutcome) return finalOutcome;
        return {
          ok: false,
          transient: true,
          error:
            'প্রশ্ন তৈরির মাঝপথে সার্ভার সংযোগ বিচ্ছিন্ন হয়েছে। একসাথে ৫–৮টি প্রশ্ন দিয়ে আবার চেষ্টা করুন।',
        };
      }

      const rawText = await res.text();
      let parsed: AiPayload | null = null;
      if (rawText.trim()) {
        try {
          parsed = JSON.parse(rawText) as AiPayload;
        } catch {
          parsed = null;
        }
      }

      if (!res.ok) {
        return mapHttpError(res.status, parsed?.error);
      }

      if (!parsed) {
        return {
          ok: false,
          transient: true,
          error:
            'সার্ভার থেকে অপ্রত্যাশিত উত্তর এসেছে (সম্ভবত টাইমআউট)। একসাথে ৫–৮টি প্রশ্ন দিয়ে আবার চেষ্টা করুন।',
        };
      }

      return { ok: true, data: parsed };
    };

    userCancelledRef.current = false;
    setGenerating(true);
    setGenStatusText('প্রশ্ন তৈরি হচ্ছে...');

    let timeoutId: number | null = null;
    try {
      const bearerToken = adminAuthToken || (user ? await user.getIdToken() : '');
      if (!bearerToken) {
        setGenError('অ্যাডমিন সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।');
        return;
      }

      const samples = prioritizedExistingSamples;
      const requestBody = JSON.stringify({
        command: command.trim(),
        category: effectiveCategory,
        questionTypes: selectedTypes,
        count,
        difficulty: difficultyMode,
        targetLevels,
        language,
        defaultMarks,
        defaultTimeLimitSec,
        existingQuestions: samples,
        avoidDuplicates,
      });

      let outcome: AttemptOutcome | null = null;

      for (let attempt = 1; attempt <= 2; attempt += 1) {
        if (attempt === 2) {
          setGenStatusText('সংযোগ পুনঃচেষ্টা করা হচ্ছে...');
          await new Promise((resolve) => window.setTimeout(resolve, 1500));
          if (userCancelledRef.current) return;
        }

        const controller = new AbortController();
        abortControllerRef.current = controller;
        let didTimeout = false;
        timeoutId = window.setTimeout(() => {
          didTimeout = true;
          controller.abort();
        }, 120_000);

        try {
          outcome = await runSingleAttempt(bearerToken, requestBody, controller.signal);
        } catch (err: unknown) {
          if (userCancelledRef.current) {
            return;
          }
          const isAbort =
            didTimeout ||
            (typeof err === 'object' &&
              err !== null &&
              'name' in err &&
              (err as { name?: unknown }).name === 'AbortError');
          if (isAbort) {
            outcome = {
              ok: false,
              transient: false,
              error:
                'প্রশ্ন তৈরি করতে নির্ধারিত সময়ের বেশি লেগেছে (টাইমআউট)। অনুগ্রহ করে একসাথে ৫–৮টি প্রশ্ন দিয়ে আবার চেষ্টা করুন।',
            };
          } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            outcome = {
              ok: false,
              transient: false,
              error: 'আপনার ডিভাইসে ইন্টারনেট সংযোগ বিচ্ছিন্ন। সংযোগ চালু করে আবার চেষ্টা করুন।',
            };
          } else {
            outcome = {
              ok: false,
              transient: true,
              error:
                'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে বা সাময়িক নেটওয়ার্ক সমস্যা হয়েছে। কয়েক সেকেন্ড পর অথবা একসাথে ৫–৮টি প্রশ্ন দিয়ে আবার চেষ্টা করুন।',
            };
          }
        } finally {
          if (timeoutId !== null) {
            window.clearTimeout(timeoutId);
            timeoutId = null;
          }
        }

        if (outcome.ok || !outcome.transient || attempt === 2 || userCancelledRef.current) {
          break;
        }
      }

      if (userCancelledRef.current) {
        setGenError('প্রশ্ন তৈরি বাতিল করা হয়েছে।');
        return;
      }

      if (!outcome || !outcome.ok) {
        setGenError(outcome?.error || 'এআই প্রশ্ন তৈরি করতে ব্যর্থ হয়েছে।');
        return;
      }

      const data = outcome.data;
      const rawList = Array.isArray(data.questions) ? data.questions : [];
      if (rawList.length === 0) {
        setGenError('কোনো প্রশ্ন পাওয়া যায়নি। কমান্ড পরিবর্তন করে আবার চেষ্টা করুন।');
        return;
      }

      const existingPool = existingQuestions.map((q) => q.questionText);
      const seenBatchPool: string[] = [];

      const builtDrafts: AiGeneratedQuestionDraft[] = rawList.map((item, idx) => {
        const dupExisting = checkDuplicateAgainstPool(item.questionText, existingPool);
        const dupBatch =
          dupExisting.status === 'none'
            ? checkDuplicateAgainstPool(item.questionText, seenBatchPool)
            : { status: 'none' as const };
        seenBatchPool.push(item.questionText);

        const finalStatus =
          dupExisting.status !== 'none' ? dupExisting.status : dupBatch.status;
        const matchedText =
          dupExisting.status !== 'none'
            ? dupExisting.matched
            : dupBatch.matched
              ? `(এই সেটেই পুনরাবৃত্তি) ${dupBatch.matched}`
              : undefined;

        return {
          ...item,
          category: item.category?.trim() || effectiveCategory,
          tempId: `ai_${Date.now()}_${idx}`,
          selected: finalStatus !== 'exact',
          duplicateStatus: finalStatus,
          similarToText: matchedText,
        };
      });

      setDrafts(builtDrafts);
      setCheckedSentCount(data.checkedExistingCount ?? samples.length);
      setExpandedEditId(null);
      setReviewFilter('all');
      setStep('review');
      notify(`${toBnDigits(builtDrafts.length)}টি প্রশ্ন তৈরি হয়েছে — যাচাই করে টিক দিন।`, 'success');
    } finally {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      abortControllerRef.current = null;
      setGenerating(false);
    }
  };

  const updateDraft = (tempId: string, patch: Partial<AiGeneratedQuestionDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.tempId === tempId ? { ...d, ...patch } : d)));
  };

  const updateDraftLevelTag = (
    tempId: string,
    lvl: QuestionClassLevel,
    val: DifficultyLevel | '',
  ) => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.tempId !== tempId) return d;
        const nextTags = { ...d.levelDifficultyTags };
        if (val === '') {
          delete nextTags[lvl];
        } else {
          nextTags[lvl] = val;
        }
        const nextLevels = QUESTION_CLASS_LEVELS.filter((l) => Boolean(nextTags[l]));
        return {
          ...d,
          levelDifficultyTags: nextTags,
          targetLevels: nextLevels,
        };
      }),
    );
  };

  const applyDraftPreset = (
    tempId: string,
    preset: 'ssc_hard' | 'all_easy' | 'all_medium' | 'all_hard',
  ) => {
    const map: Record<string, DifficultyLevel> =
      preset === 'ssc_hard'
        ? {
            'SSC / সমমান': 'hard',
            'HSC / সমমান': 'medium',
            'Honours / স্নাতক': 'easy',
            'Masters / স্নাতকোত্তর': 'easy',
          }
        : preset === 'all_easy'
          ? {
              'SSC / সমমান': 'easy',
              'HSC / সমমান': 'easy',
              'Honours / স্নাতক': 'easy',
              'Masters / স্নাতকোত্তর': 'easy',
            }
          : preset === 'all_hard'
            ? {
                'SSC / সমমান': 'hard',
                'HSC / সমমান': 'hard',
                'Honours / স্নাতক': 'hard',
                'Masters / স্নাতকোত্তর': 'hard',
              }
            : {
                'SSC / সমমান': 'medium',
                'HSC / সমমান': 'medium',
                'Honours / স্নাতক': 'medium',
                'Masters / স্নাতকোত্তর': 'medium',
              };
    updateDraft(tempId, {
      levelDifficultyTags: map,
      targetLevels: [...QUESTION_CLASS_LEVELS],
    });
  };

  const removeDraft = (tempId: string) => {
    setDrafts((prev) => prev.filter((d) => d.tempId !== tempId));
    if (expandedEditId === tempId) setExpandedEditId(null);
  };

  const selectedDrafts = useMemo(() => drafts.filter((d) => d.selected), [drafts]);
  const flaggedCount = useMemo(
    () => drafts.filter((d) => d.duplicateStatus && d.duplicateStatus !== 'none').length,
    [drafts],
  );
  const exactDupCount = useMemo(
    () => drafts.filter((d) => d.duplicateStatus === 'exact').length,
    [drafts],
  );

  const visibleDrafts = useMemo(() => {
    if (reviewFilter === 'selected') return drafts.filter((d) => d.selected);
    if (reviewFilter === 'flagged') {
      return drafts.filter((d) => d.duplicateStatus && d.duplicateStatus !== 'none');
    }
    return drafts;
  }, [drafts, reviewFilter]);

  const handleSaveSelected = async () => {
    if (!user || !firebaseAdminReady) {
      notify(
        'প্রশ্নব্যাংকে স্থায়ী সংরক্ষণের জন্য প্রথমে Firebase Console-এ Email/Password ডাটাবেস সংযোগ সক্রিয় করে পুনরায় লগইন করুন।',
        'warning'
      );
      return;
    }
    if (selectedDrafts.length === 0) {
      notify('সংরক্ষণের জন্য অন্তত ১টি প্রশ্নে টিক চিহ্ন দিন।', 'warning');
      return;
    }

    // Validate MCQ options before write
    for (const d of selectedDrafts) {
      if (!d.questionText.trim()) {
        notify('নির্বাচিত কোনো একটি প্রশ্নের লেখা খালি রয়েছে।', 'error');
        return;
      }
      if (d.type === 'mcq' && (!d.optionA.trim() || !d.optionB.trim())) {
        notify('MCQ প্রশ্নে অন্তত অপশন A ও B থাকতে হবে।', 'error');
        return;
      }
      if (
        (d.type === 'english_typing' || d.type === 'bangla_typing') &&
        !d.typingText.trim()
      ) {
        notify('টাইপিং প্রশ্নের অনুচ্ছেদ (Typing Text) খালি থাকতে পারবে না।', 'error');
        return;
      }
    }

    setSaving(true);
    try {
      const batch = writeBatch(db);
      const actor = user.email || user.uid;
      const newCategoriesToCreate = new Set<string>();

      for (const d of selectedDrafts) {
        const qId = generateDocId('QAI');
        const catName = d.category.trim() || effectiveCategory || 'সাধারণ';
        if (saveNewCategoryToDb && !savedCategoryNameSet.has(catName.toLowerCase())) {
          newCategoriesToCreate.add(catName);
        }

        const evalType: 'auto' | 'manual' =
          d.type === 'mcq' || d.type === 'true_false' || d.type === 'fill_blank'
            ? 'auto'
            : 'manual';

        const cleanLevelTags: Record<string, DifficultyLevel> = {};
        for (const lvl of QUESTION_CLASS_LEVELS) {
          const val = d.levelDifficultyTags?.[lvl];
          if (val === 'easy' || val === 'medium' || val === 'hard') {
            cleanLevelTags[lvl] = val;
          }
        }
        const cleanTargetLevels =
          d.targetLevels && d.targetLevels.length > 0
            ? d.targetLevels.slice(0, 10)
            : Object.keys(cleanLevelTags);

        batch.set(doc(db, 'questions', qId), {
          questionText: d.questionText.trim().slice(0, 2000),
          type: d.type,
          optionA: d.type === 'mcq' ? d.optionA.trim().slice(0, 500) : '',
          optionB: d.type === 'mcq' ? d.optionB.trim().slice(0, 500) : '',
          optionC: d.type === 'mcq' ? d.optionC.trim().slice(0, 500) : '',
          optionD: d.type === 'mcq' ? d.optionD.trim().slice(0, 500) : '',
          marks: Math.max(0.5, Math.min(100, Number(d.marks) || 1)),
          timeLimitSec: Math.max(5, Math.min(1800, Math.round(Number(d.timeLimitSec) || 45))),
          difficulty: d.difficulty,
          category: catName.slice(0, 120),
          language: d.language,
          targetLevels: cleanTargetLevels,
          levelDifficultyTags: cleanLevelTags,
          typingText:
            d.type === 'english_typing' || d.type === 'bangla_typing'
              ? d.typingText.trim().slice(0, 3000)
              : '',
          accuracyRequirement:
            d.type === 'english_typing' || d.type === 'bangla_typing'
              ? Math.max(0, Math.min(100, Math.round(Number(d.accuracyRequirement) || 85)))
              : 0,
          evaluationType: evalType,
          enabled: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: actor,
        });

        batch.set(doc(db, 'questionKeys', qId), {
          questionId: qId,
          correctAnswer:
            d.type === 'mcq' || d.type === 'true_false' || d.type === 'fill_blank'
              ? d.correctAnswer.trim().slice(0, 1000)
              : '',
          expectedAnswer: d.type === 'short_answer' ? d.expectedAnswer.trim().slice(0, 3000) : '',
          updatedAt: serverTimestamp(),
          updatedBy: actor,
        });
      }

      for (const newCat of newCategoriesToCreate) {
        const catId = generateDocId('QCAT');
        batch.set(doc(db, 'questionCategories', catId), {
          id: catId,
          name: newCat.slice(0, 120),
          description: 'এআই প্রশ্ন তৈরি মডিউল থেকে যুক্ত',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: actor,
        });
      }

      await batch.commit();

      await recordAuditLog({
        action: 'AI_ADD_QUESTIONS',
        targetType: 'questions',
        targetId: effectiveCategory || 'batch',
        reason: `এআই মডিউল থেকে ${selectedDrafts.length}টি প্রশ্ন যাচাইপূর্বক প্রশ্নব্যাংকে যুক্ত`,
        metadata: JSON.stringify({
          generated: drafts.length,
          saved: selectedDrafts.length,
          category: effectiveCategory,
          newCategoriesCreated: Array.from(newCategoriesToCreate),
        }),
      });

      notify(
        `সফলভাবে ${toBnDigits(selectedDrafts.length)}টি প্রশ্ন প্রশ্নব্যাংকে সংরক্ষিত হয়েছে।`,
        'success',
      );
      await onSaved();
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'questions');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-[#0F294A] text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold leading-tight truncate">
                এআই প্রশ্ন তৈরি ও যাচাই মডিউল
              </h3>
              <p className="text-xs text-slate-200 truncate">
                আগে বিদ্যমান প্রশ্নব্যাংক যাচাই করুন · কমান্ড দিয়ে প্রশ্ন বানান · টিক দিয়ে সংরক্ষণ করুন
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10"
            aria-label="বন্ধ করুন"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3-Step Tab Rail */}
        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2 shrink-0 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setStep('audit')}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg transition-colors ${
              step === 'audit'
                ? 'bg-[#0F294A] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            <span className="font-mono">১.</span> বিদ্যমান ব্যাংক যাচাই ({toBnDigits(bankStats.total)})
          </button>
          <span className="text-slate-300">→</span>
          <button
            type="button"
            onClick={() => setStep('command')}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg transition-colors ${
              step === 'command'
                ? 'bg-[#0F294A] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            <span className="font-mono">২.</span> এআই কমান্ড ও সেটিংস
          </button>
          <span className="text-slate-300">→</span>
          <button
            type="button"
            disabled={drafts.length === 0}
            onClick={() => drafts.length > 0 && setStep('review')}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
              step === 'review'
                ? 'bg-[#0F294A] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            <span className="font-mono">৩.</span> যাচাই ও টিক দিয়ে সংরক্ষণ
            {drafts.length > 0 && (
              <span className="font-mono">({toBnDigits(selectedDrafts.length)}/{toBnDigits(drafts.length)})</span>
            )}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* ==================== STEP 1: BANK AUDIT ==================== */}
          {step === 'audit' && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Database className="w-4 h-4 text-[#0F294A]" />
                    প্রশ্ন তৈরির পূর্বে আপনার প্রশ্নব্যাংক যাচাই করুন
                  </h4>
                  <p className="text-xs text-slate-600 mt-1">
                    কোন ক্যাটাগরিতে কতটি সহজ, মধ্যম ও কঠিন প্রশ্ন ইতিমধ্যে আছে তা দেখে নিন এবং সার্চ করে মিলিয়ে নিন।
                  </p>
                </div>
                <div className="flex items-center gap-5 text-xs tabular-nums">
                  <div>
                    <div className="text-slate-500">মোট প্রশ্ন</div>
                    <div className="text-lg font-bold text-slate-900">
                      {toBnDigits(bankStats.total)}
                    </div>
                  </div>
                  <div className="h-8 w-px bg-slate-200" />
                  <div>
                    <div className="text-[#15803D] font-medium">সহজ</div>
                    <div className="text-lg font-bold text-[#15803D]">
                      {toBnDigits(bankStats.easy)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#B45309] font-medium">মধ্যম</div>
                    <div className="text-lg font-bold text-[#B45309]">
                      {toBnDigits(bankStats.medium)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#B91C1C] font-medium">কঠিন</div>
                    <div className="text-lg font-bold text-[#B91C1C]">
                      {toBnDigits(bankStats.hard)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Category Breakdown Grid */}
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  ক্যাটাগরি অনুযায়ী বর্তমান অবস্থা (ক্লিক করে ফিল্টার করুন):
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setAuditCategory('all')}
                    className={`text-left p-3 rounded-lg border transition-colors ${
                      auditCategory === 'all'
                        ? 'border-[#0F294A] bg-slate-50 ring-1 ring-[#0F294A]'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">সকল ক্যাটাগরি</div>
                    <div className="text-[11px] text-slate-600 mt-1 tabular-nums">
                      মোট {toBnDigits(bankStats.total)}টি প্রশ্ন
                    </div>
                  </button>
                  {bankStats.byCategory.map(([catName, st]) => (
                    <button
                      key={catName}
                      type="button"
                      onClick={() => setAuditCategory(catName)}
                      className={`text-left p-3 rounded-lg border transition-colors ${
                        auditCategory === catName
                          ? 'border-[#0F294A] bg-slate-50 ring-1 ring-[#0F294A]'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900 truncate" title={catName}>
                        {catName}
                      </div>
                      <div className="text-[11px] text-slate-600 mt-1 tabular-nums">
                        {toBnDigits(st.total)}টি ·{' '}
                        <span className="text-[#15803D]">স {toBnDigits(st.easy)}</span> ·{' '}
                        <span className="text-[#B45309]">ম {toBnDigits(st.medium)}</span> ·{' '}
                        <span className="text-[#B91C1C]">ক {toBnDigits(st.hard)}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Class-level summary bar */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  শ্রেণি অনুযায়ী কাঠিন্য ট্যাগকৃত প্রশ্ন:
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                  {QUESTION_CLASS_LEVELS.map((lvl) => {
                    const ls = bankStats.byLevel[lvl];
                    return (
                      <div key={lvl}>
                        <div className="font-semibold text-slate-800">{lvl}</div>
                        <div className="text-[11px] text-slate-600 mt-0.5">
                          {ls.total === 0 ? (
                            <span className="text-slate-400">এখনো ট্যাগ নেই</span>
                          ) : (
                            <>
                              <span className="text-[#15803D]">সহজ {toBnDigits(ls.easy)}</span> ·{' '}
                              <span className="text-[#B45309]">মধ্যম {toBnDigits(ls.medium)}</span> ·{' '}
                              <span className="text-[#B91C1C]">কঠিন {toBnDigits(ls.hard)}</span>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Search existing questions */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="বিদ্যমান প্রশ্ন সার্চ করুন (যেমন: Excel, Fiverr, RAM, HTTP)..."
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                    />
                  </div>
                  <select
                    value={auditDifficulty}
                    onChange={(e) => setAuditDifficulty(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="all">সকল কাঠিন্য</option>
                    <option value="easy">সহজ</option>
                    <option value="medium">মধ্যম</option>
                    <option value="hard">কঠিন</option>
                  </select>
                </div>

                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
                    <span>
                      প্রদর্শিত বিদ্যমান প্রশ্ন: <strong className="text-slate-900">{toBnDigits(filteredExisting.length)}</strong>টি
                    </span>
                    {auditCategory !== 'all' && (
                      <span className="font-medium text-[#0F294A]">ক্যাটাগরি: {auditCategory}</span>
                    )}
                  </div>
                  {filteredExisting.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      এই ফিল্টারে কোনো বিদ্যমান প্রশ্ন পাওয়া যায়নি। নতুন প্রশ্ন তৈরি করতে পরের ধাপে যান।
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
                      {filteredExisting.slice(0, 100).map((q, i) => (
                        <li key={q.id} className="px-3.5 py-2.5 text-xs hover:bg-slate-50/70">
                          <div className="flex items-start justify-between gap-3">
                            <p className="text-slate-800 font-medium leading-relaxed">
                              <span className="text-slate-400 font-mono mr-1.5">
                                {toBnDigits(i + 1)}.
                              </span>
                              {q.questionText}
                            </p>
                            <span
                              className={`shrink-0 font-semibold ${diffTextColor(q.difficulty)}`}
                            >
                              {DIFFICULTY_LABELS[q.difficulty]}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-1 pl-5">
                            {QUESTION_TYPE_LABELS[q.type]} · {q.category} · নম্বর{' '}
                            {toBnDigits(q.marks)}
                            {q.levelDifficultyTags &&
                              Object.keys(q.levelDifficultyTags).length > 0 && (
                                <>
                                  {' · '}
                                  {QUESTION_CLASS_LEVELS.filter(
                                    (l) => q.levelDifficultyTags?.[l],
                                  )
                                    .map(
                                      (l) =>
                                        `${QUESTION_CLASS_SHORT_LABELS[l]}: ${
                                          DIFFICULTY_LABELS[q.levelDifficultyTags![l]]
                                        }`,
                                    )
                                    .join(' / ')}
                                </>
                              )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={avoidDuplicates}
                    onChange={(e) => setAvoidDuplicates(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#0F294A]"
                  />
                  <span>
                    <strong className="text-slate-900">
                      বিদ্যমান প্রশ্নব্যাংক এআই-কে দেখিয়ে ডুপ্লিকেট এড়িয়ে চলুন (প্রস্তাবিত)
                    </strong>
                    <span className="block text-[11px] text-slate-500 mt-0.5">
                      প্রশ্ন তৈরির সময় সর্বোচ্চ ৮০টি বিদ্যমান প্রশ্ন এআই-কে রেফারেন্স হিসেবে পাঠানো হবে এবং তৈরি শেষে স্বয়ংক্রিয়ভাবে মিল (similarity) যাচাই করা হবে।
                    </span>
                  </span>
                </label>
              </div>
            </>
          )}

          {/* ==================== STEP 2: AI COMMAND ==================== */}
          {step === 'command' && (
            <>
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  দ্রুত কমান্ড টেমপ্লেট (ক্লিক করে ব্যবহার বা পরিবর্তন করুন):
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {QUICK_COMMAND_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.title}
                      type="button"
                      onClick={() => applyTemplate(tpl)}
                      className="text-left px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-slate-100 hover:border-[#0F294A]/40 transition-colors"
                    >
                      <div className="text-xs font-bold text-[#0F294A]">{tpl.title}</div>
                      <div className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                        {tpl.command}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Category */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">ক্যাটাগরি *</label>
                    <button
                      type="button"
                      onClick={() => setUseCustomCategory((v) => !v)}
                      className="text-[11px] font-semibold text-[#0F294A] hover:underline"
                    >
                      {useCustomCategory ? 'বিদ্যমান তালিকা থেকে বাছুন' : '+ নতুন ক্যাটাগরি লিখুন'}
                    </button>
                  </div>
                  {useCustomCategory ? (
                    <div className="space-y-1.5">
                      <input
                        type="text"
                        value={customCategoryName}
                        onChange={(e) => setCustomCategoryName(e.target.value)}
                        placeholder="নতুন ক্যাটাগরির নাম লিখুন..."
                        maxLength={120}
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                      />
                      <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={saveNewCategoryToDb}
                          onChange={(e) => setSaveNewCategoryToDb(e.target.checked)}
                          className="rounded border-slate-300 text-[#0F294A]"
                        />
                        সংরক্ষণের সময় এই নতুন ক্যাটাগরিটি ডাটাবেজে যুক্ত করুন
                      </label>
                    </div>
                  ) : (
                    <select
                      value={selectedCategory}
                      onChange={(e) => setSelectedCategory(e.target.value)}
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                    >
                      {allCategoryNames.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Count & Overall Difficulty */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-2">
                      প্রশ্নের সংখ্যা (১–২০)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={count}
                      onChange={(e) =>
                        setCount(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
                      }
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-2">
                      সামগ্রিক কাঠিন্য
                    </label>
                    <select
                      value={difficultyMode}
                      onChange={(e) =>
                        setDifficultyMode(e.target.value as DifficultyLevel | 'mixed')
                      }
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                    >
                      <option value="mixed">মিশ্র (সহজ + মধ্যম + কঠিন)</option>
                      <option value="easy">সহজ</option>
                      <option value="medium">মধ্যম</option>
                      <option value="hard">কঠিন</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Question Types */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-2">
                  প্রশ্নের ধরন (একাধিক নির্বাচন করা যাবে) *
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => {
                    const active = selectedTypes.includes(t);
                    return (
                      <label
                        key={t}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                          active
                            ? 'border-[#0F294A] bg-slate-50 text-slate-900 font-semibold'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() => toggleType(t)}
                          className="rounded border-slate-300 text-[#0F294A]"
                        />
                        <span>{QUESTION_TYPE_LABELS[t]}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Target Class Levels */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  লক্ষ্য শ্রেণি / শিক্ষাগত যোগ্যতা (এআই প্রতিটি প্রশ্নে শ্রেণি অনুযায়ী সহজ/মধ্যম/কঠিন ট্যাগ করবে)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
                  {QUESTION_CLASS_LEVELS.map((lvl) => {
                    const checked = targetLevels.includes(lvl);
                    return (
                      <label
                        key={lvl}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                          checked
                            ? 'border-[#0F294A] bg-slate-50 text-slate-900 font-semibold'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTargetLevel(lvl)}
                          className="rounded border-slate-300 text-[#0F294A]"
                        />
                        <span>{lvl}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Language, Default Marks, Time */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">ভাষা</label>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as 'bn' | 'en' | 'mixed')}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="bn">বাংলা (প্রযুক্তিগত শব্দ ইংরেজি)</option>
                    <option value="en">ইংরেজি</option>
                    <option value="mixed">মিশ্র (বাংলা ও ইংরেজি)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    ডিফল্ট নম্বর
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    max={100}
                    step={0.5}
                    value={defaultMarks}
                    onChange={(e) => setDefaultMarks(Math.max(0.5, Number(e.target.value) || 1))}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    ডিফল্ট সময়সীমা (সেকেন্ড)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={1800}
                    value={defaultTimeLimitSec}
                    onChange={(e) =>
                      setDefaultTimeLimitSec(Math.max(10, Number(e.target.value) || 45))
                    }
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              {/* Auto-generated & freely editable AI command box */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="ai-command-textarea"
                    className="text-xs font-bold text-slate-800"
                  >
                    এআই কমান্ড / নির্দেশনা লিখুন *
                    <span className="ml-2 font-normal text-[11px] text-slate-500">
                      ·{' '}
                      {isCommandAutoSynced
                        ? 'উপরের সিলেকশন অনুযায়ী স্বয়ংক্রিয়ভাবে আপডেট হচ্ছে (ইচ্ছামতো যোগ/বিয়োগ করতে পারবেন)'
                        : 'কাস্টম সম্পাদিত (আপনার পরিবর্তন সংরক্ষিত আছে)'}
                    </span>
                  </label>
                  <div className="flex items-center gap-2.5 text-[11px]">
                    {!isCommandAutoSynced && (
                      <button
                        type="button"
                        onClick={handleRegenerateAutoCommand}
                        className="inline-flex items-center gap-1 font-semibold text-[#0F294A] hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" />
                        সিলেকশন থেকে পুনরায় তৈরি করুন
                      </button>
                    )}
                    {command.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsCommandAutoSynced(false);
                          setCommand('');
                        }}
                        className="font-medium text-slate-500 hover:text-red-700 hover:underline"
                      >
                        মুছুন
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  id="ai-command-textarea"
                  rows={4}
                  maxLength={1500}
                  value={command}
                  onChange={(e) => {
                    setIsCommandAutoSynced(false);
                    setCommand(e.target.value);
                  }}
                  placeholder="যেমন: MS Word ও Google Docs এর ফরম্যাটিং, টেবিল, মেইল মার্জ ও শেয়ারিং বিষয়ে ১০টি MCQ প্রশ্ন তৈরি করুন..."
                  className="w-full border border-slate-300 bg-white rounded-lg px-3.5 py-2.5 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 mt-1.5">
                  <span>
                    {avoidDuplicates && existingQuestions.length > 0
                      ? `ডুপ্লিকেট সুরক্ষা চালু: ${toBnDigits(prioritizedExistingSamples.length)}টি বিদ্যমান প্রশ্ন যাচাই হবে।`
                      : 'ডুপ্লিকেট সুরক্ষা: শুধু তৈরি শেষে স্থানীয় মিল যাচাই হবে।'}
                  </span>
                  <span className="font-mono tabular-nums">{toBnDigits(command.length)} / ১৫০০</span>
                </div>
              </div>

              {genError && (
                <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{genError}</span>
                </div>
              )}

              {generating && (
                <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700 flex items-center gap-3">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0F294A] shrink-0" />
                  <span>
                    এআই প্রশ্ন তৈরি ও বিদ্যমান প্রশ্নব্যাংকের সাথে মিল যাচাই করছে... অনুগ্রহ করে কয়েক সেকেন্ড অপেক্ষা করুন।
                  </span>
                </div>
              )}
            </>
          )}

          {/* ==================== STEP 3: REVIEW & CHECK TO SAVE ==================== */}
          {step === 'review' && (
            <>
              {/* Toolbar */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-700 tabular-nums space-y-0.5">
                  <div>
                    মোট তৈরি: <strong className="text-slate-900">{toBnDigits(drafts.length)}</strong>টি ·{' '}
                    নির্বাচিত:{' '}
                    <strong className="text-[#15803D]">{toBnDigits(selectedDrafts.length)}</strong>টি ·{' '}
                    পূর্ব-যাচাইকৃত ব্যাংক প্রশ্ন:{' '}
                    <strong className="text-slate-900">{toBnDigits(checkedSentCount)}</strong>টি
                  </div>
                  {flaggedCount > 0 && (
                    <div className="text-[#B45309] font-medium">
                      সতর্কতা: {toBnDigits(flaggedCount)}টি প্রশ্নের সাথে বিদ্যমান প্রশ্নের মিল পাওয়া গেছে
                      {exactDupCount > 0
                        ? ` (${toBnDigits(exactDupCount)}টি হুবহু মিল স্বয়ংক্রিয়ভাবে আনচেক করা হয়েছে)`
                        : ''}
                      ।
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setDrafts((prev) => prev.map((d) => ({ ...d, selected: true })))}
                    className="px-2.5 py-1.5 rounded-md bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-medium"
                  >
                    সব টিক দিন
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDrafts((prev) =>
                        prev.map((d) => ({ ...d, selected: d.duplicateStatus === 'none' })),
                      )
                    }
                    className="px-2.5 py-1.5 rounded-md bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-medium"
                  >
                    শুধু নতুনগুলো
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrafts((prev) => prev.map((d) => ({ ...d, selected: false })))}
                    className="px-2.5 py-1.5 rounded-md bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-medium"
                  >
                    সব বাতিল
                  </button>
                  <select
                    value={reviewFilter}
                    onChange={(e) =>
                      setReviewFilter(e.target.value as 'all' | 'selected' | 'flagged')
                    }
                    className="px-2.5 py-1.5 rounded-md bg-white border border-slate-300 text-slate-700"
                  >
                    <option value="all">সব দেখুন ({toBnDigits(drafts.length)})</option>
                    <option value="selected">
                      নির্বাচিত ({toBnDigits(selectedDrafts.length)})
                    </option>
                    <option value="flagged">সদৃশ/ডুপ্লিকেট ({toBnDigits(flaggedCount)})</option>
                  </select>
                </div>
              </div>

              {/* Draft Cards */}
              {visibleDrafts.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 border border-slate-200 rounded-lg">
                  এই ফিল্টারে কোনো প্রশ্ন নেই।
                </div>
              ) : (
                <div className="space-y-3">
                  {visibleDrafts.map((d, idx) => {
                    const isEditing = expandedEditId === d.tempId;
                    return (
                      <div
                        key={d.tempId}
                        className={`rounded-lg border transition-colors ${
                          d.selected
                            ? 'border-[#0F294A]/40 bg-white'
                            : 'border-slate-200 bg-slate-50/60 opacity-80'
                        }`}
                      >
                        <div className="p-4 flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={d.selected}
                            onChange={(e) =>
                              updateDraft(d.tempId, { selected: e.target.checked })
                            }
                            aria-label={`প্রশ্ন ${idx + 1} নির্বাচন করুন`}
                            className="mt-1 h-4 w-4 rounded border-slate-400 text-[#0F294A] cursor-pointer shrink-0"
                          />
                          <div className="flex-1 min-w-0 space-y-2">
                            {/* Duplicate Warning */}
                            {d.duplicateStatus === 'exact' && (
                              <div className="px-3 py-1.5 rounded bg-red-50 border border-red-200 text-[11px] text-red-800 flex items-start gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>
                                  <strong>সম্ভাব্য ডুপ্লিকেট (হুবহু মিল):</strong>{' '}
                                  {d.similarToText}
                                </span>
                              </div>
                            )}
                            {d.duplicateStatus === 'similar' && (
                              <div className="px-3 py-1.5 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>
                                  <strong>আংশিক মিল পাওয়া গেছে:</strong> {d.similarToText}
                                </span>
                              </div>
                            )}

                            {/* Top Metadata (Clean unboxed · separated) */}
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                              <div className="tabular-nums">
                                <span className="font-mono font-bold text-slate-700">
                                  #{toBnDigits(idx + 1)}
                                </span>{' '}
                                · {QUESTION_TYPE_LABELS[d.type]} · {d.category} ·{' '}
                                <span className={`font-semibold ${diffTextColor(d.difficulty)}`}>
                                  {DIFFICULTY_LABELS[d.difficulty]}
                                </span>{' '}
                                · নম্বর {toBnDigits(d.marks)} · সময়{' '}
                                {toBnDigits(d.timeLimitSec)} সে. ·{' '}
                                {d.language === 'bn' ? 'বাংলা' : 'ইংরেজি'}
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedEditId(isEditing ? null : d.tempId)
                                  }
                                  className="inline-flex items-center gap-1 text-[#0F294A] font-semibold hover:underline"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  {isEditing ? 'সম্পাদনা বন্ধ' : 'সম্পাদনা'}
                                  {isEditing ? (
                                    <ChevronUp className="w-3 h-3" />
                                  ) : (
                                    <ChevronDown className="w-3 h-3" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeDraft(d.tempId)}
                                  className="text-slate-400 hover:text-red-600 p-0.5"
                                  title="তালিকা থেকে সরান"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {/* Question Preview */}
                            <p className="text-sm font-semibold text-slate-900 leading-relaxed">
                              {d.questionText}
                            </p>

                            {d.type === 'mcq' && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                                {(['A', 'B', 'C', 'D'] as const).map((opt) => {
                                  const text =
                                    opt === 'A'
                                      ? d.optionA
                                      : opt === 'B'
                                        ? d.optionB
                                        : opt === 'C'
                                          ? d.optionC
                                          : d.optionD;
                                  if (!text) return null;
                                  const isRight = d.correctAnswer === opt;
                                  return (
                                    <div
                                      key={opt}
                                      className={`px-2.5 py-1.5 rounded border flex items-center gap-2 ${
                                        isRight
                                          ? 'border-emerald-300 bg-emerald-50/70 text-emerald-950 font-semibold'
                                          : 'border-slate-200 text-slate-700'
                                      }`}
                                    >
                                      <span className="font-mono text-[11px]">{opt}.</span>
                                      <span className="flex-1">{text}</span>
                                      {isRight && (
                                        <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {d.type === 'true_false' && (
                              <div className="text-xs text-emerald-800 font-semibold">
                                সঠিক উত্তর:{' '}
                                {d.correctAnswer === 'FALSE' ? 'মিথ্যা (FALSE)' : 'সত্য (TRUE)'}
                              </div>
                            )}

                            {d.type === 'fill_blank' && (
                              <div className="text-xs text-emerald-800 font-semibold">
                                সঠিক উত্তর: {d.correctAnswer || '—'}
                              </div>
                            )}

                            {d.type === 'short_answer' && (
                              <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded px-3 py-2">
                                <span className="font-semibold text-slate-900">
                                  নমুনা উত্তর:{' '}
                                </span>
                                {d.expectedAnswer || '—'}
                              </div>
                            )}

                            {(d.type === 'english_typing' || d.type === 'bangla_typing') && (
                              <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded px-3 py-2 font-mono">
                                <div className="text-[11px] font-sans font-semibold text-slate-600 mb-1">
                                  টাইপিং অনুচ্ছেদ (সর্বনিম্ন নির্ভুলতা:{' '}
                                  {toBnDigits(d.accuracyRequirement)}%):
                                </div>
                                {d.typingText}
                              </div>
                            )}

                            {/* Quick Class-Level Difficulty Row */}
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] pt-1 border-t border-slate-100">
                              <span className="font-semibold text-slate-600">
                                শ্রেণি অনুযায়ী কাঠিন্য:
                              </span>
                              {QUESTION_CLASS_LEVELS.map((lvl) => {
                                const tag = d.levelDifficultyTags?.[lvl];
                                return (
                                  <span key={lvl} className="text-slate-700">
                                    {QUESTION_CLASS_SHORT_LABELS[lvl]}:{' '}
                                    {tag ? (
                                      <strong className={diffTextColor(tag)}>
                                        {DIFFICULTY_LABELS[tag]}
                                      </strong>
                                    ) : (
                                      <span className="text-slate-400">নয়</span>
                                    )}
                                  </span>
                                );
                              })}
                            </div>

                            {d.rationale && (
                              <div className="text-[11px] text-slate-500">
                                <span className="font-semibold text-slate-600">
                                  যাচাই ব্যাখ্যা (শুধু অ্যাডমিন):
                                </span>{' '}
                                {d.rationale}
                              </div>
                            )}

                            {/* Inline Editor */}
                            {isEditing && (
                              <div className="mt-3 pt-3 border-t border-slate-200 space-y-3 bg-slate-50 p-3.5 rounded-lg text-xs">
                                <div>
                                  <label className="block font-semibold text-slate-700 mb-1">
                                    প্রশ্ন
                                  </label>
                                  <textarea
                                    rows={2}
                                    value={d.questionText}
                                    onChange={(e) =>
                                      updateDraft(d.tempId, { questionText: e.target.value })
                                    }
                                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white text-sm"
                                  />
                                </div>

                                {d.type === 'mcq' && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <div>
                                      <label className="block font-semibold text-slate-700 mb-0.5">
                                        অপশন A
                                      </label>
                                      <input
                                        type="text"
                                        value={d.optionA}
                                        onChange={(e) =>
                                          updateDraft(d.tempId, { optionA: e.target.value })
                                        }
                                        className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                                      />
                                    </div>
                                    <div>
                                      <label className="block font-semibold text-slate-700 mb-0.5">
                                        অপশন B
                                      </label>
                                      <input
                                        type="text"
                                        value={d.optionB}
                                        onChange={(e) =>
                                          updateDraft(d.tempId, { optionB: e.target.value })
                                        }
                                        className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                                      />
                                    </div>
                                    <div>
                                      <label className="block font-semibold text-slate-700 mb-0.5">
                                        অপশন C
                                      </label>
                                      <input
                                        type="text"
                                        value={d.optionC}
                                        onChange={(e) =>
                                          updateDraft(d.tempId, { optionC: e.target.value })
                                        }
                                        className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                                      />
                                    </div>
                                    <div>
                                      <label className="block font-semibold text-slate-700 mb-0.5">
                                        অপশন D
                                      </label>
                                      <input
                                        type="text"
                                        value={d.optionD}
                                        onChange={(e) =>
                                          updateDraft(d.tempId, { optionD: e.target.value })
                                        }
                                        className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                                      />
                                    </div>
                                    <div>
                                      <label className="block font-semibold text-slate-700 mb-0.5">
                                        সঠিক উত্তর
                                      </label>
                                      <select
                                        value={d.correctAnswer}
                                        onChange={(e) =>
                                          updateDraft(d.tempId, { correctAnswer: e.target.value })
                                        }
                                        className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                                      >
                                        <option value="A">A</option>
                                        <option value="B">B</option>
                                        <option value="C">C</option>
                                        <option value="D">D</option>
                                      </select>
                                    </div>
                                  </div>
                                )}

                                {d.type === 'true_false' && (
                                  <div className="max-w-xs">
                                    <label className="block font-semibold text-slate-700 mb-0.5">
                                      সঠিক উত্তর
                                    </label>
                                    <select
                                      value={d.correctAnswer}
                                      onChange={(e) =>
                                        updateDraft(d.tempId, { correctAnswer: e.target.value })
                                      }
                                      className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                                    >
                                      <option value="TRUE">সত্য (TRUE)</option>
                                      <option value="FALSE">মিথ্যা (FALSE)</option>
                                    </select>
                                  </div>
                                )}

                                {d.type === 'fill_blank' && (
                                  <div>
                                    <label className="block font-semibold text-slate-700 mb-0.5">
                                      সঠিক উত্তর
                                    </label>
                                    <input
                                      type="text"
                                      value={d.correctAnswer}
                                      onChange={(e) =>
                                        updateDraft(d.tempId, { correctAnswer: e.target.value })
                                      }
                                      className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                                    />
                                  </div>
                                )}

                                {d.type === 'short_answer' && (
                                  <div>
                                    <label className="block font-semibold text-slate-700 mb-0.5">
                                      নমুনা উত্তর / মূল্যায়ন নির্দেশিকা
                                    </label>
                                    <textarea
                                      rows={2}
                                      value={d.expectedAnswer}
                                      onChange={(e) =>
                                        updateDraft(d.tempId, { expectedAnswer: e.target.value })
                                      }
                                      className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                                    />
                                  </div>
                                )}

                                {(d.type === 'english_typing' || d.type === 'bangla_typing') && (
                                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                                    <div className="sm:col-span-3">
                                      <label className="block font-semibold text-slate-700 mb-0.5">
                                        টাইপিং অনুচ্ছেদ
                                      </label>
                                      <textarea
                                        rows={2}
                                        value={d.typingText}
                                        onChange={(e) =>
                                          updateDraft(d.tempId, { typingText: e.target.value })
                                        }
                                        className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                                      />
                                    </div>
                                    <div>
                                      <label className="block font-semibold text-slate-700 mb-0.5">
                                        নির্ভুলতা (%)
                                      </label>
                                      <input
                                        type="number"
                                        min={50}
                                        max={100}
                                        value={d.accuracyRequirement}
                                        onChange={(e) =>
                                          updateDraft(d.tempId, {
                                            accuracyRequirement: Number(e.target.value) || 85,
                                          })
                                        }
                                        className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-mono"
                                      />
                                    </div>
                                  </div>
                                )}

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                  <div>
                                    <label className="block font-semibold text-slate-700 mb-0.5">
                                      ক্যাটাগরি
                                    </label>
                                    <input
                                      type="text"
                                      value={d.category}
                                      onChange={(e) =>
                                        updateDraft(d.tempId, { category: e.target.value })
                                      }
                                      className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                                    />
                                  </div>
                                  <div>
                                    <label className="block font-semibold text-slate-700 mb-0.5">
                                      সামগ্রিক কাঠিন্য
                                    </label>
                                    <select
                                      value={d.difficulty}
                                      onChange={(e) =>
                                        updateDraft(d.tempId, {
                                          difficulty: e.target.value as DifficultyLevel,
                                        })
                                      }
                                      className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                                    >
                                      <option value="easy">সহজ</option>
                                      <option value="medium">মধ্যম</option>
                                      <option value="hard">কঠিন</option>
                                    </select>
                                  </div>
                                  <div>
                                    <label className="block font-semibold text-slate-700 mb-0.5">
                                      নম্বর
                                    </label>
                                    <input
                                      type="number"
                                      min={0.5}
                                      max={100}
                                      step={0.5}
                                      value={d.marks}
                                      onChange={(e) =>
                                        updateDraft(d.tempId, { marks: Number(e.target.value) })
                                      }
                                      className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-mono"
                                    />
                                  </div>
                                  <div>
                                    <label className="block font-semibold text-slate-700 mb-0.5">
                                      সময় (সেকেন্ড)
                                    </label>
                                    <input
                                      type="number"
                                      min={5}
                                      max={1800}
                                      value={d.timeLimitSec}
                                      onChange={(e) =>
                                        updateDraft(d.tempId, {
                                          timeLimitSec: Number(e.target.value),
                                        })
                                      }
                                      className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-mono"
                                    />
                                  </div>
                                </div>

                                {/* Class-level Difficulty Matrix Editor */}
                                <div className="pt-2 border-t border-slate-200">
                                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                                    <span className="font-semibold text-slate-800">
                                      কোন শ্রেণির জন্য কাঠিন্য কেমন (ট্যাগ):
                                    </span>
                                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                                      <button
                                        type="button"
                                        onClick={() => applyDraftPreset(d.tempId, 'ssc_hard')}
                                        className="px-2 py-0.5 rounded bg-white border border-slate-300 hover:bg-slate-100"
                                      >
                                        SSC কঠিন → Masters সহজ
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => applyDraftPreset(d.tempId, 'all_easy')}
                                        className="px-2 py-0.5 rounded bg-white border border-slate-300 hover:bg-slate-100"
                                      >
                                        সব সহজ
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => applyDraftPreset(d.tempId, 'all_medium')}
                                        className="px-2 py-0.5 rounded bg-white border border-slate-300 hover:bg-slate-100"
                                      >
                                        সব মধ্যম
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => applyDraftPreset(d.tempId, 'all_hard')}
                                        className="px-2 py-0.5 rounded bg-white border border-slate-300 hover:bg-slate-100"
                                      >
                                        সব কঠিন
                                      </button>
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                    {QUESTION_CLASS_LEVELS.map((lvl) => (
                                      <div key={lvl}>
                                        <label className="block text-[11px] text-slate-600 mb-0.5">
                                          {lvl}
                                        </label>
                                        <select
                                          value={d.levelDifficultyTags?.[lvl] || ''}
                                          onChange={(e) =>
                                            updateDraftLevelTag(
                                              d.tempId,
                                              lvl,
                                              e.target.value as DifficultyLevel | '',
                                            )
                                          }
                                          className="w-full border border-slate-300 rounded px-2 py-1 bg-white"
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
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {step === 'audit' && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                বন্ধ করুন
              </button>
              <button
                type="button"
                onClick={handleProceedFromAudit}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66]"
              >
                যাচাই সম্পন্ন — কমান্ড দিন
                <ArrowRight className="w-4 h-4" />
              </button>
            </>
          )}

          {step === 'command' && (
            <>
              <button
                type="button"
                disabled={generating}
                onClick={() => setStep('audit')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50"
              >
                <ArrowLeft className="w-4 h-4" />
                ব্যাংক যাচাইয়ে ফিরুন
              </button>
              <div className="flex items-center gap-2">
                {generating && (
                  <button
                    type="button"
                    onClick={handleCancelGenerate}
                    className="px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                  >
                    বাতিল
                  </button>
                )}
                <button
                  type="button"
                  disabled={generating || command.trim().length < 3 || !effectiveCategory}
                  onClick={() => void handleGenerate()}
                  className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] disabled:opacity-60 tabular-nums"
                >
                  {generating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {genStatusText} ({toBnDigits(genElapsedSec)} সে.)
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      এআই দিয়ে {toBnDigits(count)}টি প্রশ্ন তৈরি করুন
                    </>
                  )}
                </button>
              </div>
            </>
          )}

          {step === 'review' && (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => setStep('command')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50"
              >
                <RotateCcw className="w-4 h-4" />
                আবার কমান্ড দিন
              </button>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={saving || selectedDrafts.length === 0}
                  onClick={() => void handleSaveSelected()}
                  className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-[#15803D] rounded-lg hover:bg-[#166534] disabled:opacity-50"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      সংরক্ষণ হচ্ছে...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      নির্বাচিত ({toBnDigits(selectedDrafts.length)})টি প্রশ্নব্যাংকে যুক্ত করুন
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
