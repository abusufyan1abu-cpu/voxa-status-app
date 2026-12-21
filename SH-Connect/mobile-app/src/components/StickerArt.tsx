import React from 'react';
import Svg, { Circle, Ellipse, Path, Rect, Text as SvgText } from 'react-native-svg';

export const stickerPack = [
  { id: 'hello', label: 'Hello', color: '#F4B95E' },
  { id: 'thanks', label: 'Thanks', color: '#8FCEB4' },
  { id: 'coffee', label: 'Coffee', color: '#C5A4E4' },
  { id: 'celebrate', label: 'Celebrate', color: '#F594A8' },
  { id: 'yes', label: 'Yes!', color: '#70B9DC' },
  { id: 'heart', label: 'Love', color: '#EE8E8E' },
] as const;

export function StickerArt({ id, size = 120 }: { id: string; size?: number }) {
  const sticker = stickerPack.find((item) => item.id === id);
  if (!sticker) return null;
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" accessibilityLabel={sticker.label}>
      <Ellipse cx="60" cy="106" rx="35" ry="5" fill="#102B3B" opacity={0.1} />
      <Rect x="9" y="8" width="102" height="96" rx="32" fill="#fff" />
      <Rect x="13" y="12" width="94" height="88" rx="29" fill={sticker.color} />
      {id === 'heart' ? (
        <Path d="M60 74 C20 52 32 27 48 35 L60 45 L72 35 C90 25 103 53 60 74Z" fill="#FFF3E6" />
      ) : id === 'coffee' ? (
        <>
          <Path d="M35 43 H76 V65 Q76 81 55 81 Q35 81 35 65Z" fill="#FFF5E7" />
          <Path d="M76 48 C99 44 98 72 77 69" fill="none" stroke="#FFF5E7" strokeWidth="7" />
          <Path
            d="M47 34 Q39 27 48 20 M62 34 Q54 27 63 20"
            fill="none"
            stroke="#785C99"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </>
      ) : id === 'yes' ? (
        <Path
          d="M31 56 L51 75 L88 35"
          fill="none"
          stroke="#F8FCFF"
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <>
          <Circle cx="60" cy="49" r="24" fill="#FFF4D9" />
          <Circle cx="51" cy="45" r="3" fill="#213B43" />
          <Circle cx="69" cy="45" r="3" fill="#213B43" />
          <Path
            d="M49 56 Q60 68 71 56"
            fill="none"
            stroke="#213B43"
            strokeWidth="3"
            strokeLinecap="round"
          />
          {id === 'celebrate' && (
            <>
              <Path
                d="M29 29 L22 21 M91 28 L99 20 M22 58 L16 62 M98 54 L106 59"
                stroke="#fff"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <Path d="M42 29 L59 11 L75 29Z" fill="#656AAB" />
            </>
          )}
          {id === 'hello' && <Path d="M84 58 Q98 37 102 46 L96 69 Q87 82 78 72" fill="#FFF4D9" />}
        </>
      )}
      <SvgText x="60" y="93" textAnchor="middle" fontSize="14" fontWeight="700" fill="#213B43">
        {sticker.label}
      </SvgText>
    </Svg>
  );
}
