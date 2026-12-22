import React, { useCallback, useState } from 'react';
import {useFocusEffect} from '@react-navigation/native';
import {Alert,Image, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { apiRequest } from '@/services/apiClient';
import { CallRecord } from '@/types/models';
import {startGroupCall} from '@/services/groupCalls';
type HistoryCall=CallRecord&{groupId?:string;participantIds?:string[]};

interface Props {
  navigation: {
    navigate: (screen: string, params?: Record<string, unknown>) => void;
  };
}

export const CallsTabScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useAppTheme();
  const [calls, setCalls] = useState<HistoryCall[]>([]);

  useFocusEffect(useCallback(()=>{
    let active=true;
    Promise.all([apiRequest<{calls:CallRecord[]}>('/api/v1/calls/history'),apiRequest<{calls:Array<{callId:string;groupId:string;groupName:string;groupAvatar?:string;participantIds:string[];callType:'audio'|'video';direction:'incoming'|'outgoing';outcome:CallRecord['outcome'];startedAt:string;durationSeconds:number}>}>('/api/v1/group-calls/history')]).then(([direct,groups])=>{if(active)setCalls([
      ...direct.calls,...groups.calls.map(call=>({...call,id:'group:'+call.callId,peerUserId:'',peerName:call.groupName,peerAvatar:call.groupAvatar})),
    ].sort((a,b)=>Date.parse(b.startedAt)-Date.parse(a.startedAt)));})
      .catch(error=>{if(active)Alert.alert('Call history',error.message);});
    return ()=>{active=false;};
  },[]));

  const startCall=async(item:HistoryCall,callType:'audio'|'video')=>{
    if(item.groupId){try{const result=await startGroupCall(item.groupId,callType,item.participantIds??[]);navigation.navigate('GroupCall',{callId:result.callId,groupId:item.groupId,groupName:item.peerName,callType,direction:'outgoing'});}catch(error){Alert.alert('Group call',(error as Error).message);}return;}
    navigation.navigate('CallScreen',{peerUserId:item.peerUserId,peerName:item.peerName,callType,direction:'outgoing'});
  };
  const clear=()=>Alert.alert('Clear call history','Remove your call history from VOXA?',[
    {text:'Cancel',style:'cancel'},
    {text:'Clear',style:'destructive',onPress:async()=>{
      try{await Promise.all([apiRequest('/api/v1/calls/history',{method:'DELETE'}),apiRequest('/api/v1/group-calls/history',{method:'DELETE'})]);setCalls([]);}
      catch(error){Alert.alert('Call history',(error as Error).message);}
    }},
  ]);

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={{paddingHorizontal:16,paddingVertical:12,flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
        <Text style={{color:theme.colors.textPrimary,fontSize:24,fontWeight:'700'}}>Calls</Text>
        {calls.length?<TouchableOpacity onPress={clear}><Text style={{color:theme.colors.danger}}>Clear history</Text></TouchableOpacity>:null}
      </View>
      <FlatList
        data={calls}
        keyExtractor={(item) => item.id}
        contentContainerStyle={calls.length === 0 ? styles.emptyContainer : undefined}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>No Call History</Text>
            <Text style={[styles.emptyDesc, { color: theme.colors.textSecondary }]}>
              Your incoming and outgoing calls will appear here.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.row, { borderBottomColor: theme.colors.border }]}>
            {item.peerAvatar&&<Image source={{uri:item.peerAvatar}} style={{width:42,height:42,borderRadius:21,marginRight:10}}/>}
            <View style={styles.leftIcon}>
              {item.outcome === 'missed' ? (
                <PhoneMissed size={18} color={theme.colors.danger} />
              ) : item.direction === 'incoming' ? (
                <PhoneIncoming size={18} color={theme.colors.emerald} />
              ) : (
                <PhoneOutgoing size={18} color={theme.colors.navy} />
              )}
            </View>
            <View style={styles.body}>
              <Text style={[styles.peerName, { color: theme.colors.textPrimary }]}>{item.peerName}</Text>
              <Text style={[styles.meta, { color: theme.colors.textMuted }]}>
                {item.direction} · {item.groupId?'Group ':''}{item.callType==='video'?'Video':'Audio'} · {item.outcome}
              </Text>
              {item.phoneE164?<Text style={[styles.meta,{color:theme.colors.textMuted}]}>{item.phoneE164}</Text>:null}
              <Text style={[styles.meta,{color:theme.colors.textMuted}]}>
                {new Date(item.startedAt).toLocaleString()} · {item.durationSeconds}s
              </Text>
            </View>
            <TouchableOpacity accessibilityLabel={'Audio call '+item.peerName} onPress={()=>startCall(item,'audio')} style={styles.callBtn}>
              <Phone size={20} color={theme.colors.emerald}/>
            </TouchableOpacity>
            <TouchableOpacity accessibilityLabel={'Video call '+item.peerName} onPress={()=>startCall(item,'video')} style={styles.callBtn}>
              <Video size={20} color={theme.colors.emerald}/>
            </TouchableOpacity>
          </View>
        )}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  emptyContainer: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  emptyState: { alignItems: 'center' },
  emptyTitle: { fontSize: 17, fontWeight: '700', marginBottom: 6 },
  emptyDesc: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  leftIcon: { width: 36, alignItems: 'center' },
  body: { flex: 1 },
  peerName: { fontSize: 16, fontWeight: '600' },
  meta: { fontSize: 12, marginTop: 2 },
  callBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
