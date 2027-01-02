import express from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { visibleProfilePhoto } from '../services/profilePhoto.js';
import {uploadGuard,admitLargeMediaDownload} from '../middleware/trafficGuard.js';
import {assertMediaCapacity} from '../services/mediaCapacity.js';
import {mediaUploadParser,cleanupUploadedFile,uploadedFileSignal} from '../services/mediaUploadPolicy.js';
import {checkStatusMediaSize,inspectStatusVideo,StatusMediaError,STATUS_PHOTO_MAX_BYTES} from '../services/statusMediaPolicy.js';
import {fileSignature,stageMediaBytes,streamMediaBytes} from '../services/mediaByteStream.js';

export const statusRouter = express.Router();
statusRouter.use('/status', requireAuth);

// Old statuses keep their existing privacy rules. New statuses keep their audience at publication.
export const statusVisible = `s.expires_at > NOW()
 AND NOT EXISTS (SELECT 1 FROM blocked_users b
   WHERE (b.blocker_user_id = s.user_id AND b.blocked_user_id = $1)
      OR (b.blocker_user_id = $1 AND b.blocked_user_id = s.user_id))
 AND (s.user_id = $1 OR $1 = ANY(s.audience_user_ids) OR (s.audience_user_ids IS NULL AND (
   (COALESCE(ups.status_scope, 'contacts') IN ('contacts', 'except')
     AND EXISTS (SELECT 1 FROM user_contacts uc WHERE uc.owner_user_id = s.user_id AND uc.contact_user_id = $1)
     AND (COALESCE(ups.status_scope, 'contacts') <> 'except' OR NOT EXISTS (
       SELECT 1 FROM privacy_contact_exceptions ex WHERE ex.user_id = s.user_id AND ex.rule_type = 'status' AND ex.mode = 'exclude' AND ex.target_user_id = $1)))
   OR (ups.status_scope = 'only_with' AND EXISTS (
       SELECT 1 FROM privacy_contact_exceptions inc WHERE inc.user_id = s.user_id AND inc.rule_type = 'status' AND inc.mode = 'include' AND inc.target_user_id = $1)))))`;
const statusAudienceSchema = z.object({ scope: z.enum(['contacts', 'except', 'only_with']), ids: z.array(z.string().uuid()).max(100) });

export async function readStatusAudience(client: PoolClient, userId: string) {
  const pref = await client.query<{ status_scope: 'contacts' | 'except' | 'only_with' }>(
    'SELECT status_scope FROM user_privacy_settings WHERE user_id=$1', [userId]);
  const scope = pref.rows[0]?.status_scope ?? 'contacts';
  const contacts = await client.query<{ id: string; name: string; selected: boolean }>(`SELECT DISTINCT ON (uc.contact_user_id)
    uc.contact_user_id AS id, uc.saved_name AS name, EXISTS (SELECT 1 FROM privacy_contact_exceptions e
      WHERE e.user_id=$1 AND e.rule_type='status' AND e.target_user_id=uc.contact_user_id AND e.mode=$2) AS selected
    FROM user_contacts uc WHERE uc.owner_user_id=$1 AND uc.contact_user_id IS NOT NULL AND uc.contact_user_id<>$1
      AND NOT EXISTS (SELECT 1 FROM blocked_users b WHERE (b.blocker_user_id=$1 AND b.blocked_user_id=uc.contact_user_id)
         OR (b.blocked_user_id=$1 AND b.blocker_user_id=uc.contact_user_id))
    ORDER BY uc.contact_user_id, uc.saved_name`, [userId, scope === 'only_with' ? 'include' : 'exclude']);
  const selectedIds = scope === 'contacts' ? [] : contacts.rows.filter(c => c.selected).map(c => c.id);
  const recipientIds = contacts.rows.filter(c => scope === 'contacts' || (scope === 'except' ? !c.selected : c.selected)).map(c => c.id);
  return {scope, selectedIds, recipientIds, contacts: contacts.rows.map(({id,name}) => ({id,name}))};
}

statusRouter.get('/status/audience', async (req: AuthenticatedRequest, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const {scope, selectedIds, contacts} = await readStatusAudience(client, req.auth!.userId);
    await client.query('COMMIT');
    res.json({scope, ids:selectedIds, contacts});
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({message:'Could not load status privacy.'});
  } finally { client.release(); }
});

statusRouter.put('/status/audience', async (req: AuthenticatedRequest, res) => {
  const parsed = statusAudienceSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({message:'Invalid status audience.'}); return; }
  const {scope, ids} = parsed.data;
  const selected = scope === 'contacts' ? [] : [...new Set(ids)].sort();
  const userId = req.auth!.userId;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await readStatusAudience(client, userId);
    const allowed = new Set(current.contacts.map(c => c.id));
    if ((scope === 'only_with' && !selected.length) || selected.some(id => !allowed.has(id))) {
      await client.query('ROLLBACK');
      res.status(400).json({message:'Select eligible contacts for this audience.'}); return;
    }
    await client.query(`INSERT INTO user_privacy_settings (user_id,status_scope) VALUES ($1,$2)
      ON CONFLICT (user_id) DO UPDATE SET status_scope=excluded.status_scope`, [userId,scope]);
    await client.query(`DELETE FROM privacy_contact_exceptions WHERE user_id=$1 AND rule_type='status'`, [userId]);
    await client.query(`INSERT INTO privacy_contact_exceptions (user_id,rule_type,target_user_id,mode)
      SELECT $1,'status',id,$3 FROM unnest($2::uuid[]) AS selected(id)`, [userId,selected,scope==='only_with'?'include':'exclude']);
    await client.query('COMMIT');
    res.json({scope,ids:selected,contacts:current.contacts});
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({message:'Could not save status privacy.'});
  } finally { client.release(); }
});

function statusMime(bytes: Buffer) {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (bytes.length > 12 && bytes.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4';
  return null;
}

statusRouter.get('/status', async (req: AuthenticatedRequest, res) => {
  const viewerId = req.auth!.userId;
  const rows = await pool.query(
    `SELECT s.id, s.user_id AS "userId", p.full_name AS "authorName",
            ${visibleProfilePhoto} AS "authorAvatar", s.media_type AS "mediaType",
            s.text_content AS "textContent", CASE WHEN s.status_media_mime IS NOT NULL
              THEN '/api/v1/status/' || s.id || '/media' ELSE s.media_url END AS "mediaUrl",
            s.background_color AS "backgroundColor", s.created_at AS "createdAt",
            s.expires_at AS "expiresAt",
            EXISTS(SELECT 1 FROM status_viewers seen WHERE seen.status_id=s.id AND seen.viewer_user_id=$1) AS viewed,
            (SELECT COUNT(*)::int FROM status_viewers sv WHERE sv.status_id = s.id AND sv.viewer_user_id<>s.user_id) AS "viewCount"
     FROM status_updates s
     JOIN user_profiles p ON p.user_id = s.user_id
     LEFT JOIN user_privacy_settings privacy ON privacy.user_id = s.user_id
     LEFT JOIN user_privacy_settings ups ON ups.user_id = s.user_id
     WHERE ${statusVisible}
     ORDER BY s.created_at DESC`,
    [viewerId]
  );
  res.json({ statuses: rows.rows });
});

statusRouter.post('/status',(req,res,next)=>{
  if(process.env.ZEQU_STATUS_E2EE_REQUIRED==='true'){res.status(426).json({code:'STATUS_E2EE_UPGRADE_REQUIRED',message:'Update ZEQU to share an encrypted Status. Plaintext publication is disabled.'});return;}next();
},uploadGuard,mediaUploadParser(false,STATUS_PHOTO_MAX_BYTES), async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    mediaType: z.enum(['text', 'image', 'video']),
    textContent: z.string().trim().max(700).optional(),
    backgroundColor: z.string().regex(/^#[a-f0-9]{6}$/i).optional(),
    expectedAudience: z.string().max(4096).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid status payload.' });
    return;
  }
  const d = parsed.data;
  const file = req.file;
  const mime = file?.path ? statusMime(await fileSignature(file.path)) : null;
  if (d.mediaType === 'text' ? (!d.textContent || file) :
      !mime?.startsWith(d.mediaType === 'image' ? 'image/' : 'video/')) {
    res.status(400).json({ message: 'Choose a JPEG, PNG, WebP or MP4, or enter a text status.' }); return;
  }
  if(file&&d.mediaType!=='text'){
    try{checkStatusMediaSize(d.mediaType,file.size);if(d.mediaType==='video')await inspectStatusVideo(file.path,uploadedFileSignal(req));}
    catch(error){await cleanupUploadedFile(req);if(!res.destroyed)res.status(error instanceof StatusMediaError?error.status:400).json({message:error instanceof StatusMediaError?error.message:'Could not verify Status video.'});return;}
  }
  const userId = req.auth!.userId;
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    if(file)await assertMediaCapacity(client,userId,file.size);
    const audience = await readStatusAudience(client, userId);
    const fingerprint = JSON.stringify([audience.scope, audience.selectedIds]);
    if ((d.expectedAudience && d.expectedAudience !== fingerprint) || (d.mediaType !== 'text' && !d.expectedAudience) ||
        (audience.scope === 'only_with' && !audience.recipientIds.length)) {
      await client.query('ROLLBACK');
      res.status(409).json({ message: 'Confirm the current status audience before publishing.' }); return;
    }
    if(file)await stageMediaBytes(client,file.path,file.size,uploadedFileSignal(req));
    const inserted = file ? await client.query(
      `INSERT INTO status_updates (user_id,media_type,text_content,background_color,audience_user_ids,status_media_bytes,status_media_mime)
       SELECT $1,$2,$3,$4,$5::uuid[],bytes,$6 FROM pg_temp.zequ_upload_payload RETURNING id`,
      [userId,d.mediaType,d.textContent||null,d.backgroundColor||null,audience.recipientIds,mime]) : await client.query(
      `INSERT INTO status_updates (user_id,media_type,text_content,background_color,audience_user_ids) VALUES($1,$2,$3,$4,$5::uuid[]) RETURNING id`,
      [userId,d.mediaType,d.textContent||null,d.backgroundColor||null,audience.recipientIds]);
    await client.query('COMMIT');
    res.status(201).json(inserted.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    if(!res.destroyed)res.status(500).json({ message: 'Could not save your status.' });
  } finally { client.release(); await cleanupUploadedFile(req); }
});

statusRouter.get('/status/:id/media', async (req: AuthenticatedRequest, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) { res.sendStatus(404); return; }
  const result = await pool.query<{ size:number; mime:string }>(`SELECT octet_length(s.status_media_bytes) AS size, s.status_media_mime AS mime
    FROM status_updates s LEFT JOIN user_privacy_settings ups ON ups.user_id = s.user_id
    WHERE s.id = $2 AND s.status_media_mime IS NOT NULL AND ${statusVisible}`, [req.auth!.userId, id.data]);
  const media = result.rows[0];
  if (!media) { res.sendStatus(404); return; }
  if(!admitLargeMediaDownload(req,res,media.size))return;
  res.set('Cache-Control', 'private, no-store').type(media.mime);
  const range = req.range(media.size);
  let start=0,end=media.size-1;
  if (range === -1) {
    res.set('Content-Range', `bytes */${media.size}`).sendStatus(416);return;
  } else if (range && typeof range !== 'number' && range.type === 'bytes' && range.length === 1) {
    ({start,end}=range[0]);
    res.set('Accept-Ranges', 'bytes').set('Content-Range', `bytes ${start}-${end}/${media.size}`).status(206);
  } else {
    res.set('Accept-Ranges', 'bytes');
  }
  const client=await pool.connect();try{await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await streamMediaBytes(req,res,client,'status',id.data,media.size,start,end);await client.query('COMMIT');}catch{await client.query('ROLLBACK').catch(()=>{});if(res.headersSent)res.destroy();else if(!res.destroyed)res.status(503).json({message:'Status media is temporarily unavailable.'});}finally{client.release();}
});

statusRouter.delete('/status/:id', async (req: AuthenticatedRequest, res) => {
  await pool.query(`DELETE FROM status_updates WHERE id = $1 AND user_id = $2`, [
    req.params.id,
    req.auth!.userId,
  ]);
  res.json({ deleted: true });
});

statusRouter.post('/status/:id/view',async(req:AuthenticatedRequest,res)=>{
 const id=z.string().uuid().safeParse(req.params.id);if(!id.success){res.sendStatus(404);return;}
 const result=await pool.query(`WITH allowed AS (
 SELECT s.id,s.user_id FROM status_updates s LEFT JOIN user_privacy_settings ups ON ups.user_id=s.user_id
 WHERE s.id=$2 AND ${statusVisible}), inserted AS (
 INSERT INTO status_viewers(status_id,viewer_user_id) SELECT id,$1 FROM allowed WHERE user_id<>$1
 ON CONFLICT DO NOTHING RETURNING status_id)
 SELECT EXISTS(SELECT 1 FROM allowed) AS allowed,
 (EXISTS(SELECT 1 FROM inserted) OR EXISTS(SELECT 1 FROM status_viewers WHERE status_id=$2 AND viewer_user_id=$1)) AS recorded`,[req.auth!.userId,id.data]);
 if(!result.rows[0]?.allowed){res.sendStatus(404);return;}
 res.json({recorded:result.rows[0].recorded});
});

statusRouter.get('/status/:id/viewers',async(req:AuthenticatedRequest,res)=>{
 const id=z.string().uuid().safeParse(req.params.id),page=z.coerce.number().int().min(0).max(200).safeParse(req.query.page??0);
 if(!id.success||!page.success){res.sendStatus(404);return;}
 const owner=req.auth!.userId;
 const found=await pool.query('SELECT id FROM status_updates WHERE id=$1 AND user_id=$2 AND expires_at>NOW()',[id.data,owner]);
 if(!found.rowCount){res.sendStatus(404);return;}
 const count=await pool.query('SELECT COUNT(*)::int AS total FROM status_viewers WHERE status_id=$1 AND viewer_user_id<>$2',[id.data,owner]);
 const list=await pool.query(`SELECT sv.viewer_user_id AS "userId",p.full_name AS name,${visibleProfilePhoto} AS "avatarUrl",sv.viewed_at AS "viewedAt"
 FROM status_viewers sv JOIN user_profiles p ON p.user_id=sv.viewer_user_id
 LEFT JOIN user_privacy_settings privacy ON privacy.user_id=p.user_id
 WHERE sv.status_id=$2 AND sv.viewer_user_id<>$1 ORDER BY sv.viewed_at DESC,sv.viewer_user_id LIMIT 50 OFFSET $3`,[owner,id.data,page.data*50]);
 const total=count.rows[0]?.total??0;res.json({viewers:list.rows,total,page:page.data,hasMore:(page.data+1)*50<total});
});
