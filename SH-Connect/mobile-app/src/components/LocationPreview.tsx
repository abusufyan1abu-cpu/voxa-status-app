import React from 'react';
import { Image, Linking, Pressable, Text, View } from 'react-native';
import { validPoint, mapUserAgent, type SharedPoint } from './LocationPicker';

export function LocationPreview({ body }: { body: string }) {
  let point: SharedPoint;
  try { point = JSON.parse(body); if (!validPoint(point)) return null; } catch { return null; }
  const zoom = 14, count = 2 ** zoom;
  const x = (point.longitude + 180) / 360 * count;
  const latitude = Math.max(-85.0511, Math.min(85.0511, point.latitude)) * Math.PI / 180;
  const y = (1 - Math.log(Math.tan(latitude) + 1 / Math.cos(latitude)) / Math.PI) / 2 * count;
  const tileX = ((Math.floor(x) % count) + count) % count;
  const tileY = Math.min(count - 1, Math.max(0, Math.floor(y)));
  const url = 'https://www.openstreetmap.org/?mlat=' + point.latitude + '&mlon=' + point.longitude +
    '#map=16/' + point.latitude + '/' + point.longitude;
  return <Pressable accessibilityLabel="Open shared location" onPress={() => void Linking.openURL(url)}>
    <View style={{ width: 225, height: 170, overflow: 'hidden', borderRadius: 12, backgroundColor: '#e9efed' }}>
      <Image source={{ uri: 'https://tile.openstreetmap.org/' + zoom + '/' + tileX + '/' + tileY + '.png',
        headers: { 'User-Agent': mapUserAgent } }} style={{ width: 225, height: 170 }} resizeMode="stretch" />
      <Text style={{ position: 'absolute', left: Math.max(0, Math.min(205, (x - Math.floor(x)) * 225 - 10)),
        top: Math.max(0, Math.min(140, (y - Math.floor(y)) * 170 - 24)), fontSize: 24 }}>📍</Text>
      <Text style={{ position: 'absolute', bottom: 0, right: 0, fontSize: 9, backgroundColor: '#fff', color: '#243f39', padding: 2 }}>© OpenStreetMap contributors</Text>
    </View>
  </Pressable>;
}
