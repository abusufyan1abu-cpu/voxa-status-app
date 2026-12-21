import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import * as Location from 'expo-location';
import { useAppTheme } from '@/context/ThemeContext';

export type SharedPoint = { latitude: number; longitude: number };
export function validPoint(point: SharedPoint): boolean {
  return Number.isFinite(point.latitude) && Number.isFinite(point.longitude) &&
    Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180;
}
export const mapUserAgent = 'VOXA-Private-Messenger/1.0 (Android)';

function mapHtml(point: SharedPoint, zoom: number): string {
  return `<!doctype html><html><head>
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https://tile.openstreetmap.org; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
  <style>
  html,body{margin:0;height:100%;overflow:hidden;background:#e9efed;font-family:sans-serif}
  #map{position:absolute;inset:0;touch-action:none}
  #tiles{position:absolute;inset:0;pointer-events:none}
  .tile{position:absolute;width:256px;height:256px}
  .pin{position:absolute;left:50%;top:50%;color:#008675;font-size:34px;transform:translate(-50%,-100%);pointer-events:none}
  .zoom{position:absolute;right:12px;top:12px;display:grid;gap:6px}
  .zoom button{width:44px;height:44px;border:0;border-radius:12px;background:white;font-size:25px;color:#183c43}
  .credit{position:absolute;bottom:4px;right:4px;background:#fff;padding:4px;font-size:11px;color:#204b43}
  </style></head><body>
  <div id="map"><div id="tiles"></div></div><div class="pin">📍</div>
  <div class="zoom"><button id="plus">+</button><button id="minus">−</button></div>
  <a class="credit" href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
  <script>
  let zoom = ${zoom};
  const initial = ${JSON.stringify(point)};
  const layer = document.getElementById('tiles');
  const map = document.getElementById('map');
  function project(latitude, longitude) {
    const size = 256 * Math.pow(2, zoom);
    const angle = Math.max(-85.0511, Math.min(85.0511, latitude)) * Math.PI / 180;
    return {
      x: (longitude + 180) / 360 * size,
      y: (1 - Math.log(Math.tan(angle) + 1 / Math.cos(angle)) / Math.PI) / 2 * size
    };
  }
  let center = project(initial.latitude, initial.longitude);
  function coordinates() {
    const size = 256 * Math.pow(2, zoom);
    center.x = ((center.x % size) + size) % size;
    center.y = Math.max(0, Math.min(size, center.y));
    return {
      latitude: Math.atan(Math.sinh(Math.PI * (1 - 2 * center.y / size))) * 180 / Math.PI,
      longitude: center.x / size * 360 - 180
    };
  }
  function announce() {
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'point', ...coordinates() }));
  }
  function draw() {
    const width = window.innerWidth, height = window.innerHeight;
    const limit = Math.pow(2, zoom);
    layer.textContent = '';
    const firstX = Math.floor((center.x - width / 2) / 256);
    const lastX = Math.floor((center.x + width / 2) / 256);
    const firstY = Math.max(0, Math.floor((center.y - height / 2) / 256));
    const lastY = Math.min(limit - 1, Math.floor((center.y + height / 2) / 256));
    for (let x = firstX; x <= lastX; x++) {
      for (let y = firstY; y <= lastY; y++) {
        const tile = document.createElement('img');
        tile.className = 'tile'; tile.draggable = false; tile.alt = '';
        tile.style.left = (x * 256 - center.x + width / 2) + 'px';
        tile.style.top = (y * 256 - center.y + height / 2) + 'px';
        tile.src = 'https://tile.openstreetmap.org/' + zoom + '/' + ((x % limit + limit) % limit) + '/' + y + '.png';
        tile.onerror = () => window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'map-error' }));
        layer.appendChild(tile);
      }
    }
  }
  let drag = null;
  map.onpointerdown = event => {
    drag = { x: event.clientX, y: event.clientY };
    map.setPointerCapture(event.pointerId);
  };
  map.onpointermove = event => {
    if (drag) layer.style.transform = 'translate(' + (event.clientX - drag.x) + 'px,' + (event.clientY - drag.y) + 'px)';
  };
  map.onpointerup = event => {
    if (!drag) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) < 6) {
      center.x += event.clientX - window.innerWidth / 2;
      center.y += event.clientY - window.innerHeight / 2;
    } else { center.x -= dx; center.y -= dy; }
    drag = null; layer.style.transform = '';
    coordinates(); draw(); announce();
  };
  map.onpointercancel = () => { drag = null; layer.style.transform = ''; };
  function changeZoom(delta) {
    const next = Math.max(2, Math.min(18, zoom + delta));
    const factor = Math.pow(2, next - zoom);
    center.x *= factor; center.y *= factor; zoom = next;
    draw(); announce();
  }
  document.getElementById('plus').onclick = () => changeZoom(1);
  document.getElementById('minus').onclick = () => changeZoom(-1);
  window.onresize = draw;
  draw();
  </script></body></html>`;
}

export function LocationPicker({ onBack, onSend }: {
  onBack: () => void; onSend: (point: SharedPoint) => Promise<void>;
}) {
  const { theme: { colors } } = useAppTheme();
  const [seed, setSeed] = useState<SharedPoint>({ latitude: 0, longitude: 0 });
  const [point, setPoint] = useState<SharedPoint>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const source = useMemo(() => ({ html: mapHtml(seed, point ? 15 : 2) }), [seed]);

  async function currentLocation() {
    if (busy) return;
    setBusy(true); setNotice('');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error('Allow location access to use GPS, or select a point on the map.');
      const result = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const next = { latitude: result.coords.latitude, longitude: result.coords.longitude };
      setPoint(next); setSeed(next);
    } catch (error) { setNotice((error as Error).message); }
    finally { setBusy(false); }
  }

  return <View style={{ flex: 1, backgroundColor: colors.background }}>
    <View style={{ padding: 14, gap: 10 }}>
      <Pressable onPress={onBack} style={{ minHeight: 40, justifyContent: 'center' }}>
        <Text style={{ color: colors.emerald }}>‹ Back</Text>
      </Pressable>
      <Text style={{ color: colors.textPrimary, fontSize: 20, fontWeight: '700' }}>Share a location</Text>
      <Pressable disabled={busy} onPress={() => void currentLocation()} style={{ minHeight: 42, justifyContent: 'center' }}>
        <Text style={{ color: colors.emerald, fontWeight: '600' }}>Use my current location</Text>
      </Pressable>
      {notice ? <Text style={{ color: colors.danger }}>{notice}</Text> : null}
      {busy && <ActivityIndicator color={colors.emerald} />}
    </View>
    <WebView source={source} userAgent={mapUserAgent} javaScriptEnabled originWhitelist={['*']}
      allowFileAccess={false} javaScriptCanOpenWindowsAutomatically={false} domStorageEnabled={false}
      onShouldStartLoadWithRequest={request => {
        if (request.url === 'about:blank') return true;
        if (request.url === 'https://www.openstreetmap.org/copyright') void Linking.openURL(request.url);
        return false;
      }}
      onMessage={event => {
        try {
          const value = JSON.parse(event.nativeEvent.data);
          if (value.type === 'point' && validPoint(value)) {
            setPoint({ latitude: value.latitude, longitude: value.longitude }); setNotice('');
          }
          if (value.type === 'map-error') setNotice('Map tiles could not load. Check your internet connection.');
        } catch {}
      }} />
    <View style={{ padding: 16, gap: 8 }}>
      <Text style={{ color: colors.textSecondary }}>{point
        ? point.latitude.toFixed(5) + ', ' + point.longitude.toFixed(5)
        : 'Tap or move the map to choose a location.'}</Text>
      <Pressable disabled={!point || busy} onPress={async () => {
        if (!point) return;
        setBusy(true);
        try { await onSend(point); }
        catch (error) { setNotice((error as Error).message); }
        finally { setBusy(false); }
      }} style={{ padding: 14, borderRadius: 24, alignItems: 'center', backgroundColor: colors.emerald, opacity: !point || busy ? 0.5 : 1 }}>
        <Text style={{ color: '#fff', fontWeight: '700' }}>Send this location</Text>
      </Pressable>
    </View>
  </View>;
}
