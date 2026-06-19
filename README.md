# Coinflow Withdrawal WebView Repro

Minimal Expo app for reproducing the Coinflow sandbox withdrawal flow inside
`react-native-webview` on iOS.

The app mints a fresh Coinflow session key through an Expo Router API route, builds the
same hosted withdrawal URL shape used by the sibling backend, and loads it in a WebView
configured like `../crowncards-frontend`.

## URL Generation

`/api/coinflow-url` does the server-side work:

1. Reads `COINFLOW_API_KEY`, `COINFLOW_MERCHANT_ID`, and `COINFLOW_ENV`.
2. Calls Coinflow sandbox API:

   ```http
   GET https://api-sandbox.coinflow.cash/api/auth/session-key
   Authorization: <COINFLOW_API_KEY>
   x-coinflow-auth-user-id: repro-user-1
   ```

3. Builds the hosted withdrawal URL:

   ```text
   https://sandbox.coinflow.cash/solana/withdraw/crowncards
     ?sessionKey=<session key>
     &allowedWithdrawSpeeds=standard,same_day,card
     &bankAccountLinkRedirect=coinflowwithdrawalissue://cash-out?bank_link=success
   ```

The API returns `{ url, source: "minted-coinflow-withdraw-url" }`.

## Setup

```bash
bun install
cp .env.example .env
```

Fill in:

```bash
COINFLOW_API_KEY=
COINFLOW_MERCHANT_ID=crowncards
COINFLOW_ENV=sandbox
```

Optional:

```bash
COINFLOW_BLOCKCHAIN=solana
COINFLOW_USER_ID=repro-user-1
COINFLOW_BANK_LINK_REDIRECT_URL=coinflowwithdrawalissue://cash-out?bank_link=success
```

## Run

Use a custom dev build, not Expo Go:

```bash
bunx expo start --dev-client
```

The app fetches `/api/coinflow-url` on mount. Use **Reload URL** whenever the
Coinflow session expires.

## Fidelity To Sibling App

- Expo/RN/WebView versions are aligned with `../crowncards-frontend`.
- The primary preset uses `TrueSheet`, disable-zoom injected JS, `originWhitelist={["*"]}`,
  `domStorageEnabled`, `javaScriptEnabled`, and no RN `startInLoadingState`.
- The harness logs WebView messages, navigation, HTTP errors, and native WebView errors.
- It recognizes the same account-link message shape and `bank_link=success` redirect used by
  the sibling cash-out flow.

## Verify

```bash
bun test src/lib/coinflow.test.ts
bun run typecheck
bun run lint
```
