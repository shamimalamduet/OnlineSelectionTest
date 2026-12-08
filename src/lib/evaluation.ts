import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
  limit,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  AnswerDoc,
  Applicant,
  Exam,
  ExamAttempt,
  Question,
  QuestionKey,
  ResultDoc,
  TypingStats,
} from '../types';
import { normalizeCompareText } from './utils';

/**
 * Character-level typing accuracy & WPM calculator supporting both English and Bangla Unicode text.
 */
export function calculateTypingStats(
  targetText: string,
  typedText: string,
  elapsedSeconds: number
): TypingStats {
  const targetChars = Array.from((targetText || '').replace(/\r\n/g, '\n').trim());
  const typedCharsArr = Array.from((typedText || '').replace(/\r\n/g, '\n'));

  const minLen = Math.min(targetChars.length, typedCharsArr.length);
  let correctChars = 0;
  let incorrectChars = 0;

  for (let i = 0; i < minLen; i++) {
    if (typedCharsArr[i] === targetChars[i]) {
      correctChars += 1;
    } else {
      incorrectChars += 1;
    }
  }

  const missingChars = Math.max(0, targetChars.length - typedCharsArr.length);
  const extraChars = Math.max(0, typedCharsArr.length - targetChars.length);
  const typedChars = typedCharsArr.length;

  const denominator = Math.max(targetChars.length, typedChars, 1);
  const accuracy =
    typedChars === 0 ? 0 : Math.round((correctChars / denominator) * 1000) / 10;

  const minutes = Math.max(elapsedSeconds, 1) / 60;
  const wpm = Math.max(0, Math.round(correctChars / 5 / minutes));

  return {
    correctChars,
    incorrectChars,
    missingChars,
    extraChars,
    typedChars,
    accuracy: Math.min(100, Math.max(0, accuracy)),
    wpm: Math.min(400, wpm),
  };
}

export function normalizeObjectiveAnswer(raw: string): string {
  const cleaned = normalizeCompareText(raw || '');
  const map: Record<string, string> = {
    a: 'A',
    'ক': 'A',
    '1': 'A',
    '১': 'A',
    'option a': 'A',
    b: 'B',
    'খ': 'B',
    '2': 'B',
    '২': 'B',
    'option b': 'B',
    c: 'C',
    'গ': 'C',
    '3': 'C',
    '৩': 'C',
    'option c': 'C',
    d: 'D',
    'ঘ': 'D',
    '4': 'D',
    '৪': 'D',
    'option d': 'D',
    true: 'TRUE',
    t: 'TRUE',
    'সত্য': 'TRUE',
    'হ্যাঁ': 'TRUE',
    yes: 'TRUE',
    false: 'FALSE',
    f: 'FALSE',
    'মিথ্যা': 'FALSE',
    'না': 'FALSE',
    no: 'FALSE',
  };
  return map[cleaned] ?? raw.trim().toUpperCase();
}

export function computeTypingMarks(
  stats: TypingStats,
  maxMarks: number,
  accuracyRequirement = 75
): { marks: number; passedAccuracy: boolean } {
  if (stats.typedChars === 0) return { marks: 0, passedAccuracy: false };
  const ratio = Math.min(1, stats.accuracy / 100);
  const passedAccuracy = stats.accuracy >= accuracyRequirement;
  const rawScore = passedAccuracy ? maxMarks * ratio : maxMarks * ratio * 0.5;
  return {
    marks: Math.round(rawScore * 100) / 100,
    passedAccuracy,
  };
}

/**
 * Evaluates a submitted examination attempt against admin-only `questionKeys`.
 * Preserves any manually awarded marks on written questions if already graded.
 */
export async function evaluateAttempt(params: {
  attempt: ExamAttempt;
  exam: Exam | undefined;
  questionsMap: Map<string, Question>;
  keysMap: Map<string, QuestionKey>;
  applicant?: Applicant;
  evaluatorEmail: string;
  preserveManualMarks?: boolean;
  existingResult?: ResultDoc;
}): Promise<ResultDoc> {
  const {
    attempt,
    exam,
    questionsMap,
    keysMap,
    applicant,
    evaluatorEmail,
    preserveManualMarks = true,
    existingResult,
  } = params;

  let answers: AnswerDoc[] = [];
  try {
    const snap = await getDocs(
      query(collection(db, 'answers'), where('attemptId', '==', attempt.attemptId), limit(200))
    );
    answers = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AnswerDoc, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'answers');
  }

  const answerByQ = new Map<string, AnswerDoc>();
  answers.forEach((a) => answerByQ.set(a.questionId, a));

  let correctAnswers = 0;
  let incorrectAnswers = 0;
  let unansweredQuestions = 0;
  let objectiveMarks = 0;
  let writtenMarks = 0;
  let typingMarks = 0;
  let negativeDeduction = 0;
  let manualReviewPending = false;
  let typingWpmSum = 0;
  let typingAccSum = 0;
  let typingCount = 0;
  let computedTotalMarks = 0;

  const batch = writeBatch(db);

  for (const qId of attempt.questionOrder) {
    const q = questionsMap.get(qId);
    if (!q) continue;
    computedTotalMarks += q.marks;
    const key = keysMap.get(qId);
    const ans = answerByQ.get(qId);

    const hasAnswer =
      !!ans &&
      ((ans.selectedOption && ans.selectedOption.trim().length > 0) ||
        (ans.responseText && ans.responseText.trim().length > 0));

    if (!hasAnswer) {
      unansweredQuestions += 1;
      if (ans && ans.awardedMarks === null) {
        batch.update(doc(db, 'answers', ans.id), {
          awardedMarks: 0,
          isCorrect: false,
          evaluatedBy: evaluatorEmail,
        });
      }
      continue;
    }

    if (q.type === 'mcq' || q.type === 'true_false') {
      const candidateVal = normalizeObjectiveAnswer(ans.selectedOption || ans.responseText);
      const expectedVal = normalizeObjectiveAnswer(key?.correctAnswer || '');
      const ok = expectedVal.length > 0 && candidateVal === expectedVal;
      if (ok) {
        correctAnswers += 1;
        objectiveMarks += q.marks;
        batch.update(doc(db, 'answers', ans.id), {
          awardedMarks: q.marks,
          isCorrect: true,
          evaluatedBy: evaluatorEmail,
        });
      } else {
        incorrectAnswers += 1;
        const pen = exam?.negativeMarking ? Number(exam.negativeMarkValue || 0) : 0;
        negativeDeduction += pen;
        batch.update(doc(db, 'answers', ans.id), {
          awardedMarks: pen > 0 ? -pen : 0,
          isCorrect: false,
          evaluatedBy: evaluatorEmail,
        });
      }
    } else if (q.type === 'fill_blank') {
      const accepted = (key?.correctAnswer || key?.expectedAnswer || '')
        .split('|')
        .map(normalizeCompareText)
        .filter(Boolean);
      const ok = accepted.includes(normalizeCompareText(ans.responseText || ''));
      if (ok) {
        correctAnswers += 1;
        objectiveMarks += q.marks;
        batch.update(doc(db, 'answers', ans.id), {
          awardedMarks: q.marks,
          isCorrect: true,
          evaluatedBy: evaluatorEmail,
        });
      } else {
        incorrectAnswers += 1;
        batch.update(doc(db, 'answers', ans.id), {
          awardedMarks: 0,
          isCorrect: false,
          evaluatedBy: evaluatorEmail,
        });
      }
    } else if (q.type === 'english_typing' || q.type === 'bangla_typing') {
      const recalculated = calculateTypingStats(
        q.typingText || q.questionText,
        ans.responseText || '',
        Math.max(1, ans.timeSpentSec || q.timeLimitSec)
      );
      const { marks, passedAccuracy } = computeTypingMarks(
        recalculated,
        q.marks,
        q.accuracyRequirement ?? 75
      );
      typingMarks += marks;
      typingWpmSum += recalculated.wpm;
      typingAccSum += recalculated.accuracy;
      typingCount += 1;
      if (passedAccuracy) correctAnswers += 1;
      else incorrectAnswers += 1;
      batch.update(doc(db, 'answers', ans.id), {
        typingStats: recalculated,
        awardedMarks: marks,
        isCorrect: passedAccuracy,
        evaluatedBy: evaluatorEmail,
      });
    } else if (q.type === 'short_answer') {
      if (
        preserveManualMarks &&
        typeof ans.awardedMarks === 'number' &&
        ans.evaluatedBy &&
        ans.evaluatedBy !== ''
      ) {
        writtenMarks += ans.awardedMarks;
        if (ans.awardedMarks >= q.marks * 0.5) correctAnswers += 1;
        else incorrectAnswers += 1;
      } else if (q.evaluationType === 'auto' && (key?.expectedAnswer || key?.correctAnswer)) {
        const accepted = (key?.expectedAnswer || key?.correctAnswer || '')
          .split('|')
          .map(normalizeCompareText)
          .filter(Boolean);
        const ok = accepted.includes(normalizeCompareText(ans.responseText || ''));
        const score = ok ? q.marks : 0;
        writtenMarks += score;
        if (ok) correctAnswers += 1;
        else incorrectAnswers += 1;
        batch.update(doc(db, 'answers', ans.id), {
          awardedMarks: score,
          isCorrect: ok,
          evaluatedBy: evaluatorEmail,
        });
      } else {
        manualReviewPending = true;
      }
    }
  }

  objectiveMarks = Math.round(objectiveMarks * 100) / 100;
  writtenMarks = Math.round(writtenMarks * 100) / 100;
  typingMarks = Math.round(typingMarks * 100) / 100;
  negativeDeduction = Math.round(negativeDeduction * 100) / 100;

  const totalMarks = attempt.totalMarks > 0 ? attempt.totalMarks : computedTotalMarks;
  const obtainedMarks = Math.max(
    0,
    Math.round((objectiveMarks + writtenMarks + typingMarks - negativeDeduction) * 100) / 100
  );
  const percentage =
    totalMarks > 0
      ? Math.min(100, Math.round((obtainedMarks / totalMarks) * 10000) / 100)
      : 0;
  const passMarks = exam?.passMarks ?? 0;
  const passed = attempt.status !== 'disqualified' && obtainedMarks >= passMarks;

  const payload = {
    attemptId: attempt.attemptId,
    examId: attempt.examId,
    examTitle: attempt.examTitle,
    applicantId: attempt.applicantId,
    applicantName: attempt.applicantName,
    normalizedMobile: attempt.normalizedMobile,
    ownerUid: attempt.ownerUid,
    educationSummary: applicant ? applicant.qualifications.join(', ') : existingResult?.educationSummary || '',
    latestEducation: applicant?.latestEducation || existingResult?.latestEducation || '',
    isTestMode: attempt.isTestMode,
    totalQuestions: attempt.questionOrder.length,
    correctAnswers,
    incorrectAnswers,
    unansweredQuestions,
    objectiveMarks,
    writtenMarks,
    typingMarks,
    negativeDeduction,
    totalMarks,
    obtainedMarks,
    percentage,
    passed,
    passMarks,
    durationSec: attempt.durationSec,
    violationCount: attempt.totalViolations,
    typingWpm: typingCount > 0 ? Math.round(typingWpmSum / typingCount) : 0,
    typingAccuracy: typingCount > 0 ? Math.round(typingAccSum / typingCount) : 0,
    manualReviewPending,
    selectionStatus: existingResult?.selectionStatus || 'pending',
    isPublished: existingResult?.isPublished ?? false,
    evaluatedAt: existingResult?.evaluatedAt ?? serverTimestamp(),
    evaluatedBy: evaluatorEmail,
    updatedAt: serverTimestamp(),
  };

  const resultRef = doc(db, 'results', attempt.attemptId);
  batch.set(resultRef, payload);
  batch.update(doc(db, 'examAttempts', attempt.attemptId), {
    evaluated: true,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `results/${attempt.attemptId}`);
  }

  return payload as unknown as ResultDoc;
}
