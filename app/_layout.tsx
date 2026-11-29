import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Slot } from 'expo-router';
import { useFonts } from 'expo-font';
import { DMSans_400Regular } from '@expo-google-fonts/dm-sans/400Regular';
import { DMSans_500Medium } from '@expo-google-fonts/dm-sans/500Medium';
import { DMSans_600SemiBold } from '@expo-google-fonts/dm-sans/600SemiBold';
import { DMSans_700Bold } from '@expo-google-fonts/dm-sans/700Bold';
import { Manrope_600SemiBold } from '@expo-google-fonts/manrope/600SemiBold';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PlannerProvider } from '../src/data/PlannerContext';
import { AppShell } from '../src/ui/AppShell';
import { PlannerErrorBoundary } from '../src/ui/PlannerErrorBoundary';
import './global.css';
export default function RootLayout() {
  return (
    <PlannerErrorBoundary>
      <RootContent />
    </PlannerErrorBoundary>
  );
}
function RootContent() {
  const [loaded, error] = useFonts({
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_600SemiBold,
    DMSans_700Bold,
    Manrope_600SemiBold,
    Manrope_700Bold,
  });
  if (!loaded && !error)
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color="#2D6753" />
      </View>
    );
  return (
    <SafeAreaProvider>
      <PlannerProvider>
        <AppShell>
          <Slot />
        </AppShell>
      </PlannerProvider>
    </SafeAreaProvider>
  );
}
