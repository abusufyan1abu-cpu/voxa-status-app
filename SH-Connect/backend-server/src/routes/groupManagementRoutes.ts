import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import type { PoolClient } from 'pg';
import { pool } from '../db/pool.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { sha256 } from '../middleware/auth.js';
import { profilePhoto } from '../services/profilePhoto.js';

export const groupManagementRouter = express.Router();
async function membership(client: PoolClient, id: string, user: string) {
  if (!z.string().uuid().safeParse(id).success) return null;
  const group = await client.query(
    `SELECT g.*,COALESCE(ga.role,'member') AS role
    FROM groups g JOIN group_members gm ON gm.group_id=g.id AND gm.user_id=$2
    LEFT JOIN group_administrators ga ON ga.group_id=g.id AND ga.user_id=$2
    WHERE g.id=$1 FOR UPDATE OF g`,
    [id, user]
  );
  return group.rows[0] ?? null;
}
function admin(role: string) {
  return role === 'owner' || role === 'admin';
}

groupManagementRouter.get('/:groupId', async (req: AuthenticatedRequest, res) => {
  const client = await pool.connect();
  try {
    const group = await membership(client, req.params.groupId, req.auth!.userId);
    if (!group) {
      res.status(404).json({ message: 'Group not found.' });
      return;
    }
    const { invite_token_hash, ...visible } = group;
    res.json({ group: visible });
  } finally {
    client.release();
  }
});

groupManagementRouter.get('/:groupId/events', async (req: AuthenticatedRequest, res) => {
  const client = await pool.connect();
  try {
    if (!await membership(client,req.params.groupId,req.auth!.userId)) {res.status(403).json({message:'Only group members can view member changes.'});return;}
    const result = await client.query(`SELECT e.id,e.event_type AS type,e.created_at AS "createdAt",
      actor.full_name AS "actorName",target.full_name AS "targetName"
      FROM group_events e LEFT JOIN user_profiles actor ON actor.user_id=e.actor_user_id
      LEFT JOIN user_profiles target ON target.user_id=e.target_user_id
      WHERE e.group_id=$1 ORDER BY e.created_at DESC,e.id DESC LIMIT 200`,[req.params.groupId]);
    res.json({events:result.rows});
  } catch {res.status(503).json({message:'Could not load member changes. Try again.'});
  } finally {client.release();}
});

groupManagementRouter.patch('/:groupId', async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(120).optional(),
      description: z.string().max(500).optional(),
      avatarUrl: profilePhoto.nullable().optional(),
      onlyAdminsCanSend: z.boolean().optional(),
      onlyAdminsEditInfo: z.boolean().optional(),
      onlyAdminsAddMembers: z.boolean().optional(),
      memberApproval: z.boolean().optional(),
      allowCalls: z.boolean().optional(),
      restrictedChat: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid group settings.' });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const group = await membership(client, req.params.groupId, req.auth!.userId);
    const data = parsed.data;
    const permissionChange = [
      'onlyAdminsCanSend',
      'onlyAdminsEditInfo',
      'onlyAdminsAddMembers',
      'memberApproval',
      'allowCalls',
      'restrictedChat',
    ].some((key) => key in data);
    if (!group || (!admin(group.role) && (group.only_admins_edit_info || permissionChange))) {
      await client.query('ROLLBACK');
      res.status(403).json({ message: 'Group administrator permission required.' });
      return;
    }
    await client.query(
      `UPDATE groups SET name=COALESCE($2,name),description=COALESCE($3,description),
      avatar_url=CASE WHEN $4 THEN $5 ELSE avatar_url END,
      only_admins_can_send=COALESCE($6,only_admins_can_send),only_admins_edit_info=COALESCE($7,only_admins_edit_info),
      only_admins_add_members=COALESCE($8,only_admins_add_members),member_approval=COALESCE($9,member_approval),
      allow_calls=COALESCE($10,allow_calls),restricted_chat=COALESCE($11,restricted_chat),updated_at=NOW() WHERE id=$1`,
      [
        req.params.groupId,
        data.name ?? null,
        data.description ?? null,
        data.avatarUrl !== undefined,
        data.avatarUrl ?? null,
        data.onlyAdminsCanSend ?? null,
        data.onlyAdminsEditInfo ?? null,
        data.onlyAdminsAddMembers ?? null,
        data.memberApproval ?? null,
        data.allowCalls ?? null,
        data.restrictedChat ?? null,
      ]
    );
    await client.query(
      "INSERT INTO group_events(group_id,actor_user_id,event_type) VALUES($1,$2,'info_updated')",
      [req.params.groupId, req.auth!.userId]
    );
    await client.query('COMMIT');
    res.json({ updated: true });
  } catch {
    await client.query('ROLLBACK');
    res.status(503).json({ message: 'Could not update this group.' });
  } finally {
    client.release();
  }
});

groupManagementRouter.delete(
  '/:groupId/members/:userId',
  async (req: AuthenticatedRequest, res) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const group = await membership(client, req.params.groupId, req.auth!.userId);
      if (
        !group ||
        !admin(group.role) ||
        group.owner_user_id === req.params.userId ||
        !z.string().uuid().safeParse(req.params.userId).success
      ) {
        await client.query('ROLLBACK');
        res
          .status(403)
          .json({
            message:
              'Only an administrator can remove a member. The owner must transfer ownership first.',
          });
        return;
      }
      await client.query('DELETE FROM group_administrators WHERE group_id=$1 AND user_id=$2', [
        group.id,
        req.params.userId,
      ]);
      await client.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [
        group.id,
        req.params.userId,
      ]);
      await client.query('UPDATE groups SET sender_key_epoch=sender_key_epoch+1 WHERE id=$1', [
        group.id,
      ]);
      await client.query(
        "INSERT INTO group_events(group_id,actor_user_id,target_user_id,event_type) VALUES($1,$2,$3,'member_removed')",
        [group.id, req.auth!.userId, req.params.userId]
      );
      await client.query('COMMIT');
      res.json({ removed: true });
    } catch {
      await client.query('ROLLBACK');
      res.status(503).json({ message: 'Could not remove this member.' });
    } finally {
      client.release();
    }
  }
);

groupManagementRouter.post('/:groupId/invite-link', async (req: AuthenticatedRequest, res) => {
  const client = await pool.connect();
  try {
    const group = await membership(client, req.params.groupId, req.auth!.userId);
    if (!group || !admin(group.role)) {
      res.status(403).json({ message: 'Administrator permission required.' });
      return;
    }
    const token = crypto.randomBytes(32).toString('base64url');
    await client.query('UPDATE groups SET invite_token_hash=$2 WHERE id=$1', [
      group.id,
      sha256(token),
    ]);
    res.json({ link: 'voxa://group-invite/' + token });
  } finally {
    client.release();
  }
});

groupManagementRouter.post('/invite/:token', async (req: AuthenticatedRequest, res) => {
  if (!/^[A-Za-z0-9_-]{43}$/.test(req.params.token)) {
    res.sendStatus(404);
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT * FROM groups WHERE invite_token_hash=$1 FOR UPDATE', [
      sha256(req.params.token),
    ]);
    const group = found.rows[0];
    if (!group) {
      await client.query('ROLLBACK');
      res.status(410).json({ message: 'This invitation was reset or expired.' });
      return;
    }
    const blocked = await client.query(
      `SELECT 1 FROM blocked_users WHERE
      (blocker_user_id=$1 AND blocked_user_id=$2) OR(blocker_user_id=$2 AND blocked_user_id=$1)`,
      [req.auth!.userId, group.owner_user_id]
    );
    if (blocked.rowCount) {
      await client.query('ROLLBACK');
      res.sendStatus(403);
      return;
    }
    if (group.member_approval) {
      await client.query(
        `INSERT INTO group_invitations(group_id,invited_user_id,invited_by_user_id,status)
        VALUES($1,$2,$3,'pending') ON CONFLICT(group_id,invited_user_id) DO UPDATE SET status='pending'`,
        [group.id, req.auth!.userId, group.owner_user_id]
      );
    } else {
      await client.query(
        'INSERT INTO group_members(group_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
        [group.id, req.auth!.userId]
      );
    }
    await client.query('COMMIT');
    res.json({ groupId: group.id, approvalRequired: group.member_approval });
  } catch {
    await client.query('ROLLBACK');
    res.status(503).json({ message: 'Could not join this group.' });
  } finally {
    client.release();
  }
});

groupManagementRouter.delete('/:groupId', async (req: AuthenticatedRequest, res) => {
  if (req.body?.confirmDelete !== true) {
    res.status(400).json({ message: 'Confirm group deletion.' });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const group = await membership(client, req.params.groupId, req.auth!.userId);
    if (!group || !admin(group.role)) {
      await client.query('ROLLBACK');
      res.sendStatus(403);
      return;
    }
    await client.query('DELETE FROM groups WHERE id=$1', [group.id]);
    await client.query('COMMIT');
    res.json({ deleted: true });
  } catch {
    await client.query('ROLLBACK');
    res.status(503).json({ message: 'Could not delete the group.' });
  } finally {
    client.release();
  }
});

groupManagementRouter.post(['/:groupId/exit','/:groupId/leave'], async (req: AuthenticatedRequest, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const group = await membership(client, req.params.groupId, req.auth!.userId);
    if (!group) {
      await client.query('ROLLBACK');
      res.sendStatus(404);
      return;
    }
    const user = req.auth!.userId;
    if (group.owner_user_id === user) {
      const successor = await client.query(
        `SELECT gm.user_id FROM group_members gm
        LEFT JOIN group_administrators ga ON ga.group_id=gm.group_id AND ga.user_id=gm.user_id
        WHERE gm.group_id=$1 AND gm.user_id<>$2 ORDER BY (ga.user_id IS NOT NULL) DESC,gm.joined_at LIMIT 1`,
        [group.id, user]
      );
      if (!successor.rowCount) {
        await client.query('DELETE FROM groups WHERE id=$1', [group.id]);
        await client.query('COMMIT');
        res.json({ left: true, groupDeleted: true });
        return;
      }
      const next = successor.rows[0].user_id;
      await client.query('UPDATE groups SET owner_user_id=$2 WHERE id=$1', [group.id, next]);
      await client.query(
        `INSERT INTO group_administrators(group_id,user_id,role,assigned_by)
        VALUES($1,$2,'owner',$3) ON CONFLICT(group_id,user_id) DO UPDATE SET role='owner'`,
        [group.id, next, user]
      );
    }
    await client.query('DELETE FROM group_administrators WHERE group_id=$1 AND user_id=$2', [
      group.id,
      user,
    ]);
    await client.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [
      group.id,
      user,
    ]);
    await client.query('UPDATE groups SET sender_key_epoch=sender_key_epoch+1 WHERE id=$1', [
      group.id,
    ]);
    await client.query(
      "INSERT INTO group_events(group_id,actor_user_id,event_type) VALUES($1,$2,'member_left')",
      [group.id, user]
    );
    await client.query('COMMIT');
    res.json({ left: true });
  } catch {
    await client.query('ROLLBACK');
    res.status(503).json({ message: 'Could not exit the group.' });
  } finally {
    client.release();
  }
});
