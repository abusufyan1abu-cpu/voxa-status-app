import {pool} from '../db/pool.js';
export async function statusV2Summaries(viewerId:string,deviceId:string,authors:string[]){
 if(process.env.ZEQU_STATUS_E2EE_ENABLED!=='true'||!authors.length)return new Map<string,{id:string;userId:string;mediaType:string;createdAt:string}>();
 const result=await pool.query<{id:string;userId:string;mediaType:string;createdAt:string}>(`SELECT DISTINCT ON(s.user_id) s.id,s.user_id AS "userId",s.media_type AS "mediaType",s.created_at AS "createdAt" FROM status_updates_v2 s JOIN users u ON u.id=s.user_id
 WHERE s.user_id=ANY($3::uuid[]) AND s.expires_at>NOW() AND u.account_status='active' AND(s.user_id=$1 OR $1=ANY(s.audience_user_ids)) AND s.recipient_envelopes ? ($1::text||':'||$2::text)
 AND NOT EXISTS(SELECT 1 FROM blocked_users b WHERE(b.blocker_user_id=s.user_id AND b.blocked_user_id=$1)OR(b.blocker_user_id=$1 AND b.blocked_user_id=s.user_id)) ORDER BY s.user_id,s.created_at DESC,s.id`,[viewerId,deviceId,authors]);
 return new Map(result.rows.map(row=>[row.userId,row]));
}
