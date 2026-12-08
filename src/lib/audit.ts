import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { generateDocId } from './utils';

export async function recordAuditLog(params: {
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  metadata?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) return;
  const id = generateDocId('audit');
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      action: params.action.slice(0, 100),
      actorUid: user.uid,
      actorEmail: user.email.slice(0, 160),
      targetType: params.targetType.slice(0, 80),
      targetId: params.targetId.slice(0, 160),
      reason: (params.reason || '').slice(0, 500),
      metadata: (params.metadata || '').slice(0, 1000),
      timestamp: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `auditLogs/${id}`);
  }
}
