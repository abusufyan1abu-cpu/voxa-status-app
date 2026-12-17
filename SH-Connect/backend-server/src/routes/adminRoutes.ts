import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config, isMetaWhatsAppConfigured, isSmtpConfigured } from '../config/env.js';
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
  res.json({ token });
});

adminRouter.use(requireOwnerAdmin);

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
    otpDeliveryStatus: isMetaWhatsAppConfigured() ? 'meta_configured' : 'awaiting_meta_credentials',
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
