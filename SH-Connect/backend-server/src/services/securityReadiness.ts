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
