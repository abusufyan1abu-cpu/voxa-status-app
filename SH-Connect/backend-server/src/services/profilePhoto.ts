import { z } from 'zod';

export const profilePhoto = z.string().max(300_000).refine(value => {
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return false;
  const bytes = Buffer.from(match[1], 'base64');
  return bytes.length > 3 && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
}, 'Choose a smaller profile photo.');

// Queries use $1 for the viewer, p for the profile and privacy for its saved settings.
export const visibleProfilePhoto = `CASE WHEN p.user_id = $1 OR (
  NOT EXISTS (SELECT 1 FROM blocked_users b WHERE
    (b.blocker_user_id=$1 AND b.blocked_user_id=p.user_id) OR
    (b.blocker_user_id=p.user_id AND b.blocked_user_id=$1)) AND
  CASE COALESCE(privacy.profile_photo_scope, p.privacy_avatar)
    WHEN 'everyone' THEN TRUE
    WHEN 'contacts' THEN EXISTS (SELECT 1 FROM user_contacts uc WHERE uc.owner_user_id=p.user_id AND uc.contact_user_id=$1)
    WHEN 'except' THEN EXISTS (SELECT 1 FROM user_contacts uc WHERE uc.owner_user_id=p.user_id AND uc.contact_user_id=$1)
      AND NOT EXISTS (SELECT 1 FROM privacy_contact_exceptions x WHERE x.user_id=p.user_id
        AND x.target_user_id=$1 AND x.rule_type='profile_photo' AND x.mode='exclude')
    ELSE FALSE
  END) THEN p.avatar_url END`;
