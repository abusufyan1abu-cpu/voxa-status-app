import { pool } from '../db/pool.js';
import { z } from 'zod';

const signalFields = {
  targetUserId: z.string().uuid(),
  callId: z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/),
};
export const directCallSignal = z.discriminatedUnion('type', [
  z.object({ ...signalFields, type: z.literal('offer'), sdp: z.object({type:z.literal('offer'), sdp:z.string().min(1).max(100000)}) }),
  z.object({ ...signalFields, type: z.literal('answer'), sdp: z.object({type:z.literal('answer'), sdp:z.string().min(1).max(100000)}) }),
  z.object({ ...signalFields, type: z.literal('ice-candidate'), candidate: z.object({
    candidate:z.string().max(4096), sdpMid:z.string().max(128).nullish(), sdpMLineIndex:z.number().int().min(0).max(1000).nullish(),
    usernameFragment:z.string().max(256).nullish(),
  }) }),
  z.object({ ...signalFields, type: z.literal('hangup'), reason:z.enum(['rejected','no-answer','ended','disconnected']).optional() }),
]);

export async function saveCallSignal(
  userId: string,
  target: string,
  signal: z.infer<typeof directCallSignal>
) {
  const callId = signal.callId;
  if (signal.type === 'offer') {
    const pending = await pool.query(
      `WITH accepted AS (
        INSERT INTO call_history(caller_user_id,callee_user_id,call_type,outcome,signaling_id)
        VALUES($2,$3,$5,'missed',$1)
        ON CONFLICT(signaling_id) DO UPDATE SET signaling_id=EXCLUDED.signaling_id
          WHERE call_history.caller_user_id=EXCLUDED.caller_user_id
            AND call_history.callee_user_id=EXCLUDED.callee_user_id
            AND call_history.answered_at IS NULL AND call_history.ended_at IS NULL
        RETURNING signaling_id
      )
      INSERT INTO pending_calls(call_id,caller_user_id,callee_user_id,offer)
      SELECT signaling_id,$2,$3,$4::jsonb FROM accepted
      ON CONFLICT(call_id) DO UPDATE SET offer=pending_calls.offer
        WHERE pending_calls.expires_at>NOW()
      RETURNING call_id`,
      [callId, userId, target, JSON.stringify({ ...signal, fromUserId:userId }), /^m=video/m.test(signal.sdp.sdp) ? 'video' : 'audio']
    );
    if (!pending.rowCount) throw new Error('Call offer no longer available.');
    return;
  }
  const current = await pool.query(
    `SELECT caller_user_id,callee_user_id FROM call_history WHERE signaling_id=$1
    AND ended_at IS NULL
    AND (answered_at IS NOT NULL OR EXISTS(SELECT 1 FROM pending_calls WHERE call_id=$1 AND expires_at>NOW()))
    AND ((caller_user_id=$2 AND callee_user_id=$3) OR(caller_user_id=$3 AND callee_user_id=$2))`,
    [callId, userId, target]
  );
  if (!current.rowCount) throw new Error('Unknown call');
  if (signal.type === 'ice-candidate' && current.rows[0].caller_user_id === userId) {
    await pool.query(
      `UPDATE pending_calls SET caller_ice=caller_ice || $2::jsonb
      WHERE call_id=$1 AND expires_at>NOW() AND jsonb_array_length(caller_ice)<64`,
      [callId, JSON.stringify([{ ...signal, fromUserId: userId }])]
    );
  }
  if (signal.type === 'answer') {
    if (current.rows[0].callee_user_id !== userId) throw new Error('Only the callee may answer.');
    const answered = await pool.query(
      `UPDATE call_history SET outcome='answered',answered_at=COALESCE(answered_at,NOW())
      WHERE signaling_id=$1 AND ended_at IS NULL`,
      [callId]
    );
    if (!answered.rowCount) throw new Error('Call no longer available.');
    await pool.query('DELETE FROM pending_calls WHERE call_id=$1', [callId]);
  }
  if (signal.type === 'hangup') {
    await pool.query(
      `UPDATE call_history SET
      outcome=CASE WHEN answered_at IS NOT NULL THEN 'answered' WHEN callee_user_id=$2 THEN 'rejected' ELSE 'missed' END,
      duration_seconds=CASE WHEN answered_at IS NULL THEN 0 ELSE GREATEST(0,EXTRACT(EPOCH FROM(NOW()-answered_at))::int) END,
      ended_at=NOW() WHERE signaling_id=$1 AND ended_at IS NULL`,
      [callId, userId]
    );
    await pool.query('DELETE FROM pending_calls WHERE call_id=$1', [callId]);
  }
}
