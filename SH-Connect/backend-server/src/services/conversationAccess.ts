import type {PoolClient} from 'pg';
import {pool} from '../db/pool.js';
export const conversationMembershipCondition = `(
  (c.type='direct' AND $2::text=ANY(string_to_array(c.direct_pair_key,':')))
  OR (c.type='group' AND EXISTS(SELECT 1 FROM group_members WHERE group_id=c.group_id AND user_id=$2::uuid))
)`;

export async function conversationAccess(userId:string,id:string,db:PoolClient|typeof pool=pool){
  const result=await db.query(`SELECT c.id,c.type,c.group_id,g.restricted_chat FROM conversations c
    LEFT JOIN groups g ON g.id=c.group_id WHERE c.id=$1 AND ${conversationMembershipCondition}`,[id,userId]);
  return result.rows[0]??null;
}
