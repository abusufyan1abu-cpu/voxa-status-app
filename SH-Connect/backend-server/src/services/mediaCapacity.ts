import type {PoolClient} from 'pg';
const megabyte=1024*1024;
function budget(value:string|undefined,fallback:number){const number=Number(value);return Number.isSafeInteger(number)&&number>=20*megabyte?number:fallback;}
export class MediaCapacityError extends Error{constructor(){super('Temporary media storage is full. Please retry later.');}}
export async function assertMediaCapacity(client:PoolClient,userId:string,incomingBytes:number){
  await client.query("SELECT pg_advisory_xact_lock(hashtext('voxa-temporary-media-budget'))");
  const result=await client.query(`SELECT COALESCE(SUM(bytes),0)::text AS total,
    COALESCE(SUM(bytes) FILTER(WHERE owner=$1::uuid),0)::text AS owned FROM (
      SELECT owner_user_id AS owner,octet_length(ciphertext)::bigint AS bytes FROM encrypted_media WHERE expires_at>NOW()
      UNION ALL SELECT user_id AS owner,octet_length(status_media_bytes)::bigint AS bytes FROM status_updates WHERE expires_at>NOW() AND status_media_bytes IS NOT NULL
    ) media`,[userId]);
  if(Number(result.rows[0].owned)+incomingBytes>budget(process.env.VOXA_MEDIA_USER_BYTES,256*megabyte)||
    Number(result.rows[0].total)+incomingBytes>budget(process.env.VOXA_MEDIA_TOTAL_BYTES,512*megabyte))throw new MediaCapacityError();
}
