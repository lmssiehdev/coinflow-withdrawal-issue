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
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';

type InjectedMode = 'none' | 'black-bg' | 'disable-zoom';
type ContainerMode = 'modal' | 'true-sheet' | 'plain';
type MediaRequiresUserAction = 'default' | 'true' | 'false';
type PayoutMethodId = 'bank' | 'card' | 'paypal' | 'venmo';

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

const payoutMethods: { id: PayoutMethodId; title: string; subtitle: string }[] = [
  { id: 'bank', title: 'Bank Account', subtitle: '2 - 5 Business days' },
  { id: 'paypal', title: 'PayPal Account', subtitle: 'Within minutes' },
  { id: 'venmo', title: 'Venmo Account', subtitle: 'Within minutes' },
  { id: 'card', title: 'Debit / Credit card', subtitle: 'Instant transfer' },
];

const methodTitle: Record<PayoutMethodId, string> = {
  bank: 'Add your email',
  card: 'Withdraw to debit card',
  paypal: 'Withdraw to PayPal',
  venmo: 'Withdraw to Venmo',
};

function messageMethod(data: string): string {
  try {
    const parsed: unknown = JSON.parse(data);
    if (parsed && typeof parsed === 'object' && 'method' in parsed) {
      return String((parsed as { method?: unknown }).method ?? '');
    }
  } catch {
    // Non-JSON payloads are treated as raw message names, matching the app helper.
  }
  return data;
}

function isAccountLinkedMessage(data: string): boolean {
  const method = messageMethod(data).toLowerCase();
  return method.includes('account') && method.includes('link');
}

function isBankLinkRedirectUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.searchParams.get('bank_link') === 'success';
  } catch {
    return url.includes('bank_link=success');
  }
}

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
  const methodSheetRef = useRef<TrueSheet>(null);
  const [state, setState] = useState<HarnessState>(withdrawalPreset);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [selectedMethodId, setSelectedMethodId] = useState<PayoutMethodId | null>(null);
  const [sheetMethod, setSheetMethod] = useState<PayoutMethodId>('card');
  const [payoutDestination, setPayoutDestination] = useState<string | null>(null);
  const [cardNumber, setCardNumber] = useState('');
  const [expiration, setExpiration] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [emailConfirm, setEmailConfirm] = useState('');
  const [venmoAccount, setVenmoAccount] = useState('');
  const [venmoAccountConfirm, setVenmoAccountConfirm] = useState('');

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
    appendLog('reload', 'minting fresh Coinflow withdraw URL');

    try {
      const response = await fetch(`${getDevServerBaseUrl()}/api/coinflow-url`);
      const body = await response.json();

      if (!response.ok || !body.url) {
        throw new Error(formatLogDetail(body));
      }

      setUrl(body.url);
      if (state.containerMode === 'modal') {
        setVisible(true);
      } else if (state.containerMode === 'true-sheet') {
        setTimeout(() => {
          void trueSheetRef.current?.present();
        }, 0);
      }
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
  }, [appendLog, state.containerMode]);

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

  const methodInputValid = useMemo(() => {
    if (sheetMethod === 'bank') {
      const trimmed = email.trim();
      return trimmed.length > 0 && trimmed === emailConfirm.trim() && trimmed.includes('@');
    }
    if (sheetMethod === 'card') {
      return (
        cardNumber.trim().length > 0 &&
        expiration.trim().length > 0 &&
        firstName.trim().length > 0 &&
        lastName.trim().length > 0
      );
    }
    if (sheetMethod === 'paypal') {
      const trimmed = email.trim();
      return trimmed.length > 0 && trimmed === emailConfirm.trim() && trimmed.includes('@');
    }
    return venmoAccount.trim().length > 0 && venmoAccount.trim() === venmoAccountConfirm.trim();
  }, [
    sheetMethod,
    cardNumber,
    expiration,
    firstName,
    lastName,
    email,
    emailConfirm,
    venmoAccount,
    venmoAccountConfirm,
  ]);

  const handleSelectMethod = (id: PayoutMethodId) => {
    setSheetMethod(id);
    if (id === 'bank') {
      setSelectedMethodId(id);
      setPayoutDestination('Bank transfer');
      void methodSheetRef.current?.present();
      return;
    }
    void methodSheetRef.current?.present();
  };

  const handleSubmitMethod = () => {
    if (!methodInputValid) return;
    setSelectedMethodId(sheetMethod);
    if (sheetMethod === 'card') {
      setPayoutDestination(`Card ending ${cardNumber.trim().slice(-4) || '0000'}`);
    } else if (sheetMethod === 'paypal') {
      setPayoutDestination(email.trim());
    } else if (sheetMethod === 'venmo') {
      setPayoutDestination(venmoAccount.trim());
    } else {
      setPayoutDestination(email.trim());
    }
    void methodSheetRef.current?.dismiss();
  };

  const handleContinueWithdrawal = () => {
    setState(currentFrontendPreset);
    void loadUrl();
  };

  const handleWebViewMessage = (event: WebViewMessageEvent) => {
    const { data } = event.nativeEvent;
    appendLog('message', data);
    if (isAccountLinkedMessage(data)) {
      appendLog('account linked', data);
    }
  };

  const handleNavigation = (nav: WebViewNavigation) => {
    appendLog('navigation', nav.url);
    if (isBankLinkRedirectUrl(nav.url)) {
      appendLog('withdraw redirect', nav.url);
    }
  };

  const handleShouldStartLoad = (request: { url: string }) => {
    if (!isBankLinkRedirectUrl(request.url)) {
      return true;
    }
    appendLog('withdraw redirect blocked', request.url);
    return false;
  };

  const webView = url ? (
    <WebView
      key={webViewKey}
      source={{ uri: url }}
      style={styles.webView}
      startInLoadingState={state.startInLoadingState}
      javaScriptEnabled
      domStorageEnabled
      originWhitelist={['*']}
      onMessage={handleWebViewMessage}
      onNavigationStateChange={handleNavigation}
      onShouldStartLoadWithRequest={handleShouldStartLoad}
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
          <Text style={styles.mutedText}>No Coinflow withdrawal URL loaded</Text>
          <ControlButton label="Reload URL" onPress={loadUrl} />
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Cash Out</Text>
          <Text style={styles.subtitle}>Coinflow withdrawal WebView repro</Text>
        </View>
        <ControlButton label="Reload URL" onPress={loadUrl} />
      </View>

      <ScrollView style={styles.controls} contentContainerStyle={styles.controlsContent}>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <View style={styles.withdrawalCard}>
          <Text style={styles.sectionEyebrow}>Withdrawal information</Text>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Withdrawal amount</Text>
            <Text style={styles.infoStrong}>$25.00</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Bonus cash forfeited</Text>
            <Text style={styles.infoValue}>$0.00</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Processing fee</Text>
            <Text style={styles.infoValue}>$0.00</Text>
          </View>
        </View>

        <View style={styles.group}>
          <Text style={styles.groupTitle}>Withdrawal Method</Text>
          {payoutMethods.map((method) => (
            <Pressable
              key={method.id}
              onPress={() => handleSelectMethod(method.id)}
              style={({ pressed }) => [
                styles.methodOption,
                selectedMethodId === method.id && styles.methodOptionSelected,
                pressed && styles.buttonPressed,
              ]}>
              <View>
                <Text style={styles.methodTitle}>{method.title}</Text>
                <Text style={styles.methodSubtitle}>{method.subtitle}</Text>
              </View>
              <Text style={styles.radio}>{selectedMethodId === method.id ? '●' : '○'}</Text>
            </Pressable>
          ))}
          <View style={styles.transferRow}>
            <Text style={styles.controlLabel}>Transfer to:</Text>
            <Text style={styles.methodSubtitle}>{payoutDestination ?? 'Select a payout method'}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={!selectedMethodId || loading}
            onPress={handleContinueWithdrawal}
            style={({ pressed }) => [
              styles.primaryButton,
              (!selectedMethodId || loading) && styles.primaryButtonDisabled,
              pressed && selectedMethodId && styles.buttonPressed,
            ]}>
            <Text style={styles.primaryButtonText}>{loading ? 'Opening link...' : 'Continue'}</Text>
          </Pressable>
        </View>

        <View style={styles.group}>
          <Text style={styles.groupTitle}>Presets</Text>
          <View style={styles.row}>
            <ControlButton label="Frontend current" onPress={() => setState(currentFrontendPreset)} />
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
                <View style={styles.modalTitleBlock}>
                  <Text style={styles.modalTitle}>Coinflow Withdrawal</Text>
                  <Text style={styles.modalSubtitle}>Complete the withdrawal flow through Coinflow.</Text>
                </View>
                <ControlButton label="Close" onPress={() => setVisible(false)} />
              </View>
              <View style={styles.webViewFrame}>{webView}</View>
            </View>
          </Modal>
        </>
      ) : state.containerMode === 'true-sheet' ? (
        <TrueSheet ref={trueSheetRef} detents={[0.92]} cornerRadius={18}>
          <View style={styles.trueSheetHeader}>
            <View style={styles.modalTitleBlock}>
              <Text style={styles.modalTitle}>Coinflow Withdrawal</Text>
              <Text style={styles.modalSubtitle}>Complete the withdrawal flow through Coinflow.</Text>
            </View>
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

      <TrueSheet ref={methodSheetRef} detents={['auto']} cornerRadius={18}>
        <Pressable style={styles.inputSheet} accessible={false}>
          <Text style={styles.sheetTitle}>{methodTitle[sheetMethod]}</Text>
          {sheetMethod === 'card' ? (
            <>
              <TextInput
                placeholder="Debit Card Number"
                keyboardType="number-pad"
                value={cardNumber}
                onChangeText={setCardNumber}
                style={styles.input}
              />
              <TextInput
                placeholder="Expiration Date"
                keyboardType="numbers-and-punctuation"
                value={expiration}
                onChangeText={setExpiration}
                style={styles.input}
              />
              <View style={styles.inputRow}>
                <TextInput
                  placeholder="First Name"
                  autoCapitalize="words"
                  value={firstName}
                  onChangeText={setFirstName}
                  style={[styles.input, styles.inputHalf]}
                />
                <TextInput
                  placeholder="Last Name"
                  autoCapitalize="words"
                  value={lastName}
                  onChangeText={setLastName}
                  style={[styles.input, styles.inputHalf]}
                />
              </View>
            </>
          ) : null}
          {sheetMethod === 'paypal' || sheetMethod === 'bank' ? (
            <>
              <Text style={styles.sheetSubtitle}>
                {sheetMethod === 'bank'
                  ? 'We need a valid email to send your payout receipt.'
                  : 'Enter the PayPal email for this payout.'}
              </Text>
              <TextInput
                placeholder={sheetMethod === 'bank' ? 'Email Address' : 'Your PayPal Email Address'}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                value={email}
                onChangeText={setEmail}
                style={styles.input}
              />
              <TextInput
                placeholder="Re-enter Email Address"
                keyboardType="email-address"
                autoCapitalize="none"
                value={emailConfirm}
                onChangeText={setEmailConfirm}
                style={styles.input}
              />
            </>
          ) : null}
          {sheetMethod === 'venmo' ? (
            <>
              <TextInput
                placeholder="Your Venmo Account"
                autoCapitalize="none"
                value={venmoAccount}
                onChangeText={setVenmoAccount}
                style={styles.input}
              />
              <TextInput
                placeholder="Re-enter Venmo Account"
                autoCapitalize="none"
                value={venmoAccountConfirm}
                onChangeText={setVenmoAccountConfirm}
                style={styles.input}
              />
            </>
          ) : null}
          <Pressable
            accessibilityRole="button"
            disabled={!methodInputValid}
            onPress={handleSubmitMethod}
            style={({ pressed }) => [
              styles.primaryButton,
              !methodInputValid && styles.primaryButtonDisabled,
              pressed && methodInputValid && styles.buttonPressed,
            ]}>
            <Text style={styles.primaryButtonText}>Continue</Text>
          </Pressable>
        </Pressable>
      </TrueSheet>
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
  sectionEyebrow: {
    color: '#f4f7fb',
    fontSize: 14,
    fontWeight: '700',
  },
  withdrawalCard: {
    backgroundColor: '#18223a',
    borderColor: '#2d3a59',
    borderRadius: 8,
    borderWidth: 1,
    gap: 12,
    padding: 14,
  },
  infoRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  infoLabel: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 13,
  },
  infoValue: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 13,
    fontWeight: '600',
  },
  infoStrong: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
  },
  methodOption: {
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderColor: '#d8dde8',
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 58,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  methodOptionSelected: {
    borderColor: '#18324f',
    backgroundColor: '#eef4fb',
  },
  methodTitle: {
    color: '#172033',
    fontSize: 14,
    fontWeight: '800',
  },
  methodSubtitle: {
    color: '#5c667a',
    fontSize: 12,
    marginTop: 2,
  },
  radio: {
    color: '#18324f',
    fontSize: 18,
    fontWeight: '900',
  },
  transferRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: '#18324f',
    borderRadius: 8,
    minHeight: 48,
    justifyContent: 'center',
  },
  primaryButtonDisabled: {
    opacity: 0.45,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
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
  modalTitleBlock: {
    flex: 1,
    gap: 2,
  },
  modalSubtitle: {
    color: '#5c667a',
    fontSize: 12,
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
  inputSheet: {
    gap: 14,
    paddingBottom: 18,
    paddingHorizontal: 16,
    paddingTop: 22,
  },
  sheetTitle: {
    color: '#172033',
    fontSize: 22,
    fontWeight: '800',
  },
  sheetSubtitle: {
    color: '#5c667a',
    fontSize: 13,
    lineHeight: 18,
  },
  input: {
    backgroundColor: '#f8fafc',
    borderColor: '#cfd6e3',
    borderRadius: 8,
    borderWidth: 1,
    color: '#172033',
    fontSize: 15,
    minHeight: 48,
    paddingHorizontal: 12,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 10,
  },
  inputHalf: {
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
