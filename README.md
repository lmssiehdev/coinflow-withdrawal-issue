# Coinflow Apple Pay WebView Repro

Minimal Expo 55 app for reproducing Coinflow Apple Pay tap behavior inside `react-native-webview` on iOS.

The app mints a fresh Coinflow sandbox hosted Apple Pay form URL through an Expo Router API route, then loads it in a WebView harness with toggles for the production deposit and withdrawal WebView configurations.

## Requirements

- Bun
- Xcode and iOS device tooling
- A physical iPhone
- A custom dev build, not Expo Go
- Coinflow sandbox API key and merchant ID
- A real card in Apple Wallet for sandbox Apple Pay testing. Coinflow sandbox Apple Pay does not use test card numbers, and the card is not charged.

## Setup

```bash
bun install
cp .env.example .env
```

Fill in:

```bash
COINFLOW_API_KEY=
COINFLOW_MERCHANT_ID=
```

Optional overrides:

```bash
COINFLOW_BLOCKCHAIN=solana
COINFLOW_AMOUNT_CENTS=100
COINFLOW_CURRENCY=USD
COINFLOW_USER_ID=repro-user-1
```

## Run On iPhone

```bash
bunx expo prebuild
bunx expo run:ios --device
```

The app fetches `/api/coinflow-url` on mount. Use **Reload URL** whenever the Coinflow session expires.

## Harness

Presets:

- **Frontend current:** current `../crowncards-frontend` WebView defaults: `TrueSheet`, disable-zoom injected JS, default media props, no RN loading state.
- **Deposit:** `allowsInlineMediaPlayback=true`, black background injected JS, `mediaPlaybackRequiresUserAction=false`.
- **Withdrawal:** `allowsInlineMediaPlayback=false`, disable-zoom injected JS, default `mediaPlaybackRequiresUserAction`.

Container modes:

- `modal`
- `true-sheet`
- `plain`

The WebView remounts when relevant props change, and the event log captures `onMessage`, navigation URLs, WebView errors, and HTTP errors.

## Fidelity To `../crowncards-frontend`

This repo uses `../crowncards-frontend` as the current frontend reference where possible:

- Expo, React Native, React, and `react-native-webview` are aligned with the sibling app's SDK 55 stack.
- The sheet container uses `@lodev09/react-native-true-sheet@3.10.1`, matching the sibling app.
- The **Frontend current** preset mirrors the sibling app's shared `WebView` wrapper defaults: `TrueSheet`, disable-zoom injected JS, `originWhitelist={["*"]}`, no `startInLoadingState`, and default media props.
- The event log preserves the same raw-string/JSON parse visibility that matters for Coinflow messages.

It is not a full 1:1 copy of the sibling app. It deliberately omits auth, TRPC, backend-generated payout URLs, bank linking, DOB/KYC gates, app styling, and the full cash-out state machine. The key remaining non-1:1 axis is the page under test: this repro mints a hosted deposit Apple Pay form, while the observed bug may live on a backend-generated payout page URL.

For the closest page-level reproduction, set:

```bash
COINFLOW_PAYOUT_URL=https://...
```

When this is present, `/api/coinflow-url` returns that exact hosted payout page instead of minting the deposit Apple Pay form.

## Known Limitation

This repo loads the Coinflow deposit Apple Pay hosted form because the real withdrawal `payoutPageUrl` cannot be minted without the production auth, KYC, DOB, and bank-account stack. If withdrawal-style props do not break the deposit form, the likely next step is asking Coinflow for a sandbox payout URL to load in this same harness.

## Verification

```bash
bun test src/lib/coinflow.test.ts
bunx tsc --noEmit
bun run lint
```

Automated tests cover the URL/session helper and request config parsing. Actual Apple Pay tap behavior must be verified manually on a physical iPhone dev build.
