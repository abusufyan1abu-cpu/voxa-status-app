import {Platform, Share} from 'react-native';
import * as FileSystem from 'expo-file-system';
import {localDb} from '@/storage/sqlite';
import {getChatOptions} from './groupChatTools';

export async function exportChat(conversationId:string,title:string):Promise<boolean> {
  if((await getChatOptions(conversationId)).restricted)throw new Error('Restricted chat prevents exporting this conversation.');
  const messages=(await localDb.getMessages(conversationId)).filter(message=>!message.deletedForEveryone&&!message.isViewOnce);
  const text=title+'\n\n'+messages.map(message=>new Date(message.createdAt).toLocaleString()+' · '+
    (message.senderName||message.senderId)+'\n'+(message.type==='text'?message.body:
      '['+message.type+'] '+(message.attachment?.fileName||message.body))).join('\n\n');
  if(Platform.OS!=='android'){await Share.share({title,message:text});return true;}
  const destination=await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if(!destination.granted)return false;
  const name=(title.replace(/[^a-zA-Z0-9 _-]/g,'').trim().slice(0,50)||'VOXA-chat')+'-'+new Date().toISOString().slice(0,10)+'.txt';
  const uri=await FileSystem.StorageAccessFramework.createFileAsync(destination.directoryUri,name,'text/plain');
  await FileSystem.writeAsStringAsync(uri,text,{encoding:FileSystem.EncodingType.UTF8});
  return true;
}
