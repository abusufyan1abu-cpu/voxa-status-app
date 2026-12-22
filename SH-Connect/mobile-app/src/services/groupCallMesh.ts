import {MediaStream,RTCPeerConnection,RTCIceCandidate,RTCSessionDescription} from 'react-native-webrtc';
import {apiRequest} from './apiClient';
import type {IceServerCredential} from './webrtcService';
export type GroupSignal={id:string;fromUserId:string;signal:{type:'offer'|'answer'|'ice';sdp?:{type:'offer'|'answer';sdp:string};candidate?:Record<string,unknown>}};
type Peer={pc:RTCPeerConnection;ice:RTCIceCandidate[];remoteReady:boolean;restarts:number};
export class GroupCallMesh{
  private peers=new Map<string,Peer>();
  private signals=new Set<string>();
  private work=Promise.resolve();
  private closed=false;
  constructor(private owner:string,private callId:string,private local:MediaStream,private iceServers:IceServerCredential[],private policy:'all'|'relay',
    private onStream:(id:string,stream:MediaStream|null)=>void,private onState:(id:string,state:string)=>void){}
  private send(id:string,signal:GroupSignal['signal']){
    return apiRequest('/api/v1/group-calls/'+this.callId+'/signal',{method:'POST',body:JSON.stringify({targetUserId:id,...signal})});
  }
  private makePeer(id:string){
    const existing=this.peers.get(id);if(existing)return existing;
    const pc=new RTCPeerConnection({iceServers:this.iceServers,iceTransportPolicy:this.policy}) as RTCPeerConnection & {
      addEventListener(type:'icecandidate',handler:(event:{candidate:RTCIceCandidate|null})=>void):void;
      addEventListener(type:'track',handler:(event:{streams:MediaStream[]})=>void):void;
      addEventListener(type:'connectionstatechange',handler:()=>void):void;
    };
    const peer:Peer={pc,ice:[],remoteReady:false,restarts:0};this.peers.set(id,peer);
    this.local.getTracks().forEach(track=>pc.addTrack(track,this.local));
    pc.addEventListener('icecandidate',event=>{if(event.candidate&&!this.closed)void this.send(id,{type:'ice',candidate:event.candidate.toJSON() as unknown as Record<string,unknown>}).catch(()=>{});});
    pc.addEventListener('track',event=>{if(event.streams?.[0]&&!this.closed)this.onStream(id,event.streams[0]);});
    pc.addEventListener('connectionstatechange',()=>{
      if(this.closed)return;
      this.onState(id,pc.connectionState);
      if(pc.connectionState==='failed'&&this.owner<id&&peer.restarts<2){peer.restarts++;void this.offer(id,true).catch(()=>this.onState(id,'failed'));}
    });
    return peer;
  }
  private async offer(id:string,restart=false){
    if(this.closed)return;const peer=this.makePeer(id);
    const sdp=await peer.pc.createOffer({iceRestart:restart});
    if(this.closed)return;
    await peer.pc.setLocalDescription(sdp);await this.send(id,{type:'offer',sdp:{type:'offer',sdp:sdp.sdp??''}});
  }
  async sync(ids:string[]){
    if(this.closed)return;
    const wanted=new Set(ids.filter(id=>id!==this.owner));
    for(const [id,peer] of this.peers)if(!wanted.has(id)){peer.pc.close();this.peers.delete(id);this.onStream(id,null);}
    for(const id of wanted)if(!this.peers.has(id)){this.makePeer(id);if(this.owner<id)await this.offer(id);}
  }
  receive(item:GroupSignal){
    this.work=this.work.then(async()=>{
      if(this.closed||this.signals.has(item.id))return;
      this.signals.add(item.id);if(this.signals.size>1024)this.signals.delete(this.signals.values().next().value!);
      const peer=this.makePeer(item.fromUserId);const signal=item.signal;
      if(signal.type==='ice'){
        const candidate=new RTCIceCandidate(signal.candidate as never);
        if(peer.remoteReady)await peer.pc.addIceCandidate(candidate);else peer.ice.push(candidate);
        return;
      }
      if(!signal.sdp)return;
      await peer.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));peer.remoteReady=true;
      for(const candidate of peer.ice.splice(0))await peer.pc.addIceCandidate(candidate);
      if(signal.type==='offer'){
        const answer=await peer.pc.createAnswer();await peer.pc.setLocalDescription(answer);
        await this.send(item.fromUserId,{type:'answer',sdp:{type:'answer',sdp:answer.sdp??''}});
      }
    }).catch(()=>this.onState(item.fromUserId,'failed'));
    return this.work;
  }
  mute(value:boolean){this.local.getAudioTracks().forEach(track=>{track.enabled=!value;});}
  camera(value:boolean){this.local.getVideoTracks().forEach(track=>{track.enabled=value;});}
  switchCamera(){this.local.getVideoTracks().forEach(track=>(track as unknown as {_switchCamera?:()=>void})._switchCamera?.());}
  async speaking(){
    const speaking:string[]=[];
    for(const [id,peer]of this.peers){
      try{const stats=await peer.pc.getStats();stats.forEach((item:{type?:string;kind?:string;mediaType?:string;audioLevel?:number})=>{
        if(item.type==='inbound-rtp'&&(item.kind==='audio'||item.mediaType==='audio')&&(item.audioLevel??0)>0.03)speaking.push(id);
      });}catch{}
    }return speaking;
  }
  close(){this.closed=true;for(const peer of this.peers.values())peer.pc.close();this.peers.clear();this.local.getTracks().forEach(track=>track.stop());}
}
