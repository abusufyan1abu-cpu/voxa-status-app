import React, { forwardRef } from 'react';
import { TextInput, type TextInputProps } from 'react-native';
import { useAppTheme } from '@/context/ThemeContext';

export const BubbleInput = forwardRef<TextInput, TextInputProps>((props, ref) => {
  const {
    theme: { colors },
  } = useAppTheme();
  const { style, placeholderTextColor, ...rest } = props;
  return (
    <TextInput
      ref={ref}
      {...rest}
      placeholderTextColor={placeholderTextColor ?? colors.textMuted}
      style={[
        {
          minHeight: 44,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surfaceSecondary,
          paddingHorizontal: 14,
          paddingVertical: 10,
          fontSize: 16,
          color: colors.textPrimary,
        },
        style,
        { borderRadius: 22 },
      ]}
    />
  );
});
BubbleInput.displayName = 'BubbleInput';
