import React, { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { colors, styles } from './theme';
import { filterSelectOptions, type SelectOption } from './selectOptions';
export type { SelectOption } from './selectOptions';
export function Select({
  value,
  options,
  onChange,
  label,
  disabled,
}: {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState('');
  const searchable = options.length > 12;
  const filtered = filterSelectOptions(options, searchable ? query : '', value);
  return (
    <View style={{ minWidth: 100, maxWidth: '100%', flexShrink: 1, gap: 5 }}>
      {searchable && (
        <TextInput
          accessibilityLabel={`Search ${label ?? 'options'}`}
          placeholder="Type to find…"
          editable={!disabled}
          value={query}
          onChangeText={setQuery}
          style={[styles.input, { minHeight: 34, fontSize: 12, paddingVertical: 6 }]}
        />
      )}
      {searchable && !!query.trim() && (
        <Text style={styles.caption}>
          {filtered.matches
            ? `${filtered.matches} matching options`
            : 'No matches. Current selection is retained.'}
        </Text>
      )}
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          onChange(e.target.value);
          setQuery('');
        }}
        style={{
          fontFamily: 'DMSans_400Regular, sans-serif',
          fontSize: 13,
          color: colors.ink,
          background: 'white',
          border: '1px solid #D7DED3',
          borderRadius: 7,
          minHeight: 40,
          padding: '8px 32px 8px 12px',
          width: '100%',
          cursor: disabled ? 'default' : 'pointer',
        }}
      >
        {filtered.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </View>
  );
}
