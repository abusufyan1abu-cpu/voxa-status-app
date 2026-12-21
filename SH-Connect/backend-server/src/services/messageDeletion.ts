import {pool} from '../db/pool.js';
import type {Server} from 'socket.io';

export async function deleteOwnMessage(io:Server|undefined,userId:string,messageId:string):Promise<boolean>{
  if(!/^[0-9a-f-]{36}$/i.test(messageId))return false;
  const client=await pool.connect();
  let conversationId:string;
  let recipients:string[];
  try{
    await client.query('BEGIN');
    const updated=await client.query(`UPDATE messages SET deleted_for_everyone=TRUE,
      ciphertext_envelope='{"deletedForEveryone":true}'::jsonb
      WHERE id=$1 AND sender_id=$2 RETURNING conversation_id`,[messageId,userId]);
    if(!updated.rowCount){await client.query('ROLLBACK');return false;}
    conversationId=updated.rows[0].conversation_id;
    await client.query('DELETE FROM encrypted_media WHERE message_id=$1',[messageId]);
    const peers=await client.query(`SELECT id FROM users WHERE id=$2
      UNION SELECT u.id FROM conversations c JOIN users u ON u.id::text=ANY(string_to_array(c.direct_pair_key,':'))
        WHERE c.id=$1 AND c.type='direct'
      UNION SELECT gm.user_id AS id FROM conversations c JOIN group_members gm ON gm.group_id=c.group_id
        WHERE c.id=$1 AND c.type='group'`,[conversationId,userId]);
    recipients=peers.rows.map(row=>row.id);
    await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}
  finally{client.release();}
  io?.to(recipients.map(id=>'user:'+id)).emit('message:deleted',{messageId,conversationId});
  return true;
}
