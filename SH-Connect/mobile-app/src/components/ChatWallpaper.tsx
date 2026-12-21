import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Path, Pattern, Rect } from 'react-native-svg';
import type { ChatPreferences } from '@/services/chatPreferences';
import { useAppTheme } from '@/context/ThemeContext';

export function ChatWallpaper({ preferences }: { preferences: ChatPreferences }) {
  const {
    theme: { colors },
  } = useAppTheme();
  if (preferences.wallpaper)
    return (
      <Image
        source={{ uri: preferences.wallpaper }}
        style={StyleSheet.absoluteFillObject}
        resizeMode="cover"
      />
    );
  const palette = { plain: colors.background, mint: '#EAF7F1', dusk: '#172638', paper: '#F7F1E8' };
  const ink = preferences.pattern === 'dusk' ? '#30465D' : '#C5DCD1';
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFillObject, { backgroundColor: palette[preferences.pattern] }]}
    >
      {preferences.pattern !== 'plain' && (
        <Svg width="100%" height="100%">
          <Defs>
            <Pattern id="voxa-wallpaper" patternUnits="userSpaceOnUse" width="100" height="100">
              <Circle cx="25" cy="25" r="12" fill="none" stroke={ink} strokeWidth="1" />
              <Circle cx="75" cy="75" r="3" fill={ink} />
              <Path d="M65 20 L75 10 L85 20 L75 30 Z" fill="none" stroke={ink} strokeWidth="1" />
            </Pattern>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#voxa-wallpaper)" />
        </Svg>
      )}
    </View>
  );
}
