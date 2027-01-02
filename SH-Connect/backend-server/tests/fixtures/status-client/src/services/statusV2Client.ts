import {encryptStatusContent,decryptStatusContent,type PrivateStatusContent,type EncryptedStatusPacket,type StatusContentContext,type StatusRecipient} from './statusEncryptedContent';
import type {DeviceIdentityState,PublicPreKeyBundle} from '@/crypto/voxaE2eeProtocol';
import type {StatusItem} from '@/types/models';

export type StatusAsset={uri:string;mimeType:string;sizeBytes:number;durationMs?:number};
type Attachment=NonNullable<PrivateStatusContent['attachment']>;
export type StatusDraft={version:2;expiresAt:number;inputSignature:string;context:StatusContentContext;packet:EncryptedStatusPacket;encryptedUri?:string};
export type EncryptedStatusRow=Omit<StatusItem,'textContent'|'backgroundColor'> & {authorDeviceId:string;clientRequestId:string;encryptedContentB64:string;envelope:StatusRecipient['envelope'];authorPublicIdentity:{identityDhPubB64:string;identitySignPubB64:string}};
export interface StatusV2Ports {
 userId:string;deviceId:string;current:()=>boolean;
 request:<T>(path:string,options?:RequestInit)=>Promise<T>;
 identity:()=>Promise<DeviceIdentityState>;
 trust:(entries:Array<{userId:string;deviceId:string;identityDhPubB64:string;identitySignPubB64:string}>)=>Promise<void>;
 readDraft:(id:string)=>Promise<StatusDraft|null>;saveDraft:(id:string,draft:StatusDraft)=>Promise<void>;removeDraft:(id:string)=>Promise<void>;
 encryptMedia:(asset:StatusAsset,signal?:AbortSignal)=>Promise<{uri:string;attachment:Attachment}>;
 removeFile:(uri:string)=>Promise<void>;
}
/** Binds all operations to their original account/session; never falls back to v1 publication. */
export function createStatusV2Client(ports:StatusV2Ports){
 let registration:Promise<DeviceIdentityState>|undefined;const publishing=new Map<string,Promise<{id:string}>>();
 const check=(signal?:AbortSignal)=>{if(!ports.current()||signal?.aborted)throw Error('Status operation stopped because its session ended or it was cancelled.');};
 const request=async<T>(path:string,options?:RequestInit)=>{check(options?.signal??undefined);const result=await ports.request<T>('/api/v1/status/v2'+path,options);check(options?.signal??undefined);return result;};
 const ready=()=>registration??(registration=(async()=>{check();const identity=await ports.identity();check();
  const publicFields={identityDhPubB64:identity.identityDhPubB64,identitySignPubB64:identity.identitySignPubB64,signedPreKeyId:identity.signedPreKeyId,signedPreKeyPubB64:identity.signedPreKeyPubB64,signedPreKeySigB64:identity.signedPreKeySigB64,oneTimePreKeys:identity.oneTimePreKeys.map(({id,pubB64})=>({id,pubB64}))};
  await request('/keys',{method:'PUT',body:JSON.stringify(publicFields)});return identity;
 })().catch(error=>{registration=undefined;throw error;}));
 const publish=async(input:{clientRequestId:string;expectedAudience:string;mediaType:'text'|'image'|'video';textContent?:string;backgroundColor?:string;asset?:StatusAsset;signal?:AbortSignal})=>{
  const existing=publishing.get(input.clientRequestId);if(existing)return existing;
  const operation=(async()=>{const {signal}=input;check(signal);const identity=await ready();check(signal);let draft=await ports.readDraft(input.clientRequestId);check(signal);
   const inputSignature=JSON.stringify([input.expectedAudience,input.mediaType,input.textContent??'',input.backgroundColor??'',input.asset?.uri,input.asset?.mimeType,input.asset?.sizeBytes,input.asset?.durationMs]);
   if(draft&&(draft.expiresAt<=Date.now()||draft.inputSignature!==inputSignature))throw Object.assign(Error('This encrypted draft expired or changed. Try sharing again.'),{status:409});
   if(!draft){
    const prepared=await request<{publishedStatusId?:string;recipientBundles:PublicPreKeyBundle[];context:StatusContentContext}>('/prepare',{method:'POST',signal,body:JSON.stringify({clientRequestId:input.clientRequestId,expectedAudience:input.expectedAudience,mediaType:input.mediaType,...(input.asset?{mediaSize:input.asset.sizeBytes,durationMs:input.asset.durationMs}:{})})});
    if(prepared.publishedStatusId)return{id:prepared.publishedStatusId};
    if(prepared.context.authorId!==ports.userId||prepared.context.authorDeviceId!==ports.deviceId||prepared.context.clientRequestId!==input.clientRequestId)throw Error('Encrypted Status context does not match this account.');
    let encrypted:{uri:string;attachment:Attachment}|undefined,saved=false;
    try{if(input.asset){encrypted=await ports.encryptMedia(input.asset,signal);check(signal);}
     const content:PrivateStatusContent={version:2,mediaType:input.mediaType,textContent:input.textContent??'',...(input.backgroundColor?{backgroundColor:input.backgroundColor}:{}),...(encrypted?{attachment:encrypted.attachment}:{})};
     const packet=encryptStatusContent(identity,prepared.context,content,prepared.recipientBundles);
     check(signal);await ports.trust(prepared.recipientBundles);check(signal);
     draft={version:2,expiresAt:Date.now()+14*60000,inputSignature,context:prepared.context,packet,...(encrypted?{encryptedUri:encrypted.uri}:{})};
     await ports.saveDraft(input.clientRequestId,draft);saved=true;check(signal);
    }finally{if(encrypted&&!saved)await ports.removeFile(encrypted.uri);}
   }
   if(draft.context.authorId!==ports.userId||draft.context.authorDeviceId!==ports.deviceId||draft.context.clientRequestId!==input.clientRequestId)throw Error('Private draft belongs to another session.');
   await request('/drafts/'+encodeURIComponent(input.clientRequestId),{method:'PUT',signal,body:JSON.stringify(draft.packet)});
   let body:string|FormData;if(draft.encryptedUri){const form=new FormData();form.append('clientRequestId',input.clientRequestId);form.append('file',{uri:draft.encryptedUri,name:'encrypted.bin',type:'application/octet-stream'} as unknown as Blob);body=form;}else body=JSON.stringify({clientRequestId:input.clientRequestId});
   const result=await request<{id:string}>('/publish',{method:'POST',body,signal});check(signal);
   await ports.removeDraft(input.clientRequestId);if(draft.encryptedUri)await ports.removeFile(draft.encryptedUri);return result;
  })();publishing.set(input.clientRequestId,operation);void operation.finally(()=>{if(publishing.get(input.clientRequestId)===operation)publishing.delete(input.clientRequestId);}).catch(()=>{});return operation;
 };
 const load=async(signal?:AbortSignal)=>{
  const result=await request<{statuses:EncryptedStatusRow[]}>('',{signal});const identity=await ready();check(signal);const statuses:StatusItem[]=[];let unavailable=0;
  for(const row of result.statuses){check(signal);if(!Number.isFinite(Date.parse(row.expiresAt))||Date.parse(row.expiresAt)<=Date.now())continue;
   try{const content=decryptStatusContent(identity,{authorId:row.userId,authorDeviceId:row.authorDeviceId,clientRequestId:row.clientRequestId},{userId:ports.userId,deviceId:ports.deviceId,envelope:row.envelope},row.encryptedContentB64,row.authorPublicIdentity.identityDhPubB64);
    await ports.trust([{userId:row.userId,deviceId:row.authorDeviceId,...row.authorPublicIdentity}]);check(signal);
    if(content.mediaType!==row.mediaType)throw Error('Encrypted media description mismatch.');
    statuses.push({id:row.id,userId:row.userId,authorName:row.authorName,authorAvatar:row.authorAvatar,viewed:row.viewed,viewCount:row.viewCount,createdAt:row.createdAt,expiresAt:row.expiresAt,mediaType:content.mediaType,textContent:content.textContent,backgroundColor:content.backgroundColor,mediaUrl:row.mediaUrl,encryptionVersion:2,privateMedia:content.attachment});
   }catch(error){check(signal);unavailable++;}
  }return{statuses,unavailable};
 };
 return{publish,load,ready};
}
