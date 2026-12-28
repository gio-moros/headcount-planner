import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Banner, Button, T } from './primitives';
import { colors, styles } from './theme';

export function ForecastProgress({
  label,
  error,
  retry,
}: {
  label: string;
  error?: string;
  retry?: () => void;
}) {
  if (error)
    return (
      <View style={{ alignItems: 'flex-start' }}>
        <Banner error>{error}</Banner>
        {retry && (
          <Button variant="secondary" onPress={retry}>
            Retry here (may briefly pause the page)
          </Button>
        )}
      </View>
    );
  return (
    <View style={[styles.row, { paddingVertical: 24 }]} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.accent} />
      <T>{label}</T>
    </View>
  );
}
