import type {Pool} from 'pg';

/** Public health exposes only a scoped boolean, never rows, credentials or users. */
export async function hasSessionRevocationSchema(db:Pick<Pool,'query'>):Promise<boolean>{
 try{
  const result=await db.query<{ready:boolean}>(`SELECT
   EXISTS(SELECT 1 FROM voxa_schema_migrations WHERE version='010_socket_revocations')
   AND (SELECT COUNT(*)=2 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled IN ('O','A')
     AND ((tgrelid='auth_sessions'::regclass AND tgname='voxa_session_revocation_notice')
       OR (tgrelid='users'::regclass AND tgname='voxa_account_revocation_notice'))) AS ready`);
  return result.rows[0]?.ready===true;
 }catch{return false;}
}

/** Schema metadata only: no customer content, public keys or account rows. */
export async function hasStatusEncryptionSchema(db:Pick<Pool,'query'>):Promise<boolean>{
 try{
  const result=await db.query<{ready:boolean}>(`SELECT
   EXISTS(SELECT 1 FROM voxa_schema_migrations WHERE version='011_status_e2ee_v2')
   AND to_regclass('public.status_e2ee_device_keys') IS NOT NULL
   AND to_regclass('public.status_updates_v2') IS NOT NULL
   AND to_regclass('public.status_e2ee_intents') IS NOT NULL
   AND to_regclass('public.status_viewers_v2') IS NOT NULL AS ready`);
  return result.rows[0]?.ready===true;
 }catch{return false;}
}
