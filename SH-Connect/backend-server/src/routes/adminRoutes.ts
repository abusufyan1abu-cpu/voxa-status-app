import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config, isEmailConfigured, isSmtpConfigured } from '../config/env.js';
import { checkDatabaseHealth, pool } from '../db/pool.js';
import { requireOwnerAdmin, verifyOwnerPasscode } from '../middleware/auth.js';
import { broadcastQueue } from '../services/broadcastQueue.js';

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
    pool.query<{ total: number; active: number }>(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE account_status = 'active')::int AS active
       FROM users`
    ),
    pool.query<{ connected: number }>(`SELECT COUNT(*)::int AS connected FROM devices`),
    pool.query<{ total_messages: number }>(`SELECT COUNT(*)::int AS total_messages FROM messages`),
    pool.query(
      `SELECT r.id, r.reported_user_id AS "reportedUserId", u.username AS "reportedUsername",
              r.reason, r.status, r.created_at AS "createdAt"
       FROM user_reports r
       JOIN users u ON u.id = r.reported_user_id
       ORDER BY r.created_at DESC LIMIT 50`
    ),
    broadcastQueue.getJobCounts().catch(() => ({ waiting: 0, active: 0, failed: 0 })),
  ]);

  const totalMem = os.totalmem();
  const freeMem = os.freemem();

  res.json({
    serverStatus: 'online',
    databaseStatus: dbHealthy ? 'connected' : 'offline',
    otpDeliveryStatus: isEmailConfigured() ? 'email_configured' : 'awaiting_email_credentials',
    smtpStatus: isSmtpConfigured() ? 'smtp_configured' : 'awaiting_smtp_credentials',
    callSignalingStatus: config.turnServerUrl ? 'coturn_configured' : 'stun_only_or_unconfigured',
    totalUsers: userStats.rows[0]?.total || 0,
    activeUsers: userStats.rows[0]?.active || 0,
    connectedDevices: deviceStats.rows[0]?.connected || 0,
    totalMessagesProcessed: msgCount.rows[0]?.total_messages || 0,
    broadcastQueue: queueCounts,
    system: {
      cpuLoad1m: os.loadavg()[0],
      memoryUsedPercent: Math.round(((totalMem - freeMem) / totalMem) * 100),
    },
    abuseReports: reportRows.rows,
  });
});

adminRouter.post('/users/:userId/suspend', async (req, res) => {
  const schema = z.object({ suspend: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'suspend boolean required.' });
    return;
  }
  await pool.query(`UPDATE users SET account_status = $1, updated_at = NOW() WHERE id = $2`, [
    parsed.data.suspend ? 'suspended' : 'active',
    req.params.userId,
  ]);
  res.json({ updated: true });
});

adminRouter.get('/backups', (_req, res) => {
  fs.mkdirSync(config.backupDir, { recursive: true });
  const files = fs.readdirSync(config.backupDir).map((name) => {
    const stat = fs.statSync(path.join(config.backupDir, name));
    return { fileName: name, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() };
  });
  res.json({ backups: files });
});
