import { TrueSheet } from '@lodev09/react-native-true-sheet';
import Constants from 'expo-constants';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';

type InjectedMode = 'none' | 'black-bg' | 'disable-zoom';
type ContainerMode = 'modal' | 'true-sheet' | 'plain';
type MediaRequiresUserAction = 'default' | 'true' | 'false';

type HarnessState = {
  allowsInlineMediaPlayback: boolean;
  injectedMode: InjectedMode;
  mediaPlaybackRequiresUserAction: MediaRequiresUserAction;
  containerMode: ContainerMode;
  startInLoadingState: boolean;
};

type LogEntry = {
  id: number;
  label: string;
  detail: string;
};

const BLACK_BG_JS = `
  document.documentElement.style.backgroundColor = '#000';
  document.body.style.backgroundColor = '#000';
  true;
`;

const DISABLE_ZOOM_JS = `
var m = document.querySelector('meta[name="viewport"]');
if (!m) { m = document.createElement("meta"); m.name = "viewport"; document.head.appendChild(m); }
m.content = "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no";
true;
`;

const depositPreset: HarnessState = {
  allowsInlineMediaPlayback: true,
  injectedMode: 'black-bg',
  mediaPlaybackRequiresUserAction: 'false',
  containerMode: 'modal',
  startInLoadingState: false,
};

const withdrawalPreset: HarnessState = {
  allowsInlineMediaPlayback: false,
  injectedMode: 'disable-zoom',
  mediaPlaybackRequiresUserAction: 'default',
  containerMode: 'modal',
  startInLoadingState: true,
};

const currentFrontendPreset: HarnessState = {
  allowsInlineMediaPlayback: false,
  injectedMode: 'disable-zoom',
  mediaPlaybackRequiresUserAction: 'default',
  containerMode: 'true-sheet',
  startInLoadingState: false,
};

function getDevServerBaseUrl() {
  if (Platform.OS === 'web') {
    return '';
  }

  const hostUri = Constants.expoConfig?.hostUri;
  if (!hostUri) {
    return '';
  }

  return `http://${hostUri}`;
}

function getInjectedJavaScript(mode: InjectedMode) {
  if (mode === 'black-bg') {
    return BLACK_BG_JS;
  }
  if (mode === 'disable-zoom') {
    return DISABLE_ZOOM_JS;
  }
  return undefined;
}

function formatLogDetail(value: unknown) {
  if (typeof value === 'string') {
    return value;
  }

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function ControlButton({
  active,
  label,
  onPress,
}: {
  active?: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        active && styles.buttonActive,
        pressed && styles.buttonPressed,
      ]}>
      <Text style={[styles.buttonText, active && styles.buttonTextActive]}>{label}</Text>
    </Pressable>
  );
}

function SwitchRow({
  label,
  value,
  onValueChange,
}: {
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.switchRow}>
      <Text style={styles.controlLabel}>{label}</Text>
      <Switch value={value} onValueChange={onValueChange} />
    </View>
  );
}

export default function ReproScreen() {
  const insets = useSafeAreaInsets();
  const trueSheetRef = useRef<TrueSheet>(null);
  const [state, setState] = useState<HarnessState>(withdrawalPreset);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const appendLog = useCallback((label: string, detail: unknown) => {
    setLogs((current) => [
      {
        id: Date.now() + Math.random(),
        label,
        detail: formatLogDetail(detail),
      },
      ...current,
    ].slice(0, 80));
  }, []);

  const loadUrl = useCallback(async () => {
    setLoading(true);
    setError(null);
    appendLog('reload', 'minting fresh Coinflow URL');

    try {
      const response = await fetch(`${getDevServerBaseUrl()}/api/coinflow-url`);
      const body = await response.json();

      if (!response.ok || !body.url) {
        throw new Error(formatLogDetail(body));
      }

      setUrl(body.url);
      setVisible(true);
      appendLog('url', body.url);
      if (body.source) {
        appendLog('source', body.source);
      }
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : 'Unknown URL load error';
      setError(message);
      appendLog('error', message);
    } finally {
      setLoading(false);
    }
  }, [appendLog]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      void loadUrl();
    }, 0);

    return () => clearTimeout(timeout);
  }, [loadUrl]);

  const webViewProps = useMemo(() => {
    const props: {
      allowsInlineMediaPlayback: boolean;
      injectedJavaScript?: string;
      mediaPlaybackRequiresUserAction?: boolean;
    } = {
      allowsInlineMediaPlayback: state.allowsInlineMediaPlayback,
      injectedJavaScript: getInjectedJavaScript(state.injectedMode),
    };

    if (state.mediaPlaybackRequiresUserAction !== 'default') {
      props.mediaPlaybackRequiresUserAction = state.mediaPlaybackRequiresUserAction === 'true';
    }

    return props;
  }, [state.allowsInlineMediaPlayback, state.injectedMode, state.mediaPlaybackRequiresUserAction]);

  const webViewKey = [
    url,
    state.allowsInlineMediaPlayback,
    state.injectedMode,
    state.mediaPlaybackRequiresUserAction,
    state.containerMode,
    state.startInLoadingState,
  ].join(':');

  useEffect(() => {
    if (state.containerMode !== 'true-sheet') {
      void trueSheetRef.current?.dismiss();
      return;
    }

    const timeout = setTimeout(() => {
      void trueSheetRef.current?.present();
    }, 0);

    return () => clearTimeout(timeout);
  }, [state.containerMode, url]);

  const webView = url ? (
    <WebView
      key={webViewKey}
      source={{ uri: url }}
      style={styles.webView}
      startInLoadingState={state.startInLoadingState}
      javaScriptEnabled
      domStorageEnabled
      originWhitelist={['*']}
      onMessage={(event: WebViewMessageEvent) => appendLog('message', event.nativeEvent.data)}
      onNavigationStateChange={(nav: WebViewNavigation) => appendLog('navigation', nav.url)}
      onError={(event) => appendLog('webview error', event.nativeEvent)}
      onHttpError={(event) => appendLog('http error', event.nativeEvent)}
      {...webViewProps}
    />
  ) : (
    <View style={styles.emptyState}>
      {loading ? (
        <ActivityIndicator />
      ) : (
        <>
          <Text style={styles.mutedText}>No Coinflow URL loaded</Text>
          <ControlButton label="Reload URL" onPress={loadUrl} />
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Coinflow Apple Pay Repro</Text>
          <Text style={styles.subtitle}>Expo 55 WebView harness</Text>
        </View>
        <ControlButton label="Reload URL" onPress={loadUrl} />
      </View>

      <ScrollView style={styles.controls} contentContainerStyle={styles.controlsContent}>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <View style={styles.group}>
          <Text style={styles.groupTitle}>Presets</Text>
          <View style={styles.row}>
            <ControlButton label="Frontend current" onPress={() => setState(currentFrontendPreset)} />
            <ControlButton label="Deposit" onPress={() => setState(depositPreset)} />
            <ControlButton label="Withdrawal" onPress={() => setState(withdrawalPreset)} />
          </View>
        </View>

        <View style={styles.group}>
          <Text style={styles.groupTitle}>WebView Props</Text>
          <SwitchRow
            label="allowsInlineMediaPlayback"
            value={state.allowsInlineMediaPlayback}
            onValueChange={(value) => setState((current) => ({ ...current, allowsInlineMediaPlayback: value }))}
          />
          <SwitchRow
            label="startInLoadingState"
            value={state.startInLoadingState}
            onValueChange={(value) => setState((current) => ({ ...current, startInLoadingState: value }))}
          />
          <Text style={styles.controlLabel}>Injected JavaScript</Text>
          <View style={styles.row}>
            {(['none', 'black-bg', 'disable-zoom'] as const).map((mode) => (
              <ControlButton
                key={mode}
                active={state.injectedMode === mode}
                label={mode}
                onPress={() => setState((current) => ({ ...current, injectedMode: mode }))}
              />
            ))}
          </View>
          <Text style={styles.controlLabel}>mediaPlaybackRequiresUserAction</Text>
          <View style={styles.row}>
            {(['default', 'true', 'false'] as const).map((mode) => (
              <ControlButton
                key={mode}
                active={state.mediaPlaybackRequiresUserAction === mode}
                label={mode}
                onPress={() =>
                  setState((current) => ({ ...current, mediaPlaybackRequiresUserAction: mode }))
                }
              />
            ))}
          </View>
        </View>

        <View style={styles.group}>
          <Text style={styles.groupTitle}>Container</Text>
          <View style={styles.row}>
            {(['modal', 'true-sheet', 'plain'] as const).map((mode) => (
              <ControlButton
                key={mode}
                active={state.containerMode === mode}
                label={mode}
                onPress={() => setState((current) => ({ ...current, containerMode: mode }))}
              />
            ))}
          </View>
        </View>
      </ScrollView>

      {state.containerMode === 'modal' ? (
        <>
          <ControlButton label={visible ? 'Hide WebView' : 'Show WebView'} onPress={() => setVisible((value) => !value)} />
          <Modal animationType="slide" visible={visible} onRequestClose={() => setVisible(false)}>
            <View
              style={[
                styles.modalSafeArea,
                {
                  paddingTop: insets.top,
                  paddingBottom: insets.bottom,
                },
              ]}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Coinflow WebView</Text>
                <ControlButton label="Close" onPress={() => setVisible(false)} />
              </View>
              <View style={styles.webViewFrame}>{webView}</View>
            </View>
          </Modal>
        </>
      ) : state.containerMode === 'true-sheet' ? (
        <TrueSheet ref={trueSheetRef} detents={[0.92]} cornerRadius={18}>
          <View style={styles.trueSheetHeader}>
            <Text style={styles.modalTitle}>Coinflow WebView</Text>
            <ControlButton label="Dismiss" onPress={() => void trueSheetRef.current?.dismiss()} />
          </View>
          <View style={styles.trueSheetFrame}>{webView}</View>
        </TrueSheet>
      ) : (
        <View style={styles.inlineFrame}>{webView}</View>
      )}

      <View style={styles.logPanel}>
        <View style={styles.logHeader}>
          <Text style={styles.groupTitle}>Event Log</Text>
          <ControlButton label="Clear" onPress={() => setLogs([])} />
        </View>
        <ScrollView>
          {logs.map((entry) => (
            <View key={entry.id} style={styles.logEntry}>
              <Text style={styles.logLabel}>{entry.label}</Text>
              <Text style={styles.logDetail}>{entry.detail}</Text>
            </View>
          ))}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f7f8fb',
    paddingHorizontal: 14,
    gap: 10,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    color: '#172033',
    fontSize: 22,
    fontWeight: '700',
  },
  subtitle: {
    color: '#5c667a',
    fontSize: 13,
    marginTop: 2,
  },
  controls: {
    flexGrow: 0,
    maxHeight: 300,
  },
  controlsContent: {
    gap: 10,
    paddingBottom: 4,
  },
  group: {
    backgroundColor: '#fff',
    borderColor: '#d8dde8',
    borderRadius: 8,
    borderWidth: 1,
    gap: 10,
    padding: 12,
  },
  groupTitle: {
    color: '#172033',
    fontSize: 14,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  switchRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 40,
  },
  controlLabel: {
    color: '#34405a',
    fontSize: 13,
    fontWeight: '600',
  },
  button: {
    alignItems: 'center',
    backgroundColor: '#eef1f6',
    borderColor: '#cfd6e3',
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 36,
    minWidth: 82,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  buttonActive: {
    backgroundColor: '#18324f',
    borderColor: '#18324f',
  },
  buttonPressed: {
    opacity: 0.72,
  },
  buttonText: {
    color: '#172033',
    fontSize: 13,
    fontWeight: '700',
  },
  buttonTextActive: {
    color: '#fff',
  },
  errorText: {
    backgroundColor: '#fff0f0',
    borderColor: '#e2b4b4',
    borderRadius: 8,
    borderWidth: 1,
    color: '#9d2020',
    padding: 10,
  },
  inlineFrame: {
    backgroundColor: '#fff',
    borderColor: '#d8dde8',
    borderRadius: 8,
    borderWidth: 1,
    flex: 1,
    overflow: 'hidden',
  },
  modalSafeArea: {
    backgroundColor: '#f7f8fb',
    flex: 1,
  },
  modalHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 12,
  },
  modalTitle: {
    color: '#172033',
    fontSize: 18,
    fontWeight: '700',
  },
  webViewFrame: {
    backgroundColor: '#fff',
    flex: 1,
  },
  trueSheetHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    paddingTop: 18,
  },
  trueSheetFrame: {
    backgroundColor: '#fff',
    borderColor: '#d8dde8',
    borderRadius: 8,
    borderWidth: 1,
    height: 620,
    marginHorizontal: 16,
    marginBottom: 16,
    overflow: 'hidden',
  },
  webView: {
    flex: 1,
  },
  emptyState: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  mutedText: {
    color: '#5c667a',
    fontSize: 13,
  },
  logPanel: {
    backgroundColor: '#fff',
    borderColor: '#d8dde8',
    borderRadius: 8,
    borderWidth: 1,
    flexBasis: 180,
    flexGrow: 0,
    padding: 10,
  },
  logHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  logEntry: {
    borderTopColor: '#eef1f6',
    borderTopWidth: 1,
    paddingVertical: 8,
  },
  logLabel: {
    color: '#18324f',
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  logDetail: {
    color: '#34405a',
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
    fontSize: 11,
    marginTop: 4,
  },
});
