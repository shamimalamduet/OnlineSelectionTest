import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { useApp } from '../../context/AppContext';
import { recordAuditLog } from '../../lib/audit';
import {
  downloadSampleQuestionTemplate,
  parseUploadedSpreadsheet,
  type ParsedSpreadsheet,
} from '../../lib/excel';
import { generateDocId, normalizeCompareText, toBnDigits, toEnDigits } from '../../lib/utils';
import {
  DIFFICULTY_LABELS,
  QUESTION_TYPE_LABELS,
  type DifficultyLevel,
  type QuestionType,
  type QuestionWithKey,
} from '../../types';

interface ExcelQuestionImportModalProps {
  existingQuestions: QuestionWithKey[];
  onImported: () => Promise<void> | void;
  onClose: () => void;
}

type MappingField =
  | 'questionText'
  | 'type'
  | 'optionA'
  | 'optionB'
  | 'optionC'
  | 'optionD'
  | 'correctAnswer'
  | 'expectedAnswer'
  | 'marks'
  | 'timeLimitSec'
  | 'difficulty'
  | 'category'
  | 'typingText'
  | 'accuracyRequirement';

type ColumnMapping = Record<MappingField, number>; // -1 means not mapped
type AnswerFormatMode = 'auto' | 'letter' | 'text_match' | 'raw';

const EMPTY_MAPPING: ColumnMapping = {
  questionText: -1,
  type: -1,
  optionA: -1,
  optionB: -1,
  optionC: -1,
  optionD: -1,
  correctAnswer: -1,
  expectedAnswer: -1,
  marks: -1,
  timeLimitSec: -1,
  difficulty: -1,
  category: -1,
  typingText: -1,
  accuracyRequirement: -1,
};

function colIndexToLetter(idx: number): string {
  let n = idx + 1;
  let s = '';
  while (n > 0) {
    const mod = (n - 1) % 26;
    s = String.fromCharCode(65 + mod) + s;
    n = Math.floor((n - mod) / 26);
  }
  return s;
}

function autoDetectMapping(headers: string[]): ColumnMapping {
  const m: ColumnMapping = { ...EMPTY_MAPPING };
  const norm = headers.map((h) => h.toLowerCase().trim());

  const findCol = (patterns: RegExp[]): number => {
    for (const pat of patterns) {
      const idx = norm.findIndex((h) => pat.test(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  m.questionText = findCol([/^question(\s*text)?$/, /প্রশ্ন/, /^q$/, /stem/, /title/]);
  m.type = findCol([/question\s*type/, /^type$/, /ধরন/, /প্রকার/]);
  m.optionA = findCol([/option\s*a/, /অপশন\s*(a|ক|১)/, /^a$/, /^ক$/, /choice\s*1/, /^opt\s*a$/]);
  m.optionB = findCol([/option\s*b/, /অপশন\s*(b|খ|২)/, /^b$/, /^খ$/, /choice\s*2/, /^opt\s*b$/]);
  m.optionC = findCol([/option\s*c/, /অপশন\s*(c|গ|৩)/, /^c$/, /^গ$/, /choice\s*3/, /^opt\s*c$/]);
  m.optionD = findCol([/option\s*d/, /অপশন\s*(d|ঘ|৪)/, /^d$/, /^ঘ$/, /choice\s*4/, /^opt\s*d$/]);
  m.correctAnswer = findCol([
    /correct\s*ans/,
    /সঠিক\s*উত্তর/,
    /^answer$/,
    /^ans$/,
    /উত্তর/,
    /^key$/,
    /right\s*ans/,
  ]);
  m.expectedAnswer = findCol([/expected/, /প্রত্যাশিত/, /sample\s*ans/, /model\s*ans/]);
  m.marks = findCol([/^marks?$/, /নম্বর/, /মান/, /score/, /points?/]);
  m.timeLimitSec = findCol([/time(\s*limit)?/, /সময়/, /সেকেন্ড/, /duration/, /sec/]);
  m.difficulty = findCol([/diff/, /কাঠিন্য/, /মানদণ্ড/, /level/]);
  m.category = findCol([/cat/, /ক্যাটাগরি/, /বিষয়/, /subject/, /topic/]);
  m.typingText = findCol([/typing\s*text/, /টাইপিং/, /passage/, /অনুচ্ছেদ/]);
  m.accuracyRequirement = findCol([/accuracy/, /নির্ভুলতা/]);

  return m;
}

function parseQuestionType(raw: string, fallback: QuestionType): QuestionType {
  const s = raw.toLowerCase().trim();
  if (!s) return fallback;
  if (s === 'mcq' || s.includes('multiple') || s.includes('বহুনির্বাচনী') || s.includes('নৈর্ব্যক্তিক')) {
    return 'mcq';
  }
  if (s.includes('true') || s.includes('false') || s.includes('সত্য') || s.includes('মিথ্যা') || s === 'tf') {
    return 'true_false';
  }
  if (s.includes('fill') || s.includes('blank') || s.includes('শূন্যস্থান')) {
    return 'fill_blank';
  }
  if (s.includes('english') && s.includes('typ')) return 'english_typing';
  if ((s.includes('bangla') || s.includes('bengali') || s.includes('বাংলা')) && s.includes('typ')) {
    return 'bangla_typing';
  }
  if (s.includes('short') || s.includes('written') || s.includes('লিখিত') || s.includes('সংক্ষিপ্ত')) {
    return 'short_answer';
  }
  return fallback;
}

function parseDifficulty(raw: string, fallback: DifficultyLevel): DifficultyLevel {
  const s = raw.toLowerCase().trim();
  if (!s) return fallback;
  if (s === 'easy' || s.includes('সহজ')) return 'easy';
  if (s === 'hard' || s.includes('কঠিন')) return 'hard';
  if (s === 'medium' || s.includes('মাঝারি') || s.includes('মধ্যম')) return 'medium';
  return fallback;
}

function resolveMcqAnswer(
  rawAns: string,
  options: { A: string; B: string; C: string; D: string },
  mode: AnswerFormatMode
): string {
  const trimmed = rawAns.trim();
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  const letterMap: Record<string, 'A' | 'B' | 'C' | 'D'> = {
    a: 'A',
    '(a)': 'A',
    'a.': 'A',
    'option a': 'A',
    'ক': 'A',
    '(ক)': 'A',
    'ক.': 'A',
    '1': 'A',
    '১': 'A',
    b: 'B',
    '(b)': 'B',
    'b.': 'B',
    'option b': 'B',
    'খ': 'B',
    '(খ)': 'B',
    'খ.': 'B',
    '2': 'B',
    '২': 'B',
    c: 'C',
    '(c)': 'C',
    'c.': 'C',
    'option c': 'C',
    'গ': 'C',
    '(গ)': 'C',
    'গ.': 'C',
    '3': 'C',
    '৩': 'C',
    d: 'D',
    '(d)': 'D',
    'd.': 'D',
    'option d': 'D',
    'ঘ': 'D',
    '(ঘ)': 'D',
    'ঘ.': 'D',
    '4': 'D',
    '৪': 'D',
  };

  if (mode === 'letter' || mode === 'auto') {
    if (letterMap[lower]) return letterMap[lower];
  }

  if (mode === 'text_match' || mode === 'auto') {
    const nAns = normalizeCompareText(trimmed);
    for (const code of ['A', 'B', 'C', 'D'] as const) {
      if (options[code] && normalizeCompareText(options[code]) === nAns) {
        return code;
      }
    }
  }

  return mode === 'raw' ? trimmed : '';
}

function resolveTrueFalseAnswer(rawAns: string): string {
  const s = rawAns.toLowerCase().trim();
  if (['true', 't', 'সত্য', 'হ্যাঁ', 'yes', '1', '১', 'a', 'ক'].includes(s)) return 'TRUE';
  if (['false', 'f', 'মিথ্যা', 'না', 'no', '0', '০', '2', '২', 'b', 'খ'].includes(s)) return 'FALSE';
  return '';
}

interface PreviewRow {
  rowNumber: number;
  questionText: string;
  type: QuestionType;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  rawAnswer: string;
  correctAnswer: string;
  expectedAnswer: string;
  marks: number;
  timeLimitSec: number;
  difficulty: DifficultyLevel;
  category: string;
  typingText: string;
  accuracyRequirement: number;
  isDuplicate: boolean;
  duplicateSource: '' | 'bank' | 'file';
  errors: string[];
}

export function ExcelQuestionImportModal({
  existingQuestions,
  onImported,
  onClose,
}: ExcelQuestionImportModalProps) {
  const { user, notify } = useApp();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [fileName, setFileName] = useState('');
  const [parseError, setParseError] = useState('');
  const [workbookData, setWorkbookData] = useState<ParsedSpreadsheet | null>(null);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [firstRowHeader, setFirstRowHeader] = useState(true);
  const [mapping, setMapping] = useState<ColumnMapping>({ ...EMPTY_MAPPING });
  const [answerMode, setAnswerMode] = useState<AnswerFormatMode>('auto');

  // Default fallback values for unmapped columns
  const [defaultType, setDefaultType] = useState<QuestionType>('mcq');
  const [defaultMarks, setDefaultMarks] = useState(1);
  const [defaultTimeSec, setDefaultTimeSec] = useState(45);
  const [defaultDifficulty, setDefaultDifficulty] = useState<DifficultyLevel>('medium');
  const [defaultCategory, setDefaultCategory] = useState('সাধারণ আইসিটি');
  const [defaultAccuracy, setDefaultAccuracy] = useState(75);

  // Review state
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [excludedRows, setExcludedRows] = useState<Set<number>>(new Set());
  const [importing, setImporting] = useState(false);

  const matrix = useMemo(() => {
    if (!workbookData || !selectedSheet) return [];
    return workbookData.sheets[selectedSheet] || [];
  }, [workbookData, selectedSheet]);

  const colCount = useMemo(
    () => matrix.reduce((m, r) => Math.max(m, r.length), 0),
    [matrix]
  );

  const columnOptions = useMemo(() => {
    const headerRow = firstRowHeader ? matrix[0] || [] : [];
    const sampleRows = firstRowHeader ? matrix.slice(1, 4) : matrix.slice(0, 3);
    return Array.from({ length: colCount }, (_, idx) => {
      const letter = colIndexToLetter(idx);
      const title = firstRowHeader && headerRow[idx] ? headerRow[idx] : `কলাম ${letter}`;
      const samples = sampleRows
        .map((r) => r[idx])
        .filter((v) => v && v.trim() !== '')
        .slice(0, 2);
      return {
        index: idx,
        letter,
        title,
        samplePreview: samples.join(' | ').slice(0, 70),
      };
    });
  }, [matrix, colCount, firstRowHeader]);

  const mappedLabelByCol = useMemo(() => {
    const labels: Record<number, string> = {};
    const names: Record<MappingField, string> = {
      questionText: 'প্রশ্ন',
      type: 'ধরন',
      optionA: 'অপশন A',
      optionB: 'অপশন B',
      optionC: 'অপশন C',
      optionD: 'অপশন D',
      correctAnswer: 'সঠিক উত্তর',
      expectedAnswer: 'প্রত্যাশিত উত্তর',
      marks: 'নম্বর',
      timeLimitSec: 'সময় (সে.)',
      difficulty: 'কাঠিন্য',
      category: 'ক্যাটাগরি',
      typingText: 'টাইপিং টেক্সট',
      accuracyRequirement: 'নির্ভুলতা %',
    };
    (Object.keys(mapping) as MappingField[]).forEach((f) => {
      const col = mapping[f];
      if (col >= 0) {
        labels[col] = labels[col] ? `${labels[col]}, ${names[f]}` : names[f];
      }
    });
    return labels;
  }, [mapping]);

  const handleFile = async (file: File) => {
    setParseError('');
    try {
      const parsed = await parseUploadedSpreadsheet(file);
      const firstSheet = parsed.sheetNames[0];
      const rows = parsed.sheets[firstSheet] || [];
      if (rows.length === 0) {
        setParseError('ফাইলটিতে কোনো সারি পাওয়া যায়নি।');
        return;
      }
      setFileName(file.name);
      setWorkbookData(parsed);
      setSelectedSheet(firstSheet);
      setFirstRowHeader(true);
      setMapping(autoDetectMapping(rows[0] || []));
      setExcludedRows(new Set());
      setStep(2);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'ফাইল পড়া সম্ভব হয়নি।');
    }
  };

  const handleSheetChange = (sheet: string) => {
    setSelectedSheet(sheet);
    const rows = workbookData?.sheets[sheet] || [];
    if (firstRowHeader && rows[0]) {
      setMapping(autoDetectMapping(rows[0]));
    } else {
      setMapping({ ...EMPTY_MAPPING });
    }
  };

  const existingSet = useMemo(() => {
    const s = new Set<string>();
    existingQuestions.forEach((q) => s.add(normalizeCompareText(q.questionText)));
    return s;
  }, [existingQuestions]);

  // Build validated preview rows from custom column mapping
  const previewRows = useMemo<PreviewRow[]>(() => {
    if (matrix.length === 0) return [];
    const dataRows = firstRowHeader ? matrix.slice(1) : matrix;
    const seenInFile = new Set<string>();

    const getCell = (row: string[], field: MappingField): string => {
      const idx = mapping[field];
      if (idx < 0 || idx >= row.length) return '';
      return (row[idx] || '').trim();
    };

    return dataRows.map((row, idx) => {
      const rowNumber = firstRowHeader ? idx + 2 : idx + 1;
      const questionText = getCell(row, 'questionText').slice(0, 2000);
      const type = parseQuestionType(getCell(row, 'type'), defaultType);
      const optionA = getCell(row, 'optionA').slice(0, 500);
      const optionB = getCell(row, 'optionB').slice(0, 500);
      const optionC = getCell(row, 'optionC').slice(0, 500);
      const optionD = getCell(row, 'optionD').slice(0, 500);
      const rawAnswer = getCell(row, 'correctAnswer');
      const rawExpected = getCell(row, 'expectedAnswer');

      const marksStr = toEnDigits(getCell(row, 'marks')).replace(/[^\d.]/g, '');
      const parsedMarks = marksStr ? Number(marksStr) : defaultMarks;
      const marks =
        Number.isFinite(parsedMarks) && parsedMarks > 0 && parsedMarks <= 100
          ? parsedMarks
          : defaultMarks;

      const timeStr = toEnDigits(getCell(row, 'timeLimitSec')).replace(/[^\d]/g, '');
      const parsedTime = timeStr ? Number(timeStr) : defaultTimeSec;
      const timeLimitSec =
        Number.isFinite(parsedTime) && parsedTime >= 5 && parsedTime <= 1800
          ? parsedTime
          : defaultTimeSec;

      const difficulty = parseDifficulty(getCell(row, 'difficulty'), defaultDifficulty);
      const category = (getCell(row, 'category') || defaultCategory || 'সাধারণ আইসিটি').slice(
        0,
        120
      );
      const typingText = (getCell(row, 'typingText') || '').slice(0, 3000);

      const accStr = toEnDigits(getCell(row, 'accuracyRequirement')).replace(/[^\d.]/g, '');
      const accuracyRequirement = accStr
        ? Math.min(100, Math.max(0, Number(accStr)))
        : type === 'english_typing' || type === 'bangla_typing'
          ? /^\d+$/.test(toEnDigits(rawAnswer).trim())
            ? Math.min(100, Math.max(0, Number(toEnDigits(rawAnswer).trim())))
            : defaultAccuracy
          : defaultAccuracy;

      const errors: string[] = [];
      if (!questionText) errors.push('প্রশ্নের লেখা খালি');

      let correctAnswer = '';
      let expectedAnswer = rawExpected.slice(0, 3000);

      if (type === 'mcq') {
        if (!optionA || !optionB) errors.push('কমপক্ষে অপশন A ও B থাকতে হবে');
        correctAnswer = resolveMcqAnswer(
          rawAnswer,
          { A: optionA, B: optionB, C: optionC, D: optionD },
          answerMode
        );
        if (!correctAnswer) {
          errors.push(
            rawAnswer
              ? `সঠিক উত্তর "${rawAnswer}" অপশনের সাথে মেলেনি`
              : 'সঠিক উত্তর কলাম খালি'
          );
        }
      } else if (type === 'true_false') {
        correctAnswer = resolveTrueFalseAnswer(rawAnswer);
        if (!correctAnswer) errors.push('সঠিক উত্তর সত্য/মিথ্যা (True/False) হতে হবে');
      } else if (type === 'fill_blank') {
        correctAnswer = rawAnswer.slice(0, 1000);
        if (!correctAnswer && !expectedAnswer) errors.push('শূন্যস্থানের সঠিক উত্তর প্রয়োজন');
      } else if (type === 'short_answer') {
        expectedAnswer = (rawExpected || rawAnswer).slice(0, 3000);
        correctAnswer = '';
      } else if (type === 'english_typing' || type === 'bangla_typing') {
        if (!typingText && questionText.length < 10) {
          errors.push('টাইপিং অনুচ্ছেদ (Typing Text) দিন');
        }
        correctAnswer = '';
      }

      const normQ = normalizeCompareText(questionText);
      let isDuplicate = false;
      let duplicateSource: '' | 'bank' | 'file' = '';
      if (normQ) {
        if (existingSet.has(normQ)) {
          isDuplicate = true;
          duplicateSource = 'bank';
        } else if (seenInFile.has(normQ)) {
          isDuplicate = true;
          duplicateSource = 'file';
        } else {
          seenInFile.add(normQ);
        }
      }

      return {
        rowNumber,
        questionText,
        type,
        optionA,
        optionB,
        optionC,
        optionD,
        rawAnswer,
        correctAnswer,
        expectedAnswer,
        marks,
        timeLimitSec,
        difficulty,
        category,
        typingText:
          (type === 'english_typing' || type === 'bangla_typing') && !typingText
            ? questionText
            : typingText,
        accuracyRequirement,
        isDuplicate,
        duplicateSource,
        errors,
      };
    });
  }, [
    matrix,
    firstRowHeader,
    mapping,
    defaultType,
    defaultMarks,
    defaultTimeSec,
    defaultDifficulty,
    defaultCategory,
    defaultAccuracy,
    answerMode,
    existingSet,
  ]);

  const rowsReadyToImport = useMemo(
    () =>
      previewRows.filter(
        (r) =>
          r.errors.length === 0 &&
          !excludedRows.has(r.rowNumber) &&
          (!r.isDuplicate || allowDuplicates)
      ),
    [previewRows, excludedRows, allowDuplicates]
  );

  const errorCount = previewRows.filter((r) => r.errors.length > 0).length;
  const dupCount = previewRows.filter((r) => r.isDuplicate && r.errors.length === 0).length;

  const handleImport = async () => {
    if (!user || rowsReadyToImport.length === 0) return;
    setImporting(true);
    try {
      const actor = user.email || user.uid;
      // Chunk batches (each question writes 2 docs: questions + questionKeys -> max 200 questions per batch)
      const chunkSize = 180;
      for (let i = 0; i < rowsReadyToImport.length; i += chunkSize) {
        const chunk = rowsReadyToImport.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const r of chunk) {
          const qId = generateDocId('q');
          batch.set(doc(db, 'questions', qId), {
            questionText: r.questionText,
            type: r.type,
            optionA: r.optionA,
            optionB: r.optionB,
            optionC: r.optionC,
            optionD: r.optionD,
            marks: r.marks,
            timeLimitSec: r.timeLimitSec,
            difficulty: r.difficulty,
            category: r.category,
            language: r.type === 'english_typing' ? 'en' : 'bn',
            typingText: r.typingText,
            accuracyRequirement: r.accuracyRequirement,
            evaluationType: r.type === 'short_answer' ? 'manual' : 'auto',
            enabled: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            createdBy: actor,
          });
          batch.set(doc(db, 'questionKeys', qId), {
            questionId: qId,
            correctAnswer: r.correctAnswer,
            expectedAnswer: r.expectedAnswer,
            updatedAt: serverTimestamp(),
            updatedBy: actor,
          });
        }
        await batch.commit();
      }

      await recordAuditLog({
        action: 'EXCEL_IMPORT_QUESTIONS',
        targetType: 'questions',
        targetId: fileName || 'excel_upload',
        reason: `এক্সেল ফাইল থেকে ${rowsReadyToImport.length}টি প্রশ্ন ইমপোর্ট করা হয়েছে`,
        metadata: `sheet=${selectedSheet};duplicatesIncluded=${allowDuplicates}`,
      });

      notify(`${toBnDigits(rowsReadyToImport.length)}টি প্রশ্ন সফলভাবে প্রশ্নব্যাংকে যুক্ত হয়েছে!`, 'success');
      await onImported();
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'questions');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-slate-950/60 overflow-y-auto p-4 sm:p-6 flex items-start justify-center"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-6xl w-full my-4 overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 bg-[#0F294A] text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <FileSpreadsheet className="w-5 h-5 shrink-0" />
            <div>
              <h2 className="text-base font-bold">
                এক্সেল / CSV থেকে প্রশ্ন ইমপোর্ট ও কলাম ম্যাপিং
              </h2>
              <p className="text-xs text-slate-200">
                যেকোনো ফরম্যাটের এক্সেল আপলোড করে কোন কলামে প্রশ্ন, অপশন ও সঠিক উত্তর আছে তা নিজেই
                নির্বাচন করুন
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1.5 rounded-lg"
            aria-label="বন্ধ করুন"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="px-6 py-3 bg-[#F2F6FA] border-b border-slate-200 flex items-center gap-6 text-xs font-semibold">
          <StepTab active={step === 1} done={step > 1} label="১. ফাইল আপলোড" />
          <StepTab active={step === 2} done={step > 2} label="২. কলাম ও উত্তর ম্যাপিং" />
          <StepTab active={step === 3} done={false} label="৩. যাচাই, ডুপ্লিকেট চেক ও ইমপোর্ট" />
        </div>

        <div className="p-6 max-h-[75vh] overflow-y-auto space-y-6">
          {/* STEP 1: Upload */}
          {step === 1 && (
            <div className="space-y-5">
              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleFile(f);
                }}
                className="block border-2 border-dashed border-slate-300 hover:border-[#0F294A] rounded-xl p-10 text-center bg-slate-50/60 cursor-pointer transition-colors"
              >
                <Upload className="w-10 h-10 text-[#0F294A] mx-auto mb-3" />
                <p className="text-base font-bold text-slate-900">
                  এক্সেল (.xlsx) অথবা CSV (.csv) ফাইল এখানে টেনে আনুন বা ক্লিক করে নির্বাচন করুন
                </p>
                <p className="text-xs text-slate-500 mt-1.5">
                  কলামের নাম যেকোনোভাবে (বাংলা বা ইংরেজি) থাকতে পারে — পরের ধাপে আপনি প্রতিটি কলাম
                  ও সঠিক উত্তর কলাম নিজেই সিলেক্ট করে দেখিয়ে দিতে পারবেন।
                </p>
                <input
                  type="file"
                  accept=".xlsx,.csv,.xls"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFile(f);
                  }}
                  className="hidden"
                />
              </label>

              {parseError && (
                <div className="p-3.5 bg-red-50 border border-red-200 text-sm text-red-800 rounded-lg flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{parseError}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 border border-slate-200 rounded-lg bg-white">
                <div>
                  <p className="text-sm font-semibold text-slate-900">নমুনা এক্সেল টেমপ্লেট</p>
                  <p className="text-xs text-slate-500">
                    সব ধরনের প্রশ্নের (MCQ, সত্য/মিথ্যা, শূন্যস্থান, লিখিত, বাংলা ও ইংরেজি টাইপিং)
                    উদাহরণসহ রেডি টেমপ্লেট।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void downloadSampleQuestionTemplate()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0F294A] bg-[#F2F6FA] border border-slate-300 rounded-lg hover:bg-[#E7EEF6] whitespace-nowrap shrink-0"
                >
                  <Download className="w-4 h-4" />
                  নমুনা টেমপ্লেট ডাউনলোড (.xlsx)
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Interactive Column Mapper */}
          {step === 2 && workbookData && (
            <div className="space-y-6">
              {/* File / Sheet controls */}
              <div className="flex flex-wrap items-center justify-between gap-4 p-4 bg-slate-50 border border-slate-200 rounded-lg text-sm">
                <div className="flex flex-wrap items-center gap-4">
                  <span>
                    ফাইল: <strong className="text-slate-900">{fileName}</strong> (মোট{' '}
                    {toBnDigits(matrix.length)} সারি)
                  </span>
                  {workbookData.sheetNames.length > 1 && (
                    <label className="inline-flex items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-600">শিট:</span>
                      <select
                        value={selectedSheet}
                        onChange={(e) => handleSheetChange(e.target.value)}
                        className="border border-slate-300 rounded-md px-2 py-1 bg-white text-xs"
                      >
                        {workbookData.sheetNames.map((sn) => (
                          <option key={sn} value={sn}>
                            {sn}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={firstRowHeader}
                      onChange={(e) => setFirstRowHeader(e.target.checked)}
                      className="rounded border-slate-300 text-[#0F294A]"
                    />
                    প্রথম সারি হেডার (Header Row)
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setMapping(autoDetectMapping(firstRowHeader ? matrix[0] || [] : []))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F294A] bg-white border border-slate-300 rounded-lg hover:bg-[#F2F6FA]"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  স্বয়ংক্রিয় ম্যাপিং
                </button>
              </div>

              {/* Raw Excel Data Peek */}
              <div>
                <h3 className="text-xs font-bold text-slate-700 mb-2">
                  আপলোডকৃত এক্সেলের প্রথম কয়েকটি সারি (প্রিভিউ)
                </h3>
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-100 border-b border-slate-200">
                      <tr>
                        {columnOptions.map((col) => {
                          const assigned = mappedLabelByCol[col.index];
                          const isAnsCol = mapping.correctAnswer === col.index;
                          const isQCol = mapping.questionText === col.index;
                          return (
                            <th
                              key={col.index}
                              className={`py-2 px-3 text-left font-semibold border-r border-slate-200 last:border-r-0 min-w-[140px] ${
                                isAnsCol
                                  ? 'bg-[#ECFDF3] text-[#14532D]'
                                  : isQCol
                                    ? 'bg-[#E7EEF6] text-[#0F294A]'
                                    : 'text-slate-700'
                              }`}
                            >
                              <div className="font-mono text-[10px] opacity-75">
                                কলাম {col.letter}
                                {assigned ? ` → ${assigned}` : ''}
                              </div>
                              <div className="truncate max-w-[200px]">{col.title}</div>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(firstRowHeader ? matrix.slice(1, 4) : matrix.slice(0, 3)).map((row, ri) => (
                        <tr key={ri} className="bg-white">
                          {columnOptions.map((col) => (
                            <td
                              key={col.index}
                              className={`py-1.5 px-3 border-r border-slate-100 last:border-r-0 truncate max-w-[220px] ${
                                mapping.correctAnswer === col.index
                                  ? 'bg-[#ECFDF3]/40 font-semibold text-[#14532D]'
                                  : 'text-slate-600'
                              }`}
                            >
                              {row[col.index] || '—'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Primary Required Mappings (Question + Correct Answer highlighted) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border-2 border-[#0F294A]/30 bg-[#F2F6FA] space-y-2">
                  <label className="block text-sm font-bold text-[#0F294A]">
                    প্রশ্ন কলাম (Question Column) * — বাধ্যতামূলক
                  </label>
                  <select
                    value={mapping.questionText}
                    onChange={(e) =>
                      setMapping((p) => ({ ...p, questionText: Number(e.target.value) }))
                    }
                    className={selectCls}
                  >
                    <option value={-1}>— এক্সেল কলাম নির্বাচন করুন —</option>
                    {columnOptions.map((c) => (
                      <option key={c.index} value={c.index}>
                        [{c.letter}] {c.title} {c.samplePreview ? `(${c.samplePreview})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="p-4 rounded-xl border-2 border-[#15803D]/40 bg-[#ECFDF3] space-y-2">
                  <label className="block text-sm font-bold text-[#14532D]">
                    সঠিক উত্তর কলাম (Answer Column) * — উত্তর কোন কলামে আছে তা দেখিয়ে দিন
                  </label>
                  <select
                    value={mapping.correctAnswer}
                    onChange={(e) =>
                      setMapping((p) => ({ ...p, correctAnswer: Number(e.target.value) }))
                    }
                    className={selectCls}
                  >
                    <option value={-1}>— উত্তর কলাম নির্বাচন করুন —</option>
                    {columnOptions.map((c) => (
                      <option key={c.index} value={c.index}>
                        [{c.letter}] {c.title} {c.samplePreview ? `(${c.samplePreview})` : ''}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-xs font-medium text-[#166534] shrink-0">
                      উত্তরের ধরন:
                    </span>
                    <select
                      value={answerMode}
                      onChange={(e) => setAnswerMode(e.target.value as AnswerFormatMode)}
                      className="text-xs border border-[#BBF7D0] rounded-md px-2 py-1 bg-white text-slate-800 flex-1"
                    >
                      <option value="auto">
                        স্বয়ংক্রিয় (A/B/C/D, ক/খ/গ/ঘ, 1/2/3/4 অথবা অপশনের সরাসরি লেখা)
                      </option>
                      <option value="letter">শুধুমাত্র অক্ষর/সংখ্যা (A/B/C/D বা ক/খ/গ/ঘ বা ১/২/৩/৪)</option>
                      <option value="text_match">অপশনের সম্পূর্ণ লেখা মিলিয়ে নেবে</option>
                      <option value="raw">যেমন আছে তেমন (লিখিত/শূন্যস্থান)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Option Columns A-D */}
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-2.5">
                  MCQ অপশন কলামসমূহ (Option A – D)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {(
                    [
                      { key: 'optionA', label: 'অপশন A (ক)' },
                      { key: 'optionB', label: 'অপশন B (খ)' },
                      { key: 'optionC', label: 'অপশন C (গ)' },
                      { key: 'optionD', label: 'অপশন D (ঘ)' },
                    ] as const
                  ).map((item) => (
                    <MapSelect
                      key={item.key}
                      label={item.label}
                      value={mapping[item.key]}
                      options={columnOptions}
                      onChange={(v) => setMapping((p) => ({ ...p, [item.key]: v }))}
                    />
                  ))}
                </div>
              </div>

              {/* Additional Metadata Columns + Fallback Defaults */}
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-2.5">
                  অতিরিক্ত কলাম ম্যাপিং (ঐচ্ছিক — না থাকলে নিচের ডিফল্ট মান ব্যবহৃত হবে)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <MapSelect
                    label="প্রশ্নের ধরন (Question Type)"
                    value={mapping.type}
                    options={columnOptions}
                    onChange={(v) => setMapping((p) => ({ ...p, type: v }))}
                  />
                  <MapSelect
                    label="নম্বর (Marks)"
                    value={mapping.marks}
                    options={columnOptions}
                    onChange={(v) => setMapping((p) => ({ ...p, marks: v }))}
                  />
                  <MapSelect
                    label="সময়সীমা সেকেন্ডে (Time Limit)"
                    value={mapping.timeLimitSec}
                    options={columnOptions}
                    onChange={(v) => setMapping((p) => ({ ...p, timeLimitSec: v }))}
                  />
                  <MapSelect
                    label="কাঠিন্য (Difficulty)"
                    value={mapping.difficulty}
                    options={columnOptions}
                    onChange={(v) => setMapping((p) => ({ ...p, difficulty: v }))}
                  />
                  <MapSelect
                    label="ক্যাটাগরি (Category)"
                    value={mapping.category}
                    options={columnOptions}
                    onChange={(v) => setMapping((p) => ({ ...p, category: v }))}
                  />
                  <MapSelect
                    label="টাইপিং অনুচ্ছেদ (Typing Text)"
                    value={mapping.typingText}
                    options={columnOptions}
                    onChange={(v) => setMapping((p) => ({ ...p, typingText: v }))}
                  />
                  <MapSelect
                    label="প্রত্যাশিত উত্তর (লিখিত)"
                    value={mapping.expectedAnswer}
                    options={columnOptions}
                    onChange={(v) => setMapping((p) => ({ ...p, expectedAnswer: v }))}
                  />
                  <MapSelect
                    label="টাইপিং নির্ভুলতা শর্ত (%)"
                    value={mapping.accuracyRequirement}
                    options={columnOptions}
                    onChange={(v) => setMapping((p) => ({ ...p, accuracyRequirement: v }))}
                  />
                </div>
              </div>

              {/* Fallback Defaults */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                <h4 className="text-xs font-bold text-slate-700 mb-3">
                  ডিফল্ট মান (যে কলাম এক্সেলে নেই বা খালি তার জন্য)
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                  <div>
                    <label className="block text-slate-600 mb-1">ডিফল্ট ধরন</label>
                    <select
                      value={defaultType}
                      onChange={(e) => setDefaultType(e.target.value as QuestionType)}
                      className="w-full border border-slate-300 rounded-md px-2 py-1.5 bg-white"
                    >
                      {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                        <option key={t} value={t}>
                          {QUESTION_TYPE_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">ডিফল্ট নম্বর</label>
                    <input
                      type="number"
                      min={0.5}
                      max={100}
                      step={0.5}
                      value={defaultMarks}
                      onChange={(e) => setDefaultMarks(Number(e.target.value) || 1)}
                      className="w-full border border-slate-300 rounded-md px-2 py-1.5 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">ডিফল্ট সময় (সে.)</label>
                    <input
                      type="number"
                      min={5}
                      max={1800}
                      value={defaultTimeSec}
                      onChange={(e) => setDefaultTimeSec(Number(e.target.value) || 45)}
                      className="w-full border border-slate-300 rounded-md px-2 py-1.5 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">ডিফল্ট কাঠিন্য</label>
                    <select
                      value={defaultDifficulty}
                      onChange={(e) => setDefaultDifficulty(e.target.value as DifficultyLevel)}
                      className="w-full border border-slate-300 rounded-md px-2 py-1.5 bg-white"
                    >
                      <option value="easy">সহজ</option>
                      <option value="medium">মাঝারি</option>
                      <option value="hard">কঠিন</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">ডিফল্ট ক্যাটাগরি</label>
                    <input
                      type="text"
                      value={defaultCategory}
                      onChange={(e) => setDefaultCategory(e.target.value)}
                      className="w-full border border-slate-300 rounded-md px-2 py-1.5 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">টাইপিং নির্ভুলতা %</label>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      value={defaultAccuracy}
                      onChange={(e) => setDefaultAccuracy(Number(e.target.value) || 75)}
                      className="w-full border border-slate-300 rounded-md px-2 py-1.5 bg-white font-mono"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Validation & Duplicate Preview */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <SummaryPill label="মোট সারি" value={toBnDigits(previewRows.length)} />
                <SummaryPill
                  label="ইমপোর্টের জন্য প্রস্তুত"
                  value={toBnDigits(rowsReadyToImport.length)}
                  tone="green"
                />
                <SummaryPill
                  label="ডুপ্লিকেট শনাক্ত"
                  value={toBnDigits(dupCount)}
                  tone={dupCount > 0 ? 'amber' : 'neutral'}
                />
                <SummaryPill
                  label="ত্রুটিপূর্ণ সারি"
                  value={toBnDigits(errorCount)}
                  tone={errorCount > 0 ? 'red' : 'neutral'}
                />
              </div>

              {dupCount > 0 && (
                <label className="flex items-center gap-2.5 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs font-medium text-amber-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowDuplicates}
                    onChange={(e) => setAllowDuplicates(e.target.checked)}
                    className="rounded border-amber-400 text-[#0F294A]"
                  />
                  <span>
                    ডুপ্লিকেট প্রশ্নগুলোও ({toBnDigits(dupCount)} টি) ইমপোর্ট করার অনুমতি দিন (টিক না
                    দিলে স্বয়ংক্রিয়ভাবে বাদ পড়বে)
                  </span>
                </label>
              )}

              <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-[44vh]">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10 text-slate-600">
                    <tr>
                      <th className="p-2 text-center w-10">নিন</th>
                      <th className="p-2 text-center w-12">সারি</th>
                      <th className="p-2 text-left min-w-[240px]">প্রশ্ন</th>
                      <th className="p-2 text-left">ধরন</th>
                      <th className="p-2 text-left">অপশনসমূহ</th>
                      <th className="p-2 text-left text-[#14532D]">সঠিক উত্তর</th>
                      <th className="p-2 text-right">নম্বর / সময়</th>
                      <th className="p-2 text-left">ক্যাটাগরি / কাঠিন্য</th>
                      <th className="p-2 text-left">অবস্থা / ত্রুটি</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewRows.map((r) => {
                      const hasErr = r.errors.length > 0;
                      const blockedDup = r.isDuplicate && !allowDuplicates;
                      const checked = !hasErr && !blockedDup && !excludedRows.has(r.rowNumber);
                      return (
                        <tr
                          key={r.rowNumber}
                          className={
                            hasErr
                              ? 'bg-red-50/50'
                              : blockedDup
                                ? 'bg-amber-50/50'
                                : 'bg-white hover:bg-slate-50'
                          }
                        >
                          <td className="p-2 text-center">
                            <input
                              type="checkbox"
                              disabled={hasErr || blockedDup}
                              checked={checked}
                              onChange={() =>
                                setExcludedRows((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(r.rowNumber)) next.delete(r.rowNumber);
                                  else next.add(r.rowNumber);
                                  return next;
                                })
                              }
                            />
                          </td>
                          <td className="p-2 text-center font-mono tabular-nums text-slate-500">
                            {toBnDigits(r.rowNumber)}
                          </td>
                          <td className="p-2 font-medium text-slate-900">
                            {r.questionText || '—'}
                          </td>
                          <td className="p-2 whitespace-nowrap">
                            {QUESTION_TYPE_LABELS[r.type]}
                          </td>
                          <td className="p-2 text-slate-600 max-w-[200px]">
                            {r.type === 'mcq' ? (
                              <div className="space-y-0.5 truncate">
                                <div>A: {r.optionA}</div>
                                <div>B: {r.optionB}</div>
                                {r.optionC && <div>C: {r.optionC}</div>}
                                {r.optionD && <div>D: {r.optionD}</div>}
                              </div>
                            ) : r.typingText ? (
                              <span className="truncate block">{r.typingText.slice(0, 60)}</span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="p-2 font-bold text-[#15803D]">
                            {r.correctAnswer || r.expectedAnswer || (r.type.includes('typing') ? `${r.accuracyRequirement}%` : '—')}
                            {r.rawAnswer && r.correctAnswer && r.rawAnswer !== r.correctAnswer && (
                              <span className="block text-[10px] font-normal text-slate-500">
                                (মূল: {r.rawAnswer})
                              </span>
                            )}
                          </td>
                          <td className="p-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {toBnDigits(r.marks)} · {toBnDigits(r.timeLimitSec)}সে.
                          </td>
                          <td className="p-2 whitespace-nowrap text-slate-600">
                            {r.category} · {DIFFICULTY_LABELS[r.difficulty]}
                          </td>
                          <td className="p-2">
                            {hasErr ? (
                              <span className="text-[#B91C1C] font-medium">
                                {r.errors.join(', ')}
                              </span>
                            ) : r.isDuplicate ? (
                              <span className="text-[#B45309] font-medium">
                                ডুপ্লিকেট ({r.duplicateSource === 'bank' ? 'প্রশ্নব্যাংকে আছে' : 'ফাইলের ভেতর'})
                              </span>
                            ) : (
                              <span className="text-[#15803D] inline-flex items-center gap-1 font-medium">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                বৈধ
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
          <div>
            {step > 1 && (
              <button
                type="button"
                disabled={importing}
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                ← পূর্ববর্তী ধাপ
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={importing}
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              বাতিল
            </button>
            {step === 2 && (
              <button
                type="button"
                disabled={mapping.questionText < 0}
                onClick={() => setStep(3)}
                className="px-5 py-2 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] disabled:opacity-50"
              >
                প্রিভিউ ও যাচাই করুন →
              </button>
            )}
            {step === 3 && (
              <button
                type="button"
                disabled={importing || rowsReadyToImport.length === 0}
                onClick={() => void handleImport()}
                className="px-5 py-2 text-sm font-semibold text-white bg-[#15803D] rounded-lg hover:bg-[#166534] disabled:opacity-50"
              >
                {importing
                  ? 'ইমপোর্ট হচ্ছে...'
                  : `${toBnDigits(rowsReadyToImport.length)}টি প্রশ্ন ইমপোর্ট করুন`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const selectCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F294A] focus:outline-none';

function MapSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: number;
  options: { index: number; letter: string; title: string; samplePreview: string }[];
  onChange: (idx: number) => void;
}) {
  return (
    <div className="p-3 rounded-lg border border-slate-200 bg-white">
      <label className="block text-xs font-semibold text-slate-700 mb-1.5">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className={selectCls}
      >
        <option value={-1}>— ম্যাপিং নেই (ডিফল্ট/খালি) —</option>
        {options.map((c) => (
          <option key={c.index} value={c.index}>
            [{c.letter}] {c.title} {c.samplePreview ? `(${c.samplePreview})` : ''}
          </option>
        ))}
      </select>
    </div>
  );
}

function StepTab({ active, done, label }: { active: boolean; done: boolean; label: string }) {
  return (
    <span
      className={
        active
          ? 'text-[#0F294A] underline underline-offset-4'
          : done
            ? 'text-[#15803D]'
            : 'text-slate-400'
      }
    >
      {done ? '✓ ' : ''}
      {label}
    </span>
  );
}

function SummaryPill({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  tone?: 'neutral' | 'green' | 'amber' | 'red';
}) {
  const cls =
    tone === 'green'
      ? 'text-[#15803D]'
      : tone === 'amber'
        ? 'text-[#B45309]'
        : tone === 'red'
          ? 'text-[#B91C1C]'
          : 'text-slate-900';
  return (
    <div className="p-3 bg-white border border-slate-200 rounded-lg">
      <span className="text-xs text-slate-500 block">{label}</span>
      <span className={`text-lg font-bold font-mono tabular-nums ${cls}`}>{value}</span>
    </div>
  );
}
