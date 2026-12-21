import React, { useEffect, useState } from 'react';
import { Alert, PermissionsAndroid, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MediaStream, RTCView } from 'react-native-webrtc';
import { Mic, MicOff, PhoneOff, RefreshCw, Video, VideoOff, Volume2 } from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { apiRequest } from '@/services/apiClient';
import { socketService } from '@/services/socketClient';
import { IceServerCredential, webrtcCallService } from '@/services/webrtcService';
import {callAudio} from '@/services/callAudio';
import * as Crypto from 'expo-crypto';

interface Props {
  route: {
    params: {
      peerUserId: string;
      peerName: string;
      callType: 'audio' | 'video';
      direction: 'incoming' | 'outgoing';
      callId?: string;
      offer?: {type: 'offer'; sdp: string};
    };
  };
  navigation: { goBack: () => void };
}

export const CallScreen: React.FC<Props> = ({ route, navigation }) => {
  const { peerUserId, peerName, callType, direction } = route.params;
  const { theme } = useAppTheme();

  const [callState, setCallState] = useState<'connecting' | 'ringing' | 'connected' | 'ended'>('connecting');
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(callType === 'video');
  const [cameraEnabled, setCameraEnabled] = useState(callType === 'video');
  const [frontCamera,setFrontCamera]=useState(true);
  const [durationSec, setDurationSec] = useState(0);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  const [accepted, setAccepted] = useState(direction === 'outgoing');
  const [caller, setCaller] = useState(peerName);
  const [callId] = useState(() => route.params.callId || Crypto.randomUUID());
  const finished = React.useRef(false);
  const stop = (notify: boolean) => {
    if (finished.current) return;
    finished.current = true;
    if (notify) socketService.emitCallSignal({type:'hangup', callId, targetUserId:peerUserId});
    webrtcCallService.endCall();
    callAudio?.stop();
    setCallState('ended');
    navigation.goBack();
  };
  const handleHangup = () => stop(true);

  useEffect(()=>{
    if(direction==='incoming'&&!accepted)callAudio?.ring();
    return ()=>callAudio?.stopRinging();
  },[accepted,direction]);

  useEffect(() => {
    let mounted = true;
    if (direction === 'incoming') {
      setCallState('ringing');
      apiRequest<{contacts: Array<{registeredUserId:string;username:string}>}>('/api/v1/contacts')
        .then(({contacts}) => {
          const match = contacts.find(c => c.registeredUserId === peerUserId);
          if (mounted && match) setCaller('@' + match.username);
        }).catch(() => {});
    }
    return () => {
      mounted = false;
      if (!finished.current) socketService.emitCallSignal({type:'hangup',callId,targetUserId:peerUserId});
      finished.current = true;
      socketService.setListeners({onCallSignal: undefined});
      webrtcCallService.endCall();
      callAudio?.stop();
    };
  }, []);

  useEffect(() => {
    if (callState === 'connected' || callState === 'ended') return;
    const timer = setTimeout(handleHangup, 60000);
    return () => clearTimeout(timer);
  }, [callState]);

  useEffect(() => {
    let ready = false;
    const drain = async () => {
      if (!ready || finished.current) return;
      for (const item of socketService.takeCallCandidates(callId, peerUserId)) {
        if (item.candidate) await webrtcCallService.addIceCandidate(item.candidate as never).catch(() => {});
      }
    };
    socketService.setListeners({
      onCallSignal: async signal => {
        if (finished.current || signal.fromUserId !== peerUserId || signal.callId !== callId) return;
        if (signal.type === 'hangup') return stop(false);
        if (signal.type === 'ice-candidate') return drain();
        if (direction === 'outgoing' && signal.type === 'answer' && signal.sdp && !ready) {
          try {
            await webrtcCallService.handleAnswer(signal.sdp as never);
            ready = true;
            await drain();
          } catch { stop(true); }
        }
      },
    });
    // Never turn on a microphone or camera until the recipient accepts.
    if (!accepted) return;

    (async () => {
      try {
        const ice = await apiRequest<{iceServers: IceServerCredential[]; iceTransportPolicy: 'all'|'relay'}>(
          '/api/v1/calls/ice-credentials'
        );
        if (finished.current) return;
        if (ice.iceTransportPolicy === 'relay' && !ice.iceServers.length) {
          throw new Error('A relay is required by your call privacy settings but is unavailable.');
        }
        if (Platform.OS === 'android') {
          const required = callType === 'video'
            ? [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, PermissionsAndroid.PERMISSIONS.CAMERA]
            : [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
          const granted = await PermissionsAndroid.requestMultiple(required);
          if (required.some(p => granted[p] !== PermissionsAndroid.RESULTS.GRANTED)) {
            throw new Error('Allow the required microphone and camera permissions to make this call.');
          }
        }
        if (finished.current) return;
        const stream = await webrtcCallService.startLocalMedia(callType === 'video');
        if (finished.current) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        setLocalStream(stream);
        callAudio?.start(callType === 'video');
        webrtcCallService.createPeerConnection(callId, peerUserId, ice.iceServers, remote => {
          if (finished.current) return;
          setRemoteStream(remote);
          setCallState('connected');
        }, ice.iceTransportPolicy);
        if (direction === 'outgoing') {
          await webrtcCallService.createOffer(callId, peerUserId);
          if (!finished.current) setCallState('ringing');
        } else if (route.params.offer) {
          await webrtcCallService.handleOffer(callId, peerUserId, route.params.offer as never);
          ready = true;
          await drain();
        }
      } catch (err) {
        if (!finished.current) {
          Alert.alert('Call unavailable', (err as Error).message);
          stop(true);
        }
      }
    })();
  }, [accepted]);

  useEffect(() => {
    if (callState !== 'connected') return;
    const interval = setInterval(() => setDurationSec((s) => s + 1), 1000);
    return () => clearInterval(interval);
  }, [callState]);



  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.navy }]}>
      {remoteStream && callType === 'video' && (
        <RTCView streamURL={remoteStream.toURL()} style={styles.remoteVideo} objectFit="cover" />
      )}

      {localStream && callType === 'video' && cameraEnabled && (
        <RTCView streamURL={localStream.toURL()} style={styles.localVideo} objectFit="cover" zOrder={1} mirror={frontCamera} />
      )}

      <View style={styles.overlayHeader}>
        <Text style={styles.peerName}>{caller}</Text>
        <Text style={styles.statusText}>
          {callState === 'connected' ? formatTimer(durationSec) : `${callType.toUpperCase()} · ${callState}`}
        </Text>
      </View>

      {!accepted ? (
        <View style={styles.controlsBar}>
          <TouchableOpacity onPress={handleHangup} style={[styles.controlBtn, {backgroundColor:'#DC2626', width:112}]}>
            <Text style={{color:'white', fontWeight:'700'}}>Decline</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => {setCallState('connecting'); setAccepted(true);}}
            style={[styles.controlBtn, {backgroundColor:'#047857', width:140}]}>
            <Text style={{color:'white', fontWeight:'700'}}>Accept {callType}</Text>
          </TouchableOpacity>
        </View>
      ) : <View style={styles.controlsBar}>
        <TouchableOpacity
          onPress={() => {
            const next = !muted;
            setMuted(next);
            webrtcCallService.setMuted(next);
          }}
          style={styles.controlBtn}
        >
          {muted ? <MicOff size={22} color="#FFFFFF" /> : <Mic size={22} color="#FFFFFF" />}
        </TouchableOpacity>

        <TouchableOpacity onPress={() => {
          const next=!speaker;
          callAudio?.speaker(next);
          setSpeaker(next);
        }} style={styles.controlBtn}>
          <Volume2 size={22} color={speaker ? '#10B981' : '#FFFFFF'} />
        </TouchableOpacity>

        {callType === 'video' && (
          <>
            <TouchableOpacity
              onPress={() => {
                const next = !cameraEnabled;
                setCameraEnabled(next);
                webrtcCallService.setCameraEnabled(next);
              }}
              style={styles.controlBtn}
            >
              {cameraEnabled ? <Video size={22} color="#FFFFFF" /> : <VideoOff size={22} color="#FFFFFF" />}
            </TouchableOpacity>

            <TouchableOpacity onPress={() => {webrtcCallService.switchCamera();setFrontCamera(front=>!front);}} style={styles.controlBtn}>
              <RefreshCw size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </>
        )}

        <TouchableOpacity onPress={handleHangup} style={[styles.controlBtn, { backgroundColor: '#DC2626' }]}>
          <PhoneOff size={22} color="#FFFFFF" />
        </TouchableOpacity>
      </View>}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'space-between', paddingVertical: 48 },
  remoteVideo: { ...StyleSheet.absoluteFillObject },
  localVideo: { position: 'absolute', top: 52, right: 16, width: 110, height: 160, borderRadius: 12 },
  overlayHeader: { alignItems: 'center', marginTop: 24 },
  peerName: { color: '#FFFFFF', fontSize: 26, fontWeight: '700' },
  statusText: { color: '#CBD5E1', fontSize: 15, marginTop: 6 },
  controlsBar: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: 20,
  },
  controlBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
