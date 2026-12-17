import React, { useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { apiRequest } from '@/services/apiClient';
import { CallRecord } from '@/types/models';

interface Props {
  navigation: {
    navigate: (screen: string, params?: Record<string, unknown>) => void;
  };
}

export const CallsTabScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useAppTheme();
  const [calls, setCalls] = useState<CallRecord[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiRequest<{ calls: CallRecord[] }>('/api/v1/calls/history');
        setCalls(res.calls);
      } catch {
        // Backend not connected yet
      }
    })();
  }, []);

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <FlatList
        data={calls}
        keyExtractor={(item) => item.id}
        contentContainerStyle={calls.length === 0 ? styles.emptyContainer : undefined}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>No Call History</Text>
            <Text style={[styles.emptyDesc, { color: theme.colors.textSecondary }]}>
              One-to-one WebRTC audio and video calls are routed through your VOXA signaling
              server and Coturn STUN/TURN infrastructure.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.row, { borderBottomColor: theme.colors.border }]}>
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
                {new Date(item.startedAt).toLocaleString()} · {item.durationSeconds}s
              </Text>
            </View>
            <TouchableOpacity
              onPress={() =>
                navigation.navigate('CallScreen', {
                  peerUserId: item.peerUserId,
                  peerName: item.peerName,
                  callType: item.callType,
                  direction: 'outgoing',
                })
              }
              style={styles.callBtn}
            >
              {item.callType === 'video' ? (
                <Video size={20} color={theme.colors.emerald} />
              ) : (
                <Phone size={20} color={theme.colors.emerald} />
              )}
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
