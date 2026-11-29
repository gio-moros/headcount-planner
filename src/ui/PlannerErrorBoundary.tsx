import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

// Keep recovery independent of planner context, fonts and calculated data.
export class PlannerErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={styles.container}>
        <View style={styles.card} accessibilityRole="alert">
          <Text accessibilityRole="header" style={styles.title}>
            We couldn’t open this view.
          </Text>
          <Text style={styles.description}>
            Try again to reload your saved plans. You may need to re-enter recent unsaved edits. If
            this keeps happening, contact your workspace owner.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => this.setState({ failed: false })}
            style={styles.button}
          >
            <Text style={styles.buttonText}>Try again</Text>
          </Pressable>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: { maxWidth: 500, width: '100%', gap: 20 },
  title: { fontSize: 26, fontWeight: '600', color: colors.ink },
  description: { fontSize: 16, lineHeight: 24, color: colors.text },
  button: {
    alignSelf: 'flex-start',
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 8,
    backgroundColor: colors.accent,
  },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
});
