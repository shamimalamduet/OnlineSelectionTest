/**
 * Security Rules Verification Specification (Dirty Dozen Payloads)
 * Designed for use with @firebase/rules-unit-testing against the Firebase Emulator Suite.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  actor: 'unauthenticated' | 'candidate_a' | 'candidate_b' | 'spoofed_unverified_admin' | 'admin';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOW';
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Candidate cannot read isolated questionKeys answer key',
    actor: 'candidate_a',
    operation: 'get',
    path: '/questionKeys/q_001',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Candidate cannot self-approve application on create',
    actor: 'candidate_a',
    operation: 'create',
    path: '/applicants/AKH-2026-1001',
    payload: { status: 'approved', ownerUid: 'uid_a' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Non-admin cannot register themselves in adminUsers',
    actor: 'candidate_a',
    operation: 'create',
    path: '/adminUsers/uid_a',
    payload: { uid: 'uid_a', role: 'super_admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow ghost field rejected by strict keys().hasOnly()',
    actor: 'candidate_a',
    operation: 'create',
    path: '/applicants/AKH-2026-1002',
    payload: { applicantId: 'AKH-2026-1002', isVerified: true, ghostField: 1 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Candidate B cannot read Candidate A PII applicant profile',
    actor: 'candidate_b',
    operation: 'get',
    path: '/applicants/AKH-2026-1001',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Unverified email matching admin address is denied',
    actor: 'spoofed_unverified_admin',
    operation: 'get',
    path: '/questionKeys/q_001',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphan applicant without atomic mobileLock is denied',
    actor: 'candidate_a',
    operation: 'create',
    path: '/applicants/AKH-2026-1003',
    payload: { normalizedMobile: '01711111111', status: 'pending' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Live exam attempt without atomic examAttemptLock is denied',
    actor: 'candidate_a',
    operation: 'create',
    path: '/examAttempts/att_bypass',
    payload: { isTestMode: false, examId: 'exam_1', normalizedMobile: '01711111111' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Candidate cannot spoof currentQuestionStartedAt client timestamp',
    actor: 'candidate_a',
    operation: 'update',
    path: '/examAttempts/att_1',
    payload: { currentQuestionStartedAt: '2099-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Candidate cannot decrease tabSwitchCount violation counter',
    actor: 'candidate_a',
    operation: 'update',
    path: '/examAttempts/att_1',
    payload: { tabSwitchCount: 0, totalViolations: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Candidate cannot overwrite locked answer after timer expiry',
    actor: 'candidate_a',
    operation: 'update',
    path: '/answers/att_1_q_001',
    payload: { selectedOption: 'B', locked: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Candidate cannot create or tamper with official results or awardedMarks',
    actor: 'candidate_a',
    operation: 'create',
    path: '/results/att_1',
    payload: { obtainedMarks: 100, passed: true, selectionStatus: 'selected' },
    expected: 'PERMISSION_DENIED',
  },
];
