import {apiRequest} from './apiClient';
export type GroupCallParticipant={userId:string;name:string;avatar?:string;state:'invited'|'joined'|'left'|'declined'|'missed';muted:boolean;videoEnabled:boolean};
export type GroupCallRoom={id:string;group_id:string;groupName:string;call_type:'audio'|'video';state:'active'|'ended';participantState:string;allowCalls:boolean;started_at:string};
export async function startGroupCall(groupId:string,callType:'audio'|'video',recipientIds:string[]){
  return apiRequest<{callId:string;existing?:boolean}>('/api/v1/groups/'+groupId+'/calls',{
    method:'POST',body:JSON.stringify({callType,recipientIds:[...new Set(recipientIds)]}),
  });
}
export const getGroupCall=(callId:string)=>apiRequest<{call:GroupCallRoom;participants:GroupCallParticipant[]}>('/api/v1/group-calls/'+callId);
