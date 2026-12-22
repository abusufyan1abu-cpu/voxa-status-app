import type {MessageAttachment} from '@/types/models';
/** A sender's filesystem paths have no authority on another phone. */
export function remoteAttachment(value:MessageAttachment|null|undefined):MessageAttachment|null{
  if(!value||typeof value!=='object')return null;
  return {...value,localUri:undefined};
}
export function validateMediaReference(attachment:MessageAttachment){
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  if(!uuid.test(attachment.id)||attachment.remoteUrl!=='/api/v1/media/'+attachment.id)
    throw new Error('This attachment has an invalid media reference.');
}
