import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import {apiRequest} from './apiClient';
import {retrieveMedia} from './mediaService';
import {localDb} from '@/storage/sqlite';
import {keystore} from '@/storage/keystore';
import type {ChatMessage} from '@/types/models';

export type ChatOptions={mutedUntil:string|null;saveToPhotos:'default'|'always'|'never';clearedBefore:string|null;restricted:boolean};
export type ChatLabels=Record<string,{favorite?:boolean;lists?:string[]}>;
export async function readChatLabels(ownerId?:string):Promise<ChatLabels>{
  if(!ownerId)return{};
  try{return JSON.parse(await AsyncStorage.getItem('chat-labels:'+ownerId)??'{}');}catch{return{};}
}
export async function saveChatLabels(ownerId:string,conversationId:string,patch:ChatLabels[string]){
  const labels=await readChatLabels(ownerId);labels[conversationId]={...labels[conversationId],...patch};
  await AsyncStorage.setItem('chat-labels:'+ownerId,JSON.stringify(labels));return labels;
}
export const getChatOptions=(id:string)=>apiRequest<ChatOptions>('/api/v1/conversations/'+id+'/options');
export async function updateChatOptions(id:string,patch:Partial<Pick<ChatOptions,'mutedUntil'|'saveToPhotos'>>){
  if(patch.saveToPhotos==='always'&&!(await MediaLibrary.requestPermissionsAsync(true,['photo','video'])).granted)
    throw new Error('Allow photo/video saving in Android settings first.');
  await apiRequest('/api/v1/conversations/'+id+'/options',{method:'PUT',body:JSON.stringify(patch)});
  return getChatOptions(id);
}
export async function clearChatHistory(id:string){
  const result=await apiRequest<{clearedBefore:string}>('/api/v1/conversations/'+id+'/clear',{method:'POST',body:JSON.stringify({confirmClear:true})});
  await localDb.clearChat(id,result.clearedBefore,true);return result.clearedBefore;
}
export async function saveReceivedMedia(message:ChatMessage):Promise<void>{
  if(!['image','video'].includes(message.type)||message.isViewOnce||!message.attachment||message.attachment.stickerId)return;
  const owner=await keystore.getUserId();if(!owner||message.senderId===owner)return;
  const marker='gallery-saved:'+owner+':'+message.id;
  if(await AsyncStorage.getItem(marker))return;
  const options=await getChatOptions(message.conversationId);
  if(options.restricted||options.saveToPhotos!=='always'||!(await MediaLibrary.getPermissionsAsync(true,['photo','video'])).granted)return;
  const uri=await retrieveMedia(message.attachment);
  const extension=message.type==='video'?'.mp4':message.attachment.mimeType==='image/png'?'.png':message.attachment.mimeType==='image/webp'?'.webp':'.jpg';
  const copy=FileSystem.cacheDirectory+'gallery-'+message.id.replace(/[^a-z0-9_-]/gi,'')+extension;
  try{await FileSystem.copyAsync({from:uri,to:copy});await MediaLibrary.saveToLibraryAsync(copy);await AsyncStorage.setItem(marker,'1');}
  finally{await FileSystem.deleteAsync(copy,{idempotent:true}).catch(()=>{});}
}
async function cachedFiles(conversationId:string){
  const paths=new Set<string>();
  for(const message of await localDb.getMessages(conversationId)){
    if(!message.attachment||message.isViewOnce)continue;
    const id=message.attachment.id;
    if(!/^[a-z0-9_-]+$/i.test(id))continue;
    const extension=message.attachment.fileName.match(/\.[a-z0-9]{1,8}$/i)?.[0]??'.bin';
    paths.add(FileSystem.cacheDirectory+'media-'+id+extension);
  }
  return [...paths];
}
export async function chatCacheBytes(id:string){
  let bytes=0;for(const path of await cachedFiles(id)){const info=await FileSystem.getInfoAsync(path);if(info.exists)bytes+=info.size??0;}return bytes;
}
export async function clearChatCache(id:string){
  for(const path of await cachedFiles(id))if(FileSystem.cacheDirectory&&path.startsWith(FileSystem.cacheDirectory+'media-'))
    await FileSystem.deleteAsync(path,{idempotent:true});
}
