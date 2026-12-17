import React from 'react';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

interface Props {
  size?: number;
}

export const VoxaLogo: React.FC<Props> = ({ size = 44 }) => {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" fill="none">
      <Defs>
        <LinearGradient id="voxaEmerald" x1="12" y1="14" x2="52" y2="50" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#34D399" />
          <Stop offset="1" stopColor="#059669" />
        </LinearGradient>
      </Defs>
      <Rect width="64" height="64" rx="18" fill="#0A192F" />
      <Path
        d="M16 18L32 48L48 18H39.5L32 33.5L24.5 18H16Z"
        fill="url(#voxaEmerald)"
      />
      <Path
        d="M32 33.5L39.5 18H48L37.5 42L45 48H32V33.5Z"
        fill="#FFFFFF"
        fillOpacity="0.92"
      />
    </Svg>
  );
};
