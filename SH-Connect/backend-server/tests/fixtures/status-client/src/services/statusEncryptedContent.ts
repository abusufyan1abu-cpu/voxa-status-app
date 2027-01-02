import {establishInitiatorSession,establishResponderSession,ratchetEncrypt,ratchetDecrypt,encryptAttachmentBytes,decryptAttachmentBytes,fromBase64,toBase64,type DeviceIdentityState,type PublicPreKeyBundle,type EncryptedMessageEnvelope} from '@/crypto/voxaE2eeProtocol';

export type PrivateStatusContent={version:2;mediaType:'text'|'image'|'video';textContent?:string;backgroundColor?:string;attachment?:{mimeType:string;sizeBytes:number;durationMs?:number;fileKeyB64:string;ivB64:string;ciphertextSha256Hex:string}};
export type StatusRecipient={userId:string;deviceId:string;envelope:EncryptedMessageEnvelope};
export type EncryptedStatusPacket={encryptedContentB64:string;recipients:StatusRecipient[]};
export type StatusContentContext={authorId:string;authorDeviceId:string;clientRequestId:string};
function associatedData(context:StatusContentContext,userId:string,deviceId:string){
 for(const value of [context.authorId,context.authorDeviceId,context.clientRequestId,userId,deviceId])if(!value||value.length>160)throw Error('Invalid encrypted Status context.');
 return new TextEncoder().encode(JSON.stringify(['ZEQU-Status',2,context.authorId,context.authorDeviceId,context.clientRequestId,userId,deviceId]));
}
function decode(bytes:Uint8Array){if(typeof TextDecoder!=='undefined')return new TextDecoder().decode(bytes);let encoded='';for(const byte of bytes)encoded+='%'+byte.toString(16).padStart(2,'0');return decodeURIComponent(encoded);}
function keyEncoding(value:unknown,bytes:number):value is string{return typeof value==='string'&&value.length<256&&fromBase64(value).length===bytes&&toBase64(fromBase64(value))===value;}
function validateReference(value:{fileKeyB64:unknown;ivB64:unknown;ciphertextSha256Hex:unknown}){
 if(!keyEncoding(value.fileKeyB64,32)||!keyEncoding(value.ivB64,12)||typeof value.ciphertextSha256Hex!=='string'||!/^[a-f0-9]{64}$/.test(value.ciphertextSha256Hex))throw Error('Invalid encrypted Status media keys.');
}
function validatedContent(value:PrivateStatusContent):PrivateStatusContent{
 if(!value||value.version!==2||!['text','image','video'].includes(value.mediaType)||typeof value.textContent!=='undefined'&&typeof value.textContent!=='string'||(value.textContent?.length??0)>700)throw Error('Invalid decrypted Status content.');
 if(value.backgroundColor!==undefined&&!/^#[a-fA-F0-9]{6}$/.test(value.backgroundColor))throw Error('Invalid Status background.');
 const result:PrivateStatusContent={version:2,mediaType:value.mediaType};if(value.textContent!==undefined)result.textContent=value.textContent;if(value.backgroundColor!==undefined)result.backgroundColor=value.backgroundColor;
 if(value.mediaType==='text'){if(value.attachment)throw Error('Text Status cannot contain a media attachment.');return result;}
 const attachment=value.attachment;if(!attachment||!Number.isSafeInteger(attachment.sizeBytes)||attachment.sizeBytes<=0||attachment.sizeBytes>(value.mediaType==='image'?50000000:100000000))throw Error('Invalid encrypted Status media size.');
 if(typeof attachment.mimeType!=='string'||!(value.mediaType==='image'?/^image\/(jpeg|jpg|png|webp)$/:/^video\/(mp4|webm|quicktime|3gpp|3gpp2|x-m4v)$/).test(attachment.mimeType))throw Error('Invalid encrypted Status media type.');
 if(value.mediaType==='video'&&(!Number.isFinite(attachment.durationMs)||attachment.durationMs!<=0||attachment.durationMs!>30000))throw Error('Invalid encrypted Status video duration.');
 validateReference(attachment);result.attachment={mimeType:attachment.mimeType,sizeBytes:attachment.sizeBytes,fileKeyB64:attachment.fileKeyB64,ivB64:attachment.ivB64,ciphertextSha256Hex:attachment.ciphertextSha256Hex};if(value.mediaType==='video')result.attachment.durationMs=attachment.durationMs;return result;
}
/** Reuses the application's existing envelope implementation unchanged. No new cipher or KDF. */
export function encryptStatusContent(identity:DeviceIdentityState,context:StatusContentContext,content:PrivateStatusContent,recipients:readonly PublicPreKeyBundle[]):EncryptedStatusPacket{
 const serialized=JSON.stringify(validatedContent(content));if(serialized.length>12000)throw Error('Invalid encrypted Status content.');
 if(!recipients.length||recipients.length>512)throw Error('Invalid Status recipient count.');
 const plain=new TextEncoder().encode(serialized),seen=new Set<string>();
 // Same attachment pattern as ordinary messages: encrypt content once; its key stays inside each encrypted envelope.
 const contentCipher=encryptAttachmentBytes(plain);plain.fill(0);
 const bytes=new TextEncoder().encode(JSON.stringify({version:2,fileKeyB64:contentCipher.fileKeyB64,ivB64:contentCipher.ivB64,ciphertextSha256Hex:contentCipher.ciphertextSha256Hex}));
 try{return {encryptedContentB64:toBase64(contentCipher.encryptedBytes),recipients:recipients.map(bundle=>{
  const id=bundle.userId+':'+bundle.deviceId;if(seen.has(id))throw Error('Duplicate Status recipient device.');seen.add(id);
  const started=establishInitiatorSession(identity,bundle);
  const {envelope}=ratchetEncrypt(started.session,identity.identityDhPubB64,bytes,associatedData(context,bundle.userId,bundle.deviceId),{ephemeralPubB64:started.ephemeralPubB64,usedOneTimePreKeyId:started.usedOneTimePreKeyId});
  return {userId:bundle.userId,deviceId:bundle.deviceId,envelope};
 })};}finally{bytes.fill(0);}
}
export function decryptStatusContent(identity:DeviceIdentityState,context:StatusContentContext,recipient:StatusRecipient,encryptedContentB64:string,trustedSenderIdentityDhPubB64:string):PrivateStatusContent{
 if(typeof encryptedContentB64!=='string'||encryptedContentB64.length<24||encryptedContentB64.length>20000||recipient.envelope.ciphertextB64.length>4096)throw Error('Invalid encrypted Status packet.');
 if(recipient.envelope.senderIdentityDhPubB64!==trustedSenderIdentityDhPubB64)throw Error('Status encryption identity changed. Verify this contact before opening.');
 const session=establishResponderSession(identity,context.authorId,context.authorDeviceId,recipient.envelope);
 const {plaintext}=ratchetDecrypt(session,recipient.envelope,associatedData(context,recipient.userId,recipient.deviceId));
 try{const reference=JSON.parse(decode(plaintext)) as {version?:number;fileKeyB64:string;ivB64:string;ciphertextSha256Hex:string};if(reference.version!==2)throw Error('Invalid encrypted Status packet.');validateReference(reference);
 const content=decryptAttachmentBytes(fromBase64(encryptedContentB64),reference.fileKeyB64,reference.ivB64,reference.ciphertextSha256Hex);
 let value:PrivateStatusContent;try{value=JSON.parse(decode(content)) as PrivateStatusContent;}finally{content.fill(0);}
  return validatedContent(value);
 }finally{plaintext.fill(0);}
}
