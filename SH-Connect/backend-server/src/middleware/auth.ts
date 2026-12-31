import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Server as SocketServer } from 'socket.io';
import { config } from '../config/env.js';
import { pool } from '../db/pool.js';
import {authenticatedTraffic} from './trafficGuard.js';
const authenticatedRequests=new WeakSet<object>();

export interface AuthenticatedRequest extends Request {
  auth?: {
    userId: string;
    deviceId: string;
  };
}

export function issueAccessToken(userId: string, deviceId: string): string {
  return jwt.sign({ sub: userId, did: deviceId }, config.jwtAccessSecret, { expiresIn: '15m' });
}

export function issueRefreshToken(): string {
  return crypto.randomBytes(48).toString('hex');
}

export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if(authenticatedRequests.has(req)){next();return;}
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ code: 'UNAUTHORIZED', message: 'Bearer token required.' });
    return;
  }

  const token = header.slice(7);
  try {
    const decoded = jwt.verify(token, config.jwtAccessSecret) as { sub: string; did: string };
    if(typeof decoded.sub!=='string'||typeof decoded.did!=='string')throw new Error('Invalid account claims.');
    const statusRes = await pool.query<{ account_status: string; active_session:boolean }>(
      `SELECT account_status,EXISTS(SELECT 1 FROM auth_sessions s WHERE s.user_id=u.id AND s.device_id=$2 AND s.revoked_at IS NULL AND s.expires_at>NOW()) AS active_session FROM users u WHERE id = $1`,
      [decoded.sub,decoded.did]
    );
    if (!statusRes.rows[0] || statusRes.rows[0].account_status !== 'active') {
      res.status(403).json({ code: 'ACCOUNT_INACTIVE', message: 'Account is suspended or deleted.' });
      return;
    }
    if(!statusRes.rows[0].active_session){res.status(401).json({code:'SESSION_REVOKED',message:'This device session is no longer active.'});return;}
    req.auth = { userId: decoded.sub, deviceId: decoded.did };
    if(!authenticatedTraffic(req,res))return;
    authenticatedRequests.add(req);
    next();
  } catch {
    res.status(401).json({ code: 'INVALID_TOKEN', message: 'Access token invalid or expired.' });
  }
}
export async function activeSocketSession(userId:string,deviceId:string){
  const result=await pool.query(`SELECT 1 FROM users u JOIN auth_sessions s ON s.user_id=u.id
    WHERE u.id=$1 AND u.account_status='active' AND s.device_id=$2 AND s.revoked_at IS NULL AND s.expires_at>NOW()`,[userId,deviceId]);
  return Boolean(result.rowCount);
}

export function disconnectAccountSockets(req: Request, userId: string, shouldDisconnect: (deviceId: string) => boolean): void {
  const io = req.app.get('io') as SocketServer | undefined;
  if (io) disconnectUserSockets(io, userId, shouldDisconnect);
}

export function disconnectUserSockets(io: SocketServer, userId: string, shouldDisconnect: (deviceId: string) => boolean): void {
  const room = io.sockets.adapter.rooms.get(`user:${userId}`);
  if (!room) return;
  for (const socketId of [...room]) {
    const socket = io.sockets.sockets.get(socketId);
    if (socket && shouldDisconnect(socket.data.deviceId)) socket.disconnect(true);
  }
}

export function requireOwnerAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!config.adminPasscode) {
    res.status(503).json({
      code: 'ADMIN_NOT_CONFIGURED',
      message: 'Set ADMIN_PASSCODE in backend environment variables to unlock owner admin access.',
    });
    return;
  }

  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ code: 'ADMIN_UNAUTHORIZED', message: 'Admin bearer token required.' });
    return;
  }

  try {
    const decoded = jwt.verify(header.slice(7), config.jwtAccessSecret) as {
      role?: string;
      sub?: string;
    };
    if (decoded.role !== 'owner_admin') {
      res.status(403).json({ code: 'FORBIDDEN', message: 'Owner administrator privileges required.' });
      return;
    }
    next();
  } catch {
    res.status(401).json({ code: 'ADMIN_TOKEN_INVALID', message: 'Admin session expired.' });
  }
}

export function verifyOwnerPasscode(username: string, passcode: string): boolean {
  if (!config.adminPasscode || username !== config.adminUsername) {
    return false;
  }
  const expected = Buffer.from(config.adminPasscode, 'utf8');
  const supplied = Buffer.from(passcode, 'utf8');
  return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
}
