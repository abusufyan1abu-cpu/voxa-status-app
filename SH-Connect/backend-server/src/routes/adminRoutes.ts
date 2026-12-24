import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import type { Server as SocketServer } from 'socket.io';
import { z } from 'zod';
import { config, isEmailConfigured, isSmtpConfigured } from '../config/env.js';
import { checkDatabaseHealth, pool } from '../db/pool.js';
import { requireOwnerAdmin, verifyOwnerPasscode } from '../middleware/auth.js';
import { broadcastQueue, redisConnection } from '../services/broadcastQueue.js';
import { turnProvider } from '../services/turnService.js';

async function readQueueHealth() {
  const unavailable = { waiting: null, active: null, failed: null };
  if (!process.env.REDIS_URL && redisConnection.status !== 'ready') {
    return { ...unavailable, status: 'not_configured' };
  }
  if (redisConnection.status !== 'ready') {
    return { ...unavailable, status: 'unavailable' };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const counts = await Promise.race([
      broadcastQueue.getJobCounts('waiting', 'active', 'failed'),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Queue status timed out.')), 1500);
      }),
    ]);
    return { ...counts, status: 'connected' };
  } catch {
    return { ...unavailable, status: 'unavailable' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const adminRouter = express.Router();

adminRouter.post('/login', (req, res) => {
  const schema = z.object({ username: z.string(), passcode: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Username and passcode required.' });
    return;
  }

  if (!verifyOwnerPasscode(parsed.data.username, parsed.data.passcode)) {
    res.status(401).json({ message: 'Invalid owner administrator credentials.' });
    return;
  }

  const token = jwt.sign({ sub: parsed.data.username, role: 'owner_admin' }, config.jwtAccessSecret, {
    expiresIn: '4h',
  });
  void pool.query("INSERT INTO security_audit_logs(event_type) VALUES('owner_admin_login')").catch(()=>console.warn('VOXA could not record an administrator audit event.'));
  res.json({ token });
});

adminRouter.use(requireOwnerAdmin);
adminRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
adminRouter.use((req,res,next)=>{
  if(!['GET','HEAD','OPTIONS'].includes(req.method))res.once('finish',()=>{
    if(res.statusCode<400)void pool.query('INSERT INTO security_audit_logs(event_type,metadata_json) VALUES($1,$2::jsonb)',
      ['owner_admin_action',JSON.stringify({method:req.method,route:String(req.route?.path??'admin').slice(0,100),status:res.statusCode})]).catch(()=>console.warn('VOXA could not record an administrator audit event.'));
  });
  next();
});
adminRouter.get('/group-reports',async(_req,res)=>{
  const result=await pool.query('SELECT id,group_id AS "groupId",group_name AS "groupName",reason,detail,status,created_at AS "createdAt" FROM group_reports ORDER BY created_at DESC LIMIT 100');
  res.json({reports:result.rows});
});
adminRouter.patch('/group-reports/:id',async(req,res)=>{
  const parsed=z.object({status:z.enum(['reviewed','action_taken','dismissed'])}).safeParse(req.body);
  if(!parsed.success||!z.string().uuid().safeParse(req.params.id).success){res.status(400).json({message:'Invalid report review.'});return;}
  const result=await pool.query('UPDATE group_reports SET status=$2 WHERE id=$1 RETURNING id',[req.params.id,parsed.data.status]);
  res.status(result.rowCount?200:404).json({updated:Boolean(result.rowCount)});
});

// Note: Intentionally provides zero access to private user message bodies
adminRouter.get('/overview', async (_req, res) => {
  const [dbHealthy, userStats, deviceStats, msgCount, reportRows, queueCounts] = await Promise.all([
    checkDatabaseHealth(),
    pool.query<{ total: number; active: number; suspended: number }>(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE account_status = 'active')::int AS active,
              COUNT(*) FILTER (WHERE account_status = 'suspended')::int AS suspended
       FROM users`
    ),
    pool.query<{ connected: number }>(`SELECT COUNT(*)::int AS connected FROM devices`),
    pool.query<{ total_messages: number }>(`SELECT COUNT(*)::int AS total_messages FROM messages`),
    pool.query(
      `SELECT r.id, r.reported_user_id AS "reportedUserId", u.username AS "reportedUsername",
              r.reason, r.status, r.created_at AS "createdAt", u.account_status AS "accountStatus"
       FROM user_reports r
       JOIN users u ON u.id = r.reported_user_id
       ORDER BY r.created_at DESC LIMIT 50`
    ),
    readQueueHealth(),
  ]);

  const totalMem = os.totalmem();
  const freeMem = os.freemem();

  res.json({
    serverStatus: 'online',
    databaseStatus: dbHealthy ? 'connected' : 'offline',
    otpDeliveryStatus: isEmailConfigured() ? 'email_configured' : 'awaiting_email_credentials',
    smtpStatus: isSmtpConfigured() ? 'smtp_configured' : 'awaiting_smtp_credentials',
    callSignalingStatus: turnProvider() ? `${turnProvider()}_configured` : 'stun_only_or_unconfigured',
    broadcastDelivery: { engine: 'postgresql', redisWorkerUsed: false },
    totalUsers: userStats.rows[0]?.total || 0,
    activeUsers: userStats.rows[0]?.active || 0,
    suspendedUsers: userStats.rows[0]?.suspended || 0,
    connectedDevices: deviceStats.rows[0]?.connected || 0,
    totalMessagesProcessed: msgCount.rows[0]?.total_messages || 0,
    broadcastQueue: queueCounts,
    generatedAt: new Date().toISOString(),
    system: {
      cpuLoad1m: os.loadavg()[0],
      memoryUsedPercent: Math.round(((totalMem - freeMem) / totalMem) * 100),
    },
    abuseReports: reportRows.rows,
  });
});

// A bounded, isolated write/read/cleanup probe. No customer keys or jobs are touched.
adminRouter.post('/integrations/redis-test', async (_req, res) => {
  if (!process.env.REDIS_URL || redisConnection.status !== 'ready') {
    res.status(503).json({ verified: false, message: 'Redis is not connected.' });
    return;
  }
  const key = `zevq:diagnostic:${randomUUID()}`;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      redisConnection.multi().set(key, 'probe', 'EX', 30).get(key).del(key).exec(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 3000); }),
    ]);
    if (!result || result.some(([error]) => error) || result[0][1] !== 'OK' || result[1][1] !== 'probe' || result[2][1] !== 1) {
      throw new Error('Redis probe failed.');
    }
    res.json({ verified: true, checks: ['write', 'read', 'cleanup'], testedAt: new Date().toISOString() });
  } catch {
    res.status(503).json({ verified: false, message: 'Redis verification failed. Please retry.' });
  } finally { if (timer) clearTimeout(timer); }
});

adminRouter.get('/users', async (req, res) => {
  const parsed = z.object({
    q: z.string().trim().max(200).default(''),
    status: z.enum(['all', 'active', 'suspended', 'deleted']).default('all'),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  }).safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid user search or pagination.' });
    return;
  }
  const { q, status, page, pageSize } = parsed.data;
  const filter = `($1 = '' OR POSITION(LOWER($1) IN LOWER(CONCAT_WS(' ',
    u.username, u.email, u.phone_e164, p.full_name))) > 0)
    AND ($2 = 'all' OR u.account_status = $2)`;
  const result = await pool.query(
    `SELECT u.id, u.username, u.email, u.phone_e164 AS "phoneNumber",
       p.full_name AS "fullName", u.account_status AS status,
       u.created_at AS "createdAt",
       (SELECT COUNT(*)::int FROM devices d WHERE d.user_id = u.id) AS "registeredDevices"
     FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE ${filter}
     ORDER BY u.created_at DESC, u.id DESC LIMIT $3 OFFSET $4`,
    [q, status, pageSize, (page - 1) * pageSize]
  );
  const count = await pool.query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM users u
     LEFT JOIN user_profiles p ON p.user_id = u.id WHERE ${filter}`,
    [q, status]
  );
  res.json({ users: result.rows, total: count.rows[0].total, page, pageSize });
});

adminRouter.post('/users/:userId/suspend', async (req, res) => {
  const schema = z.object({ suspend: z.boolean(), expectedStatus: z.enum(['active', 'suspended']).optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !z.string().uuid().safeParse(req.params.userId).success) {
    res.status(400).json({ message: 'A valid user ID and suspend boolean are required.' });
    return;
  }
  const result = await pool.query(
    `UPDATE users SET account_status = $1, updated_at = NOW()
     WHERE id = $2 AND account_status <> 'deleted'
       AND ($3::text IS NULL OR account_status = $3)
     RETURNING id, account_status AS status`, [
    parsed.data.suspend ? 'suspended' : 'active',
    req.params.userId,
    parsed.data.expectedStatus ?? null,
  ]);
  if (!result.rowCount) {
    const existing = await pool.query('SELECT account_status FROM users WHERE id = $1', [req.params.userId]);
    res.status(existing.rowCount ? 409 : 404).json({
      message: existing.rowCount ? 'The account changed or was deleted. Refresh the user list.' : 'User not found.',
    });
    return;
  }
  if (parsed.data.suspend) {
    const io = req.app.get('io') as SocketServer | undefined;
    io?.in(`user:${req.params.userId}`).disconnectSockets(true);
  }
  res.json({ updated: true, user: result.rows[0] });
});

adminRouter.get('/backups', (_req, res) => {
  fs.mkdirSync(config.backupDir, { recursive: true });
  const files = fs.readdirSync(config.backupDir).map((name) => {
    const stat = fs.statSync(path.join(config.backupDir, name));
    return { fileName: name, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() };
  });
  res.json({ backups: files });
});
