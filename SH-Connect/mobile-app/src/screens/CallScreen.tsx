import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MediaStream, RTCView } from 'react-native-webrtc';
import { Mic, MicOff, PhoneOff, RefreshCw, Video, VideoOff, Volume2 } from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { apiRequest } from '@/services/apiClient';
import { socketService } from '@/services/socketClient';
import { IceServerCredential, webrtcCallService } from '@/services/webrtcService';

interface Props {
  route: {
    params: {
      peerUserId: string;
      peerName: string;
      callType: 'audio' | 'video';
      direction: 'incoming' | 'outgoing';
      callId?: string;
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
  const [durationSec, setDurationSec] = useState(0);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  useEffect(() => {
    let active = true;
    const callId = route.params.callId || `call_${Date.now()}`;

    (async () => {
      try {
        const iceRes = await apiRequest<{ iceServers: IceServerCredential[] }>(
          '/api/v1/calls/ice-credentials'
        );
        const stream = await webrtcCallService.startLocalMedia(callType === 'video');
        if (!active) return;
        setLocalStream(stream);

        webrtcCallService.createPeerConnection(
          callId,
          peerUserId,
          iceRes.iceServers,
          (remote) => {
            setRemoteStream(remote);
            setCallState('connected');
          }
        );

        if (direction === 'outgoing') {
          setCallState('ringing');
          await webrtcCallService.createOffer(callId, peerUserId);
        }
      } catch (err) {
        Alert.alert(
          'Call Unavailable',
          (err as Error).message || 'Connect your independent backend and Coturn server for live WebRTC calls.'
        );
      }
    })();

    socketService.setListeners({
      onCallSignal: async (signal) => {
        if (signal.type === 'answer' && signal.sdp) {
          await webrtcCallService.handleAnswer(signal.sdp as never);
          setCallState('connected');
        } else if (signal.type === 'ice-candidate' && signal.candidate) {
          await webrtcCallService.addIceCandidate(signal.candidate as never);
        } else if (signal.type === 'hangup') {
          handleHangup();
        }
      },
    });

    return () => {
      active = false;
      webrtcCallService.endCall();
    };
  }, []);

  useEffect(() => {
    if (callState !== 'connected') return;
    const interval = setInterval(() => setDurationSec((s) => s + 1), 1000);
    return () => clearInterval(interval);
  }, [callState]);

  const handleHangup = () => {
    webrtcCallService.endCall();
    setCallState('ended');
    navigation.goBack();
  };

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
        <RTCView streamURL={localStream.toURL()} style={styles.localVideo} objectFit="cover" zOrder={1} />
      )}

      <View style={styles.overlayHeader}>
        <Text style={styles.peerName}>{peerName}</Text>
        <Text style={styles.statusText}>
          {callState === 'connected' ? formatTimer(durationSec) : `${callType.toUpperCase()} · ${callState}`}
        </Text>
      </View>

      <View style={styles.controlsBar}>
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

        <TouchableOpacity onPress={() => setSpeaker((s) => !s)} style={styles.controlBtn}>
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

            <TouchableOpacity onPress={() => webrtcCallService.switchCamera()} style={styles.controlBtn}>
              <RefreshCw size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </>
        )}

        <TouchableOpacity onPress={handleHangup} style={[styles.controlBtn, { backgroundColor: '#DC2626' }]}>
          <PhoneOff size={22} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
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
