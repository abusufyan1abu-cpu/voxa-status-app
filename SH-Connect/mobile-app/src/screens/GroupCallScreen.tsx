import React,{useEffect,useRef,useState} from 'react';
import {Alert,Image,PermissionsAndroid,Platform,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {mediaDevices,MediaStream,RTCView} from 'react-native-webrtc';
import {Mic,MicOff,PhoneOff,RefreshCw,Video,VideoOff,Volume2} from 'lucide-react-native';
import {useAuth} from '@/context/AuthContext';
import {useAppTheme} from '@/context/ThemeContext';
import {apiRequest} from '@/services/apiClient';
import {getGroupCall,type GroupCallParticipant} from '@/services/groupCalls';
import {GroupCallMesh,type GroupSignal} from '@/services/groupCallMesh';
import {socketService} from '@/services/socketClient';
import {callAudio} from '@/services/callAudio';
import type {IceServerCredential} from '@/services/webrtcService';

type Props={route:{params:{callId:string;groupId:string;groupName:string;callType:'audio'|'video';direction:'incoming'|'outgoing'}};navigation:{goBack:()=>void}};
export function GroupCallScreen({route,navigation}:Props){
  const {callId,groupName,callType,direction}=route.params;
  const {user}=useAuth();const {theme:{colors}}=useAppTheme();
  const [accepted,setAccepted]=useState(direction==='outgoing');
  const [participants,setParticipants]=useState<GroupCallParticipant[]>([]);
  const [streams,setStreams]=useState<Record<string,MediaStream>>({});
  const [states,setStates]=useState<Record<string,string>>({});
  const [local,setLocal]=useState<MediaStream|null>(null);
  const [status,setStatus]=useState(direction==='incoming'?'Incoming group call':'Connecting');
  const [muted,setMuted]=useState(false);const [video,setVideo]=useState(callType==='video');
  const [speaker,setSpeaker]=useState(callType==='video');const [front,setFront]=useState(true);
  const [speaking,setSpeaking]=useState<string[]>([]);
  const mesh=useRef<GroupCallMesh>();const media=useRef<MediaStream>();
  const stopped=useRef(false);const flags=useRef({muted:false,videoEnabled:callType==='video'});
  const stop=(notify=true)=>{
    if(stopped.current)return;stopped.current=true;
    mesh.current?.close();media.current?.getTracks().forEach(track=>track.stop());callAudio?.stop();
    if(notify)void apiRequest('/api/v1/group-calls/'+callId+'/leave',{method:'POST'}).catch(()=>{});
    navigation.goBack();
  };
  useEffect(()=>()=>{
    if(!stopped.current)void apiRequest('/api/v1/group-calls/'+callId+'/leave',{method:'POST'}).catch(()=>{});
    stopped.current=true;mesh.current?.close();media.current?.getTracks().forEach(track=>track.stop());callAudio?.stop();
  },[callId]);
  useEffect(()=>{
    if(!accepted)callAudio?.ring();else callAudio?.stopRinging();
    return()=>callAudio?.stopRinging();
  },[accepted]);
  useEffect(()=>{
    let disposed=false;let polling=false;let cursor='0';let ready=false;
    let heartbeatAt=0;const began=Date.now();
    const update=async()=>{
      if(disposed||stopped.current||polling)return;polling=true;
      try{
        const result=await getGroupCall(callId);
        if(disposed||stopped.current)return;
        setParticipants(result.participants);
        if(result.call.state!=='active'||!result.call.allowCalls)return stop(false);
        if(!accepted&&Date.now()-began>60000)return stop();
        if(!ready)return;
        if(result.call.participantState!=='joined')return stop(false);
        const joined=result.participants.filter(p=>p.state==='joined').map(p=>p.userId);
        await mesh.current?.sync(joined);
        const {signals}=await apiRequest<{signals:GroupSignal[]}>('/api/v1/group-calls/'+callId+'/signals?after='+cursor);
        for(const signal of signals){if(disposed||stopped.current)return;await mesh.current?.receive(signal);cursor=signal.id;}
        if(Date.now()-heartbeatAt>10000){
          await apiRequest('/api/v1/group-calls/'+callId+'/heartbeat',{method:'POST',body:JSON.stringify(flags.current)});heartbeatAt=Date.now();
        }
        if(!disposed)setStatus(joined.length>1?'Group call':'Waiting for members');
      }catch(error){if(!disposed&&!stopped.current)setStatus('Reconnecting to group call…');}
      finally{polling=false;}
    };
    const start=async()=>{
      if(!accepted){await update();return;}
      try{
        const ice=await apiRequest<{iceServers:IceServerCredential[];iceTransportPolicy:'all'|'relay'}>('/api/v1/calls/ice-credentials');
        if(ice.iceTransportPolicy==='relay'&&!ice.iceServers.length)throw new Error('A call relay is required by your privacy settings but is unavailable.');
        if(Platform.OS==='android'){
          const required=callType==='video'?[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,PermissionsAndroid.PERMISSIONS.CAMERA]:[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
          const granted=await PermissionsAndroid.requestMultiple(required);
          if(required.some(p=>granted[p]!==PermissionsAndroid.RESULTS.GRANTED))throw new Error('Allow microphone and camera access for this call.');
        }
        if(disposed||stopped.current)return;
        const stream=await mediaDevices.getUserMedia({audio:true,video:callType==='video'?{facingMode:'user',width:{ideal:640},height:{ideal:480},frameRate:{ideal:15}}:false});
        if(disposed||stopped.current){stream.getTracks().forEach(t=>t.stop());return;}
        media.current=stream;setLocal(stream);
        await apiRequest('/api/v1/group-calls/'+callId+'/join',{method:'POST'});
        if(disposed||stopped.current)return;
        mesh.current=new GroupCallMesh(user!.id,callId,stream,ice.iceServers,ice.iceTransportPolicy,
          (id,remote)=>{if(!disposed)setStreams(current=>{const next={...current};if(remote)next[id]=remote;else delete next[id];return next;});},
          (id,state)=>{if(!disposed)setStates(current=>({...current,[id]:state}));});
        callAudio?.start(callType==='video');ready=true;await update();
      }catch(error){if(!disposed&&!stopped.current){Alert.alert('Group call',(error as Error).message);stop();}}
    };
    void start();
    const timer=setInterval(()=>void update(),2500);
    const talk=setInterval(()=>{void mesh.current?.speaking().then(ids=>{if(!disposed)setSpeaking(ids);});},1200);
    const unsubscribe=socketService.subscribeToGroupCalls(event=>{
      if(event.callId!==callId)return;
      if(event.type==='signal'&&ready)void mesh.current?.receive(event as unknown as GroupSignal);
      else void update();
    });
    return()=>{disposed=true;clearInterval(timer);clearInterval(talk);unsubscribe();};
  },[accepted,callId,user?.id]);
  const control=(label:string,onPress:()=>void,Icon:typeof Mic,active=false)=><Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={[styles.control,{backgroundColor:active?'#087462':'#26364D'}]}><Icon size={24} color="#fff"/></Pressable>;
  const shown=participants.filter(p=>p.state==='joined'||p.state==='invited');
  return <View style={[styles.body,{backgroundColor:colors.navy}]}>
    <Text style={styles.title}>{groupName}</Text><Text accessibilityLiveRegion="polite" style={styles.meta}>{status} · {shown.length}/8 participants</Text>
    <ScrollView contentContainerStyle={styles.grid}>
      {shown.map(p=>{
        const self=p.userId===user?.id;const stream=self?local:streams[p.userId];
        const hasVideo=callType==='video'&&(self?video:p.videoEnabled)&&Boolean(stream);
        return <View key={p.userId} style={[styles.tile,speaking.includes(p.userId)&&{borderColor:'#34D399',borderWidth:3}]}>
          {hasVideo?<RTCView streamURL={stream!.toURL()} style={styles.picture} objectFit="cover" mirror={self&&front}/>:
            p.avatar?<Image source={{uri:p.avatar}} style={styles.avatar}/>:<Text style={styles.initial}>{p.name.slice(0,1)}</Text>}
          <Text style={styles.name}>{self?'You':p.name}{p.muted?' · Muted':''}</Text>
          <Text style={styles.meta}>{p.state==='invited'?'Invited':self?'You joined':states[p.userId]??'Connecting'}</Text>
        </View>;
      })}
    </ScrollView>
    {!accepted?<View style={styles.controls}>
      <Pressable accessibilityLabel="Decline group call" onPress={()=>stop()} style={[styles.answer,{backgroundColor:'#C53030'}]}><Text style={styles.name}>Decline</Text></Pressable>
      <Pressable accessibilityLabel="Accept group call" onPress={()=>setAccepted(true)} style={[styles.answer,{backgroundColor:'#087462'}]}><Text style={styles.name}>Accept {callType}</Text></Pressable>
    </View>:<View style={styles.controls}>
      {control(muted?'Unmute microphone':'Mute microphone',()=>{flags.current.muted=!muted;mesh.current?.mute(!muted);setMuted(!muted);},muted?MicOff:Mic,muted)}
      {control('Switch speaker',()=>{callAudio?.speaker(!speaker);setSpeaker(!speaker);},Volume2,speaker)}
      {callType==='video'&&<>{control(video?'Turn camera off':'Turn camera on',()=>{flags.current.videoEnabled=!video;mesh.current?.camera(!video);setVideo(!video);},video?Video:VideoOff,video)}
        {control('Switch camera',()=>{mesh.current?.switchCamera();setFront(!front);},RefreshCw)}</>}
      <Pressable accessibilityRole="button" accessibilityLabel="Leave group call" onPress={()=>stop()} style={[styles.control,{backgroundColor:'#C53030'}]}><PhoneOff size={24} color="#fff"/></Pressable>
    </View>}
  </View>;
}
const styles=StyleSheet.create({body:{flex:1,padding:16,gap:10},title:{fontSize:24,color:'#fff',textAlign:'center',fontWeight:'700'},meta:{fontSize:12,color:'#CBD5E1',textAlign:'center'},
  grid:{flexGrow:1,flexDirection:'row',flexWrap:'wrap',gap:12,paddingVertical:12},tile:{width:'48%',minHeight:185,borderRadius:22,backgroundColor:'#26364D',alignItems:'center',justifyContent:'center',overflow:'hidden',paddingBottom:10,gap:8},
  picture:{width:'100%',height:170},avatar:{width:76,height:76,borderRadius:38},initial:{fontSize:40,color:'#fff'},name:{fontSize:14,fontWeight:'600',color:'#fff',textAlign:'center'},controls:{flexDirection:'row',flexWrap:'wrap',justifyContent:'center',gap:12,paddingVertical:15},
  control:{width:52,height:52,borderRadius:26,alignItems:'center',justifyContent:'center'},answer:{borderRadius:25,paddingVertical:17,paddingHorizontal:25}});
