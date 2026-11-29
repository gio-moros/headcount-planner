import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { styles } from './theme';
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
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const filtered = filterSelectOptions(options, options.length > 12 ? query : '', value);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        style={styles.input}
        onPress={() => {
          setQuery('');
          setOpen(true);
        }}
      >
        <Text>{options.find((o) => o.value === value)?.label ?? 'Select'}</Text>
      </Pressable>
      <Modal transparent visible={open} onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 30 }}>
          <Pressable
            accessibilityLabel="Close options"
            onPress={() => setOpen(false)}
            style={{ position: 'absolute', inset: 0 }}
          />
          <View style={[styles.card, { maxHeight: '85%', gap: 10 }]}>
            {options.length > 12 && (
              <TextInput
                accessibilityLabel={`Search ${label ?? 'options'}`}
                placeholder="Type to find…"
                value={query}
                onChangeText={setQuery}
                style={styles.input}
              />
            )}
            {!!query.trim() && !filtered.matches && (
              <Text style={styles.caption}>No matches. Current selection is retained.</Text>
            )}
            <ScrollView>
              {filtered.options.map((o) => (
                <Pressable
                  key={o.value}
                  onPress={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                  style={{ padding: 16 }}
                >
                  <Text>{o.label}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              onPress={() => setOpen(false)}
              style={{ padding: 10 }}
            >
              <Text>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}
