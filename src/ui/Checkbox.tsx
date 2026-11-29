import React from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { colors, styles } from './theme';

export function Checkbox({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  if (Platform.OS === 'web')
    return (
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          minHeight: 44,
          cursor: disabled ? 'default' : 'pointer',
          color: colors.text,
          fontFamily: 'DMSans_400Regular, sans-serif',
          fontSize: 14,
          opacity: disabled ? 0.5 : 1,
        }}
      >
        <input
          type="checkbox"
          aria-label={label}
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
          style={{ width: 22, height: 22, margin: 0, accentColor: colors.accent }}
        />
        <span>{checked ? 'Yes' : 'No'}</span>
      </label>
    );
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={[styles.row, { minHeight: 44, opacity: disabled ? 0.5 : 1 }]}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderWidth: 1,
          borderColor: colors.accent,
          borderRadius: 4,
          backgroundColor: checked ? colors.accent : '#FFF',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {checked && <Check size={15} color="#FFF" />}
      </View>
      <Text style={{ fontFamily: 'DMSans_400Regular', fontSize: 14, color: colors.text }}>
        {checked ? 'Yes' : 'No'}
      </Text>
    </Pressable>
  );
}
