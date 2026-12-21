import { pool } from '../db/pool.js';

export async function saveCallSignal(
  userId: string,
  target: string,
  signal: Record<string, unknown>
) {
  const callId = signal.callId;
  if (typeof callId !== 'string' || callId.length > 120 || !/^[a-zA-Z0-9_-]+$/.test(callId))
    throw new Error('Invalid call ID');
  if (signal.type === 'offer') {
    if (
      !signal.sdp ||
      typeof signal.sdp !== 'object' ||
      !('sdp' in signal.sdp) ||
      typeof signal.sdp.sdp !== 'string' ||
      signal.sdp.sdp.length > 100000
    )
      throw new Error('Invalid call offer');
    const prior = await pool.query(
      'SELECT caller_user_id,callee_user_id FROM pending_calls WHERE call_id=$1',
      [callId]
    );
    if (
      prior.rowCount &&
      (prior.rows[0].caller_user_id !== userId || prior.rows[0].callee_user_id !== target)
    )
      throw new Error('Call ID already used');
    await pool.query(
      `INSERT INTO pending_calls(call_id,caller_user_id,callee_user_id,offer)
      VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(call_id) DO NOTHING`,
      [callId, userId, target, JSON.stringify({ ...signal, fromUserId: userId })]
    );
    await pool.query(
      `INSERT INTO call_history(caller_user_id,callee_user_id,call_type,outcome,signaling_id)
      VALUES($1,$2,$3,'missed',$4) ON CONFLICT(signaling_id) DO NOTHING`,
      [userId, target, /^m=video/m.test(signal.sdp.sdp) ? 'video' : 'audio', callId]
    );
    return;
  }
  const current = await pool.query(
    `SELECT caller_user_id,callee_user_id FROM call_history WHERE signaling_id=$1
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
  if (signal.type === 'answer' && current.rows[0].callee_user_id === userId) {
    await pool.query(
      `UPDATE call_history SET outcome='answered',answered_at=COALESCE(answered_at,NOW())
      WHERE signaling_id=$1 AND ended_at IS NULL`,
      [callId]
    );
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
