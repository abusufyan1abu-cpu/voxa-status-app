import React, { useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useIsFocused } from '@react-navigation/native';
import { useAppTheme } from '@/context/ThemeContext';
import { voxaSecurityApi } from '@/services/apiClient';

export function DeviceLinkScannerScreen({ navigation }: { navigation: { goBack: () => void } }) {
  const { theme } = useAppTheme();
  const focused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const scanned = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function scan(data: string) {
    if (scanned.current) return;
    scanned.current = true;
    setBusy(true);
    try {
      let payload: {v?: unknown; cid?: unknown; tok?: unknown} | null;
      try { payload = JSON.parse(data); } catch { payload = null; }
      if (payload?.v !== 1 || typeof payload.cid !== 'string' || typeof payload.tok !== 'string' ||
          !/^[0-9a-f-]{36}$/i.test(payload.cid) || !/^[A-Za-z0-9_-]{43}$/.test(payload.tok)) {
        throw new Error('Scan the linking QR code shown on the other device.');
      }
      await voxaSecurityApi.approveQrDeviceLink(payload.cid, payload.tok);
      navigation.goBack();
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  }

  const ink = {color:theme.colors.textPrimary};
  const accent = {color:theme.colors.emerald, fontWeight:'700' as const};
  return <View style={[styles.page, {backgroundColor:theme.colors.background}]}>
    <Text style={ink}>Point the camera at the VOXA linking code on your other device.</Text>
    {!permission && <ActivityIndicator color={theme.colors.emerald}/>}
    {permission && !permission.granted && <Pressable style={styles.action}
      onPress={() => permission.canAskAgain ? requestPermission() : Linking.openSettings()}>
      <Text style={accent}>{permission.canAskAgain ? 'Allow camera access' : 'Open Android settings'}</Text>
    </Pressable>}
    {permission?.granted && focused && !error && <CameraView style={styles.camera} facing="back"
      barcodeScannerSettings={{barcodeTypes:['qr']}} onBarcodeScanned={busy ? undefined : ({data}) => void scan(data)}/>}
    {busy && <ActivityIndicator color={theme.colors.emerald}/>}
    {error ? <View>
      <Text accessibilityRole="alert" style={{color:theme.colors.danger}}>{error}</Text>
      <Pressable style={styles.action} onPress={() => {scanned.current = false; setError('');}}>
        <Text style={accent}>Scan again</Text>
      </Pressable>
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  page: {flex:1, padding:16, gap:14},
  camera: {flex:1, borderRadius:14, overflow:'hidden'},
  action: {minHeight:48, justifyContent:'center'},
});
