import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import { ArrowRight, X, type LucideIcon } from 'lucide-react-native';
import { colors, styles } from './theme';
import { Select, type SelectOption } from './Select';
import { Checkbox } from './Checkbox';
import { isSupportedDecimal } from '../domain/decimalInput';
export function T({ style, ...props }: TextProps) {
  return (
    <Text
      {...props}
      style={[{ fontFamily: 'DMSans_400Regular', fontSize: 14, color: colors.text }, style]}
    />
  );
}
export function Button({
  children,
  onPress,
  variant = 'primary',
  icon: Icon,
  disabled,
  small,
  testID,
}: {
  children: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: LucideIcon;
  disabled?: boolean;
  small?: boolean;
  testID?: string;
}) {
  const primary = variant === 'primary';
  const danger = variant === 'danger';
  const foreground = primary ? '#FFF' : danger ? colors.red : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      style={({ hovered, pressed }: any) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 7,
        paddingHorizontal: small ? 12 : 16,
        height: small ? 33 : 41,
        borderRadius: 7,
        borderWidth: variant === 'secondary' ? 1 : 0,
        borderColor: colors.line,
        backgroundColor: primary
          ? colors.accent
          : danger
            ? colors.redBg
            : variant === 'secondary'
              ? '#FFF'
              : hovered
                ? colors.light
                : 'transparent',
        opacity: disabled ? 0.4 : pressed ? 0.75 : 1,
      })}
    >
      {Icon && <Icon size={small ? 14 : 16} color={foreground} strokeWidth={1.8} />}
      <T style={{ fontSize: small ? 12 : 13, fontFamily: 'DMSans_600SemiBold', color: foreground }}>
        {children}
      </T>
    </Pressable>
  );
}
export function Chip({
  children,
  tone = 'green',
}: {
  children: string;
  tone?: 'green' | 'amber' | 'red' | 'neutral';
}) {
  const fg =
    tone === 'amber'
      ? colors.amber
      : tone === 'red'
        ? colors.red
        : tone === 'neutral'
          ? colors.muted
          : colors.accent;
  return (
    <View
      style={[
        styles.chip,
        {
          alignSelf: 'flex-start',
          backgroundColor:
            tone === 'amber'
              ? colors.amberBg
              : tone === 'red'
                ? colors.redBg
                : tone === 'neutral'
                  ? '#F0F2EE'
                  : colors.light,
        },
      ]}
    >
      <T style={{ fontSize: 11, fontFamily: 'DMSans_600SemiBold', color: fg }}>{children}</T>
    </View>
  );
}
export function PageHeading({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <View style={{ marginBottom: 28, gap: 10 }}>
      <T
        style={{
          fontSize: 10,
          letterSpacing: 1.8,
          fontFamily: 'DMSans_700Bold',
          color: colors.muted,
        }}
      >
        {eyebrow.toUpperCase()}
      </T>
      <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <View style={{ gap: 7, flex: 1, minWidth: 260 }}>
          <T accessibilityRole="header" style={styles.title}>
            {title}
          </T>
          <T style={styles.subtitle}>{description}</T>
        </View>
        <View style={[styles.row, { flexWrap: 'wrap', maxWidth: '100%' }]}>{actions}</View>
      </View>
    </View>
  );
}
export function Empty({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <View style={{ padding: 42, alignItems: 'center', gap: 12 }}>
      <View
        style={{
          width: 42,
          height: 42,
          borderRadius: 13,
          backgroundColor: colors.light,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ArrowRight size={20} color={colors.accent} />
      </View>
      <T style={styles.sectionTitle}>{title}</T>
      <T style={[styles.subtitle, { textAlign: 'center', maxWidth: 440 }]}>{description}</T>
      {action}
    </View>
  );
}
export function Banner({
  children,
  error = false,
}: {
  children: React.ReactNode;
  error?: boolean;
}) {
  return (
    <View
      accessibilityRole={error ? 'alert' : undefined}
      style={{
        padding: 15,
        borderRadius: 9,
        backgroundColor: error ? colors.redBg : colors.amberBg,
        marginBottom: 18,
      }}
    >
      <T style={{ fontSize: 13, color: error ? colors.red : colors.amber, lineHeight: 20 }}>
        {children}
      </T>
    </View>
  );
}
export type Field = {
  key: string;
  label: string;
  type?: 'number' | 'date' | 'select' | 'textarea' | 'checkbox' | 'password';
  options?: SelectOption[];
  hint?: string;
  required?: boolean;
  placeholder?: string;
  section?: string;
  hide?: (values: Record<string, any>) => boolean;
};
export type FormConfig = {
  title: string;
  subtitle?: string;
  fields: Field[];
  initial: Record<string, any>;
  save: (values: Record<string, any>) => Promise<void>;
  submitLabel?: string;
};
export function FormDialog({
  config,
  onClose,
}: {
  config: FormConfig | null;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, any>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const savingRef = useRef(false);
  const firstField = useRef<React.ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    setValues(config?.initial ?? {});
    setError('');
  }, [config]);
  if (!config) return null;
  const submit = async () => {
    if (savingRef.current) return;
    const visible = config.fields.filter((f) => !f.hide?.(values));
    for (const field of visible) {
      if (field.required && field.type === 'checkbox' && values[field.key] !== true) {
        setError('Check the required confirmation before continuing.');
        return;
      }
      if (
        field.required &&
        (values[field.key] === '' || values[field.key] === null || values[field.key] === undefined)
      ) {
        setError(`${field.label} is required.`);
        return;
      }
      if (
        field.type === 'number' &&
        values[field.key] !== '' &&
        values[field.key] != null &&
        !isSupportedDecimal(String(values[field.key]).trim())
      ) {
        setError(`${field.label} must be a number. Enter a decimal within supported precision.`);
        return;
      }
    }
    savingRef.current = true;
    setBusy(true);
    setError('');
    try {
      await config.save(values);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      savingRef.current = false;
    }
  };
  return (
    <Modal
      transparent
      visible
      animationType={Platform.OS === 'web' ? 'none' : 'fade'}
      accessibilityLabel={config.title}
      onShow={() => firstField.current?.focus()}
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: '#14261E70',
          justifyContent: 'center',
          alignItems: 'center',
          padding: 24,
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: '#FFF',
            borderRadius: 16,
            width: '100%',
            maxWidth: 650,
            maxHeight: '92%',
            overflow: 'hidden',
            boxShadow: '0 25px 90px #14261E40',
          }}
        >
          <View style={{ padding: 24, borderBottomWidth: 1, borderColor: colors.line }}>
            <View style={[styles.row, { justifyContent: 'space-between' }]}>
              <T accessibilityRole="header" style={styles.sectionTitle}>
                {config.title}
              </T>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close dialog"
                disabled={busy}
                onPress={onClose}
              >
                <X size={20} color={colors.muted} />
              </Pressable>
            </View>
            {!!config.subtitle && (
              <T style={[styles.caption, { marginTop: 8 }]}>{config.subtitle}</T>
            )}
          </View>
          {!!error && <Banner error>{error}</Banner>}
          <ScrollView
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ padding: 24, gap: 16 }}
            keyboardShouldPersistTaps="handled"
          >
            {config.fields
              .filter((f) => !f.hide?.(values))
              .map((field, index) => (
                <View key={field.key}>
                  {!!field.section && (
                    <T
                      style={[
                        styles.sectionTitle,
                        { fontSize: 14, marginTop: 8, marginBottom: 14 },
                      ]}
                    >
                      {field.section}
                    </T>
                  )}
                  <T style={styles.label}>
                    {field.label}
                    {field.required ? ' *' : ''}
                  </T>
                  {field.type === 'select' ? (
                    <Select
                      value={String(values[field.key] ?? '')}
                      options={field.options ?? []}
                      onChange={(v) => setValues((old) => ({ ...old, [field.key]: v }))}
                      label={field.label}
                      disabled={busy}
                    />
                  ) : field.type === 'checkbox' ? (
                    <Checkbox
                      label={field.label}
                      checked={!!values[field.key]}
                      disabled={busy}
                      onChange={(checked) => setValues((old) => ({ ...old, [field.key]: checked }))}
                    />
                  ) : (
                    <TextInput
                      accessibilityLabel={field.label}
                      ref={index === 0 ? firstField : undefined}
                      editable={!busy}
                      value={String(values[field.key] ?? '')}
                      onChangeText={(v) => setValues((old) => ({ ...old, [field.key]: v }))}
                      placeholder={field.placeholder ?? (field.type === 'date' ? 'YYYY-MM-DD' : '')}
                      placeholderTextColor={colors.faint}
                      keyboardType={field.type === 'number' ? 'decimal-pad' : 'default'}
                      secureTextEntry={field.type === 'password'}
                      multiline={field.type === 'textarea'}
                      style={[
                        styles.input,
                        field.type === 'textarea' && { minHeight: 100, textAlignVertical: 'top' },
                      ]}
                    />
                  )}
                  {!!field.hint && <T style={[styles.caption, { marginTop: 5 }]}>{field.hint}</T>}
                </View>
              ))}
          </ScrollView>
          <View
            style={[
              styles.row,
              {
                padding: 20,
                borderTopWidth: 1,
                borderColor: colors.line,
                justifyContent: 'flex-end',
              },
            ]}
          >
            {busy && <ActivityIndicator color={colors.accent} />}
            <Button variant="secondary" onPress={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button onPress={submit} disabled={busy}>
              {config.submitLabel ?? 'Save changes'}
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  );
}
export function DataTable({
  label,
  columns,
  rows,
  minWidth = 650,
  fitColumns = false,
}: {
  label?: string;
  columns: { label: string; flex?: number; width?: number }[];
  rows: React.ReactNode[][];
  minWidth?: number;
  fitColumns?: boolean;
}) {
  return (
    <ScrollView
      horizontal
      contentContainerStyle={fitColumns ? { width: '100%', minWidth } : { minWidth: '100%' }}
    >
      <View role="table" accessibilityLabel={label} style={{ minWidth, flex: 1 }}>
        <View role="row" style={[styles.tableHeader, { gap: 12 }]}>
          {columns.map((c, i) => (
            <T
              key={i}
              role="columnheader"
              style={{
                flex: c.width ? undefined : (c.flex ?? 1),
                width: c.width,
                fontSize: 10,
                letterSpacing: 0.7,
                color: colors.muted,
                fontFamily: 'DMSans_600SemiBold',
              }}
            >
              {c.label.toUpperCase()}
            </T>
          ))}
        </View>
        {rows.map((row, i) => (
          <View key={i} role="row" style={styles.tableRow}>
            {row.map((cell, j) => (
              <View
                key={j}
                role="cell"
                style={{
                  flex: columns[j]?.width ? undefined : (columns[j]?.flex ?? 1),
                  width: columns[j]?.width,
                  paddingVertical: 10,
                }}
              >
                {typeof cell === 'string' || typeof cell === 'number' ? (
                  <T style={{ fontSize: 13 }}>{cell}</T>
                ) : (
                  cell
                )}
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}
