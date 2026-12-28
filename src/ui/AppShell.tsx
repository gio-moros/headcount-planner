import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { router, usePathname } from 'expo-router';
import {
  ArrowUpRight,
  BarChart3,
  BriefcaseBusiness,
  CalendarRange,
  Check,
  ChevronRight,
  GitBranch,
  Layers3,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings2,
  UserPlus,
  Users,
  X,
} from 'lucide-react-native';
import { usePlanner } from '../data/PlannerContext';
import { useSignOut } from '../data/useSignOut';
import { supabase } from '../data/supabase';
import { ENGINE_VERSION } from '../domain/forecast';
import { ForecastProgress } from './ForecastProgress';
import { AuthScreen, WorkspaceSetup } from './AuthScreen';
import { Select } from './Select';
import { Banner, Button, T } from './primitives';
import { colors, styles } from './theme';
const nav = [
  { href: '/', label: 'Overview', icon: LayoutDashboard },
  { href: '/efficiency', label: 'Efficiency & tradeoffs', icon: BarChart3 },
  { href: '/teams', label: 'Teams & positions', icon: Users },
  { href: '/projects', label: 'Projects', icon: BriefcaseBusiness },
  { href: '/planning', label: 'Planning workspace', icon: GitBranch },
  { href: '/roadmap', label: 'Roadmap', icon: CalendarRange },
  { href: '/resources', label: 'Resource allocations', icon: Layers3 },
  { href: '/hiring', label: 'Hiring plan', icon: UserPlus },
  { href: '/forecast', label: 'Financial forecast', icon: BarChart3 },
  { href: '/scenarios', label: 'Scenarios', icon: GitBranch },
];
export function AppShell({ children }: { children: React.ReactNode }) {
  const p = usePlanner();
  const path = usePathname();
  const { width } = useWindowDimensions();
  const [menu, setMenu] = useState(false);
  const {
    signOut,
    signingOut,
    signOutError: authError,
    clearSignOutError,
  } = useSignOut(`${p.mode}:${p.session?.user.id ?? ''}`);
  const compact = width < 1000;
  const active = nav.find((n) => n.href === path)?.label ?? 'Settings';
  if (p.loading)
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.bg,
          justifyContent: 'center',
          alignItems: 'center',
          gap: 16,
        }}
      >
        <ActivityIndicator color={colors.accent} />
        <T>Opening your planning workspace…</T>
      </View>
    );
  if (p.mode === 'cloud' && !p.session) return <AuthScreen />;
  if (!p.scenario) {
    if (p.error)
      return (
        <View
          style={{ flex: 1, padding: 50, justifyContent: 'center', alignItems: 'center', gap: 15 }}
        >
          <Banner error>{p.error}</Banner>
          <Button onPress={() => void p.reload()}>Try again</Button>
          {p.mode === 'cloud' && (
            <>
              {!!authError && <Banner error>{authError}</Banner>}
              <Button variant="secondary" disabled={signingOut} onPress={() => void signOut()}>
                {signingOut ? 'Signing out…' : 'Sign out'}
              </Button>
            </>
          )}
        </View>
      );
    return <WorkspaceSetup />;
  }
  const sidebar = (
    <ScrollView
      style={{
        width: 232,
        backgroundColor: colors.sidebar,
        borderRightWidth: 1,
        borderColor: colors.line,
        flex: 1,
      }}
      contentContainerStyle={{
        paddingHorizontal: 17,
        paddingTop: 28,
        paddingBottom: 22,
        flexGrow: 1,
      }}
    >
      <View style={[styles.row, { paddingHorizontal: 14, marginBottom: 42, gap: 10 }]}>
        <View
          style={{
            backgroundColor: colors.ink,
            borderRadius: 9,
            width: 34,
            height: 34,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Layers3 color={colors.lime} size={20} strokeWidth={1.7} />
        </View>
        <T
          style={{
            fontFamily: 'Manrope_700Bold',
            fontSize: 26,
            letterSpacing: -1.2,
            color: colors.ink,
          }}
        >
          forma<T style={{ fontSize: 26, color: '#9BB483' }}>.</T>
        </T>
        {compact && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close navigation"
            onPress={() => setMenu(false)}
            style={{ marginLeft: 'auto' }}
          >
            <X size={20} color={colors.ink} />
          </Pressable>
        )}
      </View>
      <T
        style={{
          fontSize: 9,
          letterSpacing: 1.8,
          color: colors.muted,
          fontFamily: 'DMSans_700Bold',
          paddingHorizontal: 15,
          marginBottom: 14,
        }}
      >
        PLANNING WORKSPACE
      </T>
      <View style={{ gap: 5 }}>
        {nav.map((item) => (
          <Pressable
            key={item.href}
            accessibilityRole="link"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: path === item.href }}
            onPress={() => {
              router.push(item.href as any);
              setMenu(false);
            }}
            style={({ hovered }: any) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingHorizontal: 15,
              height: 43,
              borderRadius: 7,
              backgroundColor: path === item.href ? '#DEE8D7' : hovered ? '#E8EDE2' : 'transparent',
            })}
          >
            <item.icon
              size={17}
              strokeWidth={1.7}
              color={path === item.href ? colors.ink : colors.muted}
            />
            <T
              style={{
                fontFamily: path === item.href ? 'DMSans_600SemiBold' : 'DMSans_400Regular',
                fontSize: 13,
                color: path === item.href ? colors.ink : colors.muted,
              }}
            >
              {item.label}
            </T>
            {path === item.href && (
              <View
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: 5,
                  backgroundColor: colors.accent,
                  marginLeft: 'auto',
                }}
              />
            )}
          </Pressable>
        ))}
      </View>
      <View style={{ flex: 1, minHeight: 40 }} />
      <View
        style={{
          backgroundColor: '#E5EBDD',
          borderRadius: 12,
          padding: 17,
          marginBottom: 24,
          gap: 10,
        }}
      >
        <View style={styles.row}>
          <GitBranch size={17} color={colors.accent} />
          <T style={{ fontSize: 12, fontFamily: 'DMSans_600SemiBold' }}>Make room for what if.</T>
        </View>
        <T style={{ fontSize: 11, color: colors.muted, lineHeight: 18 }}>
          Explore a different hiring plan without changing your baseline.
        </T>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            router.push('/scenarios');
            setMenu(false);
          }}
          style={styles.row}
        >
          <T style={{ fontSize: 11, fontFamily: 'DMSans_600SemiBold', color: colors.accent }}>
            Compare scenarios
          </T>
          <ArrowUpRight size={13} color={colors.accent} />
        </Pressable>
      </View>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Settings"
        onPress={() => {
          router.push('/settings');
          setMenu(false);
        }}
        style={[
          styles.row,
          {
            padding: 13,
            backgroundColor: path === '/settings' ? '#DEE8D7' : 'transparent',
            borderRadius: 7,
          },
        ]}
      >
        <Settings2 size={17} color={colors.muted} />
        <T style={{ fontSize: 13, color: colors.muted }}>Settings & data</T>
      </Pressable>
      <View
        style={{
          marginTop: 18,
          borderTopWidth: 1,
          borderColor: colors.line,
          paddingTop: 20,
          paddingHorizontal: 10,
          gap: 7,
        }}
      >
        <View style={[styles.row, { gap: 8 }]}>
          <View
            style={{
              width: 6,
              height: 6,
              borderRadius: 4,
              backgroundColor: p.mode === 'local' ? '#BB9859' : colors.accent,
            }}
          />
          <T style={{ fontSize: 11, fontFamily: 'DMSans_600SemiBold' }}>
            {p.mode === 'local' ? 'Local demo' : 'Shared workspace'}
          </T>
        </View>
        <T style={{ fontSize: 10, color: colors.muted, lineHeight: 16 }}>
          {p.mode === 'local'
            ? 'Illustrative data · saved in this browser'
            : 'All members can view compensation'}
        </T>
        {p.mode === 'local' && supabase && (
          <Button small variant="ghost" onPress={() => p.setDemo(false)}>
            Open shared workspace
          </Button>
        )}
      </View>
    </ScrollView>
  );
  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.bg }}>
      {!compact && <View style={{ width: 232 }}>{sidebar}</View>}
      {compact && menu && (
        <View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
            zIndex: 100,
            backgroundColor: '#13291C66',
            flexDirection: 'row',
          }}
        >
          <View style={{ width: 232 }}>{sidebar}</View>
          <Pressable
            accessibilityLabel="Dismiss navigation"
            accessibilityRole="button"
            style={{ flex: 1 }}
            onPress={() => setMenu(false)}
          />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View
          style={[
            styles.row,
            {
              height: 72,
              borderBottomWidth: 1,
              borderColor: colors.line,
              paddingHorizontal: compact ? 20 : 36,
              justifyContent: 'space-between',
              backgroundColor: '#FCFDF9',
            },
          ]}
        >
          <View style={[styles.row, { gap: 10 }]}>
            {compact && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open navigation"
                onPress={() => setMenu(true)}
              >
                <Menu size={22} color={colors.ink} />
              </Pressable>
            )}
            <T style={{ fontSize: 12, color: colors.muted }}>{p.workspace?.name}</T>
            <ChevronRight size={12} color={colors.faint} />
            <T style={{ fontSize: 12 }}>{active}</T>
          </View>
          <View style={styles.row}>
            <T
              style={{ fontSize: 10, color: colors.muted, display: width < 600 ? 'none' : 'flex' }}
            >
              {p.saving
                ? p.savingScenarioId && p.savingScenarioId !== p.scenario.id
                  ? 'Saving another plan…'
                  : 'Saving…'
                : p.saveUnconfirmed
                  ? 'Save not confirmed'
                  : p.mode === 'local'
                    ? 'Saved locally'
                    : 'Saved to workspace'}
            </T>
            <View
              style={{ width: 1, height: 19, backgroundColor: colors.line, marginHorizontal: 3 }}
            />
            <T style={{ fontSize: 11, color: colors.muted }}>USD</T>
            <View
              style={{
                width: 30,
                height: 30,
                borderRadius: 20,
                backgroundColor: '#E4EACF',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <T style={{ fontSize: 10, fontFamily: 'DMSans_700Bold' }}>
                {p.session?.user.email?.slice(0, 2).toUpperCase() ?? 'YO'}
              </T>
            </View>
            {p.mode === 'cloud' && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={signingOut ? 'Signing out…' : 'Sign out'}
                accessibilityState={{ disabled: signingOut }}
                disabled={signingOut}
                onPress={() => void signOut()}
              >
                <LogOut size={15} color={colors.muted} />
              </Pressable>
            )}
          </View>
        </View>
        <View
          style={[
            styles.row,
            {
              justifyContent: 'space-between',
              paddingHorizontal: compact ? 20 : 36,
              paddingTop: 21,
              paddingBottom: 17,
              flexWrap: 'wrap',
            },
          ]}
        >
          <View style={[styles.row, { gap: 10 }]}>
            <GitBranch size={15} color={colors.muted} />
            <Select
              label="Active scenario"
              value={p.scenario.id}
              options={p.scenarios.map((s) => ({
                label: `${s.name}${s.kind === 'snapshot' ? ' · Snapshot' : ''}${p.unconfirmedScenarioIds?.has(s.id) ? ' · Save not confirmed' : ''}`,
                value: s.id,
              }))}
              onChange={p.selectScenario}
            />
            {p.scenario.kind === 'snapshot' && (
              <T style={{ fontSize: 11, color: colors.amber }}>
                Read-only{p.forecast ? ` · Engine ${p.forecast.version}` : ''}
              </T>
            )}
          </View>
          <View style={styles.row}>
            {p.workspaces.length > 1 && (
              <Select
                label="Active workspace"
                value={p.workspace?.id ?? ''}
                onChange={(id) => void p.switchWorkspace(id)}
                options={p.workspaces.map((w) => ({ label: w.name, value: w.id }))}
              />
            )}
            <T style={{ fontSize: 11, color: colors.muted }}>
              {p.scenario.inputs.assumptions.horizonMonths}-month outlook ·{' '}
              {p.scenario.inputs.assumptions.startDate.slice(0, 7)}
            </T>
          </View>
        </View>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            paddingHorizontal: compact ? 20 : 36,
            paddingTop: 10,
            paddingBottom: 40,
          }}
        >
          {p.saveUnconfirmed && !p.error && !authError && (
            <View style={[styles.wrap, { marginBottom: 16, alignItems: 'center' }]}>
              <T style={{ color: colors.amber, fontSize: 13 }}>
                Changes to this plan are unconfirmed. Check the saved revision before relying on
                these figures.
              </T>
              <Button variant="secondary" small onPress={() => void p.reload()}>
                Reload latest plan
              </Button>
            </View>
          )}
          {!!(p.error || authError) && (
            <View style={[styles.error, { marginBottom: 20, gap: 12 }]}>
              <T accessibilityRole="alert" style={{ color: colors.red }}>
                {p.error || authError}
              </T>
              <View style={styles.row}>
                <Button variant="secondary" small onPress={() => void p.reload()}>
                  Reload latest plan
                </Button>
                <Button
                  variant="ghost"
                  small
                  onPress={() => {
                    p.clearError();
                    clearSignOutError();
                  }}
                >
                  Dismiss
                </Button>
              </View>
            </View>
          )}
          {p.scenario.kind === 'snapshot' &&
            p.forecast &&
            p.forecast.version !== ENGINE_VERSION && (
              <Banner>
                This review retains its earlier calculation version. Duplicate it in Scenarios to
                recalculate an editable plan with the latest corrections. The saved review stays
                unchanged.
              </Banner>
            )}
          {!p.forecast && (
            <ForecastProgress
              label="Calculating forecast…"
              error={p.forecastError}
              retry={p.retryForecast}
            />
          )}
          {children}
        </ScrollView>
      </View>
      {p.notice && (
        <View
          accessibilityLiveRegion="polite"
          style={{
            position: 'absolute',
            bottom: 24,
            right: 26,
            backgroundColor: colors.ink,
            paddingVertical: 14,
            paddingHorizontal: 20,
            borderRadius: 10,
            maxWidth: 430,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            boxShadow: '0 8px 30px #16331B25',
          }}
        >
          <Check size={16} color={colors.lime} />
          <T style={{ color: '#FFF', fontSize: 12, flexShrink: 1 }}>{p.notice}</T>
        </View>
      )}
    </View>
  );
}
