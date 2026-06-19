# Coinflow Apple Pay WebView — Minimal Reproduction (Design)

**Date:** 2026-06-19
**Status:** Approved design, pending spec review
**Author:** support investigation (Coinflow withdrawal Apple Pay bug)

## Problem

In the production app (`new-monorepo`, e.g. `apps/mobile/crowncards`), the Coinflow
**withdrawal payout** flow renders inside a `react-native-webview` (WKWebView). On iOS,
the **Apple Pay button/input inside that WebView does not respond to taps**. The Coinflow
**deposit** Apple Pay flow — also a WKWebView, in the same app — works.

We need a **minimal, standalone, shareable** Expo app that reproduces the unresponsive
Apple Pay button, so we can (a) isolate which WebView difference causes it and (b) hand a
clean repro to Coinflow support if the cause is on their hosted page.

## Background — how production works (reference: `new-monorepo`)

Two WebViews render Coinflow Apple Pay UI, and they differ in 6 ways. The difference table
is the core hypothesis of this repro.

| | Deposit (works) `deposit/ApplePayCheckout.tsx` | Withdrawal (broken) `WithdrawalSheet.tsx:968` |
|---|---|---|
| `allowsInlineMediaPlayback` | set | **absent** |
| Injected JS | black-bg only | **`DISABLE_ZOOM_JS`** (`maximum-scale=1, user-scalable=no`) |
| `backgroundColor` | `#000` | none |
| `startInLoadingState` | `false` | `true` |
| Completion signal | `onMessage` postMessage | `onNavigationStateChange` URL sniffing |
| Coinflow page | `/form/{chain}/apple-pay/{merchantId}` (mintable) | backend `payoutPageUrl` (**not** mintable) |

Reference files in `new-monorepo` (copied from, not connected to):
- `apps/mobile/crowncards/src/components/deposit/ApplePayCheckout.tsx` — `buildApplePayUrl`,
  WebView props, `onMessage` handling (`loaded`/`success`/`ERROR`, double-fire guards).
- `apps/mobile/crowncards/src/lib/coinflowWebView.ts` — `coinflowWebViewProps`
  (`DISABLE_ZOOM_JS`), `isCoinflowUrl`.
- `apps/mobile/crowncards/src/components/WithdrawalSheet.tsx` — payout WebView (`:968`),
  `handlePayoutNavigation`, `handlePayoutDismiss`.
- `apps/api/backend/src/lib/payment-providers/coinflow/client.ts` — `getSessionKey` (`:460`),
  `createCheckoutJwtToken` (`:692`).

### Confirmed facts (read from code, not assumed)

- **No native entitlements required.** `crowncards/app.config.js` declares no
  `com.apple.developer.in-app-payments`, no merchant ID, no associated domains, no PassKit
  plugin — yet deposit Apple Pay works. Coinflow's web Apple Pay validates the merchant
  against the `coinflow.cash` domain server-side. A bare Expo dev build suffices.
- **No app auth is involved in Coinflow auth.** App↔backend auth (better-auth) is a separate
  layer. Coinflow auth = server-side `COINFLOW_API_KEY` + short-lived `sessionKey` + `jwtToken`.
- **Checkout session/JWT TTL is Coinflow-controlled** (minutes), so URLs go stale fast —
  the repro mints fresh on each screen mount.
- **Base URLs confirmed against Coinflow docs** (docs.coinflow.cash, 2026-06-19):
  API sandbox `https://api-sandbox.coinflow.cash`; hosted-form sandbox `sandbox.coinflow.cash`
  (prod `coinflow.cash`) — matches the copied `getCoinflowBaseUrl`.
- **Sandbox Apple Pay testing uses a REAL card that is NOT charged** — Coinflow docs state
  test cards are not supported for sandbox Apple Pay. (Corrects an earlier "test card" note.)
- **Docs caveat:** Coinflow's documented Apple Pay path is the `CoinflowApplePayButton`
  component (`@coinflowlabs/react`); the `/form/{chain}/apple-pay/{merchantId}` hosted URL that
  production uses is not separately documented for Apple Pay. We reproduce what production
  does (the hosted form); the component is noted as an alternative integration below.

### Known limitation (must stay visible in the repro)

The real withdrawal bug lives on the hosted **`payoutPageUrl`**, which **cannot be minted**
without the full auth/KYC/DOB/bank-account stack. The repro mints the **deposit Apple Pay
form** (`/form/.../apple-pay/...`) and applies **withdrawal-style props** to it. This tests
one precise hypothesis:

> Do the withdrawal WebView props (no `allowsInlineMediaPlayback` + `DISABLE_ZOOM_JS`) kill
> the Apple Pay tap on a Coinflow Apple Pay page?

- **If yes** → root cause isolated; fix = match deposit props.
- **If no** → bug is the payout page itself (Coinflow-side); hand this repro to Coinflow and
  ask them to supply a sandbox payout URL to load in it.

### Additional hypothesis — `allow="payment"` permissions policy

Coinflow docs state that embedding Apple Pay in an **iframe requires the `allow="payment"`
permissions-policy attribute**. Coinflow's hosted form may render the Apple Pay button inside
a nested iframe; if that iframe lacks the payment permission, the tap is silently rejected —
independent of the WebView props. A native `react-native-webview` loads the form as the
top-level document, but the *nested* iframe's policy is set by Coinflow's page, not us. The
event log (postMessage + any console output) should help reveal whether the page even sees the
tap. If this is the cause, it is Coinflow-side and the repro is the bug report.

## Goals / Non-goals

**Goals**
- One `git clone` + `bun install` + `.env` + dev build = reproducible on a physical iPhone.
- A toggle harness that A/B's the deposit vs. withdrawal WebView config live.
- No dependency on `new-monorepo` at runtime (copy code only).
- No user authentication anywhere.

**Non-goals (YAGNI)**
- Real withdrawal `payoutPageUrl`, bank linking, Breeze provider, the full withdrawal sheet UI.
- Android / Google Pay (Apple Pay is iOS-only).
- Production Coinflow env (sandbox only).
- Persisting results, analytics, or any backend beyond the token endpoint.

## Fidelity & divergences from production

The repro is **1:1 on the WebView props + injected JS** (the hypothesis under test). It is
**not** 1:1 on these axes — each is documented so a non-repro result can't be misread:

| Axis | Production (`crowncards`) | Repro | How we handle it |
|---|---|---|---|
| Page under test | hosted **payout** page (`payoutPageUrl`) | **deposit** Apple Pay form (`/form/...`) | Cannot mint payout URL w/o full auth; keep an env slot for a Coinflow-supplied payout URL |
| Env / merchant | prod | **sandbox** | Accepted; verify sandbox merchant is Apple Pay-enabled |
| Expo / RN / WebView | Expo 54 / RN 0.81.5 / webview ^13.15.0 | Expo 56 / RN 0.85 / Expo-56 webview | **Accepted confound.** Fallback: re-scaffold to match prod stack if Expo 56 doesn't reproduce |
| Mounting context | `<Modal slide>` in `@gorhom/bottom-sheet` + gesture-handler 2.28 + reanimated 4.1 | `<Modal slide>` in `GestureHandlerRootView`; bottom-sheet + plain as toggles | **Replicated** (cheap, real suspect) |
| User / session | real KYC'd user | dummy sandbox user | Accepted |

The single most important caveat remains the **page under test**: we reproduce the deposit
Apple Pay form with withdrawal-style config, not the literal payout page. See "Known
limitation" above.

## Architecture

```
┌─────────────────────────── Expo app (this repo) ───────────────────────────┐
│                                                                             │
│  src/app/index.tsx  ──fetch──►  src/app/api/coinflow-url+api.ts             │
│   (toggle harness screen)        (Expo API route, server-side)             │
│        │                              │  copies getSessionKey +            │
│        │                              │  createCheckoutJwtToken +          │
│        │                              │  buildApplePayUrl                  │
│        │                              ▼                                     │
│        │                     api-sandbox.coinflow.cash (direct, API key)   │
│        ▼                              │ returns { url }                    │
│   <WebView source={url} {...togglableProps}                                │
│            onMessage / onNavigationStateChange ──► event log panel >       │
└─────────────────────────────────────────────────────────────────────────┘
```

### Component 1 — Token endpoint: `src/app/api/coinflow-url+api.ts`

Expo Router server route. Reachable from the device via the same dev server that serves the
JS bundle (zero extra networking setup).

- Reads `COINFLOW_API_KEY`, `COINFLOW_MERCHANT_ID`, `COINFLOW_ENV` (default `sandbox`),
  amount/currency/blockchain from env (overridable via query string).
- Copies three functions verbatim from `new-monorepo`:
  - `getSessionKey(userId)` → `POST {base}/auth/session-key`
  - `createCheckoutJwtToken(params)` → `POST {base}/checkout/jwt-token` (`includeApiKey: true`)
  - `buildApplePayUrl(session)` → assembles `/form/{chain}/apple-pay/{merchantId}?...`
- **Two distinct bases** (do not conflate):
  - **API base** for the two POSTs: `https://api-sandbox.coinflow.cash/api` (sandbox).
  - **Form base** for the Apple Pay page URL (`buildApplePayUrl` → `getCoinflowBaseUrl`):
    sandbox resolves to `https://sandbox.coinflow.cash`. This is the host the WebView loads.
- Uses a **hardcoded dummy `userId`** (e.g. `repro-user-1`). No auth, no DB.
- Returns `{ url }`. On Coinflow error, returns `{ error, status, body }` for visibility.

### Component 2 — Toggle harness screen: `src/app/index.tsx`

- On mount (and on "Reload URL"), fetch `/api/coinflow-url` → `url`.
- **Mounting context mirrors production:** the WebView is rendered inside an RN
  `<Modal animationType="slide">`, and the app root is wrapped in `GestureHandlerRootView`.
  A toggle switches the container between `Modal`, a `@gorhom/bottom-sheet`, and a plain `View`
  so we can test whether a parent gesture responder is eating the Apple Pay tap.
- Render one `<WebView source={{ uri: url }} {...derivedProps} />` inside that container.
- **Control panel** (above or below the WebView):
  - Switch: `allowsInlineMediaPlayback`
  - Segmented: injected JS = `none` / `black-bg` / `DISABLE_ZOOM_JS`
  - Switch: `mediaPlaybackRequiresUserAction`
  - Preset buttons: **"Deposit (working)"** and **"Withdrawal (broken)"** — set all toggles
    to the production deposit / withdrawal configurations at once.
  - "Reload URL" button (mint a fresh session).
- **Event log panel**: append every `onMessage` payload and every `onNavigationStateChange`
  URL, so we can see whether taps reach the page at all and what Coinflow posts back.
- Changing a toggle remounts the WebView (key off the prop signature) so props apply cleanly.

Preset definitions (mirrors the table above):
- **Deposit:** `allowsInlineMediaPlayback=true`, injected=`black-bg`,
  `mediaPlaybackRequiresUserAction=false`.
- **Withdrawal:** `allowsInlineMediaPlayback=false`, injected=`DISABLE_ZOOM_JS`,
  `mediaPlaybackRequiresUserAction` default.

### Component 3 — Config & docs

- **`.env.example`**: `COINFLOW_API_KEY=`, `COINFLOW_MERCHANT_ID=`, `COINFLOW_ENV=sandbox`,
  `COINFLOW_BLOCKCHAIN=solana`, `COINFLOW_AMOUNT_CENTS=100`, `COINFLOW_CURRENCY=USD`.
- **README**: prebuild → dev client → run on a **physical iPhone** with a **sandbox Wallet
  test card**; explains the toggle harness and the known limitation above.

### Dependency change

- Add `react-native-webview` via `npx expo install` (Expo-56-compatible version). Production
  uses `^13.15.0` on RN 0.81 — the version delta is the accepted confound noted in Fidelity.
- `@gorhom/bottom-sheet` only if we wire the bottom-sheet container toggle (gesture-handler and
  reanimated are already in the scaffold).

## Build / run requirements

- **Custom dev build, not Expo Go** — `react-native-webview` is a native module absent from
  Expo Go (and entitlement injection, though not needed here, is impossible in Expo Go).
- **Physical iPhone** — Apple Pay does not authorize on the iOS Simulator.
- **A real card added to Wallet** — per Coinflow docs, sandbox Apple Pay uses a real card and
  is **not charged**; test cards are not supported.
- Flow: `bun install` → set `.env` → `npx expo prebuild` → `npx expo run:ios` (dev client) on
  device → app fetches URL → toggle presets → tap Apple Pay.

## Edge cases to replicate (from production)

- `onMessage` JSON parse with raw-string fallback; guard double-fire of `loaded`/`success`.
- `onNavigationStateChange` URL sniffing (`withdrawal=success`/`failed`) — surfaced in the log
  even though we don't act on it (the deposit form signals via postMessage, not navigation).
- `isCoinflowUrl` host check is **not** needed here (we always load a coinflow.cash URL), but
  the log should display the loaded host for sanity.

## Success criteria

1. App builds and runs on a physical iPhone via dev client with only `.env` filled in.
2. On mount it loads a live Coinflow sandbox Apple Pay form and shows the Apple Pay button.
3. Toggling **"Withdrawal (broken)"** vs **"Deposit (working)"** produces an observable
   difference in Apple Pay tap behavior — OR demonstrates no difference, proving the cause is
   the hosted payout page (a valid, documented outcome).
4. The event log shows whether taps reach Coinflow's page.

## Risks

- **Repro may not trigger on the deposit form** even with withdrawal props — meaning the bug
  is payout-page-specific. Mitigated: this is an explicit, documented outcome that redirects
  the investigation to Coinflow with a clean harness in hand.
- **Sandbox Apple Pay availability** — needs a real card in Wallet (not charged); if Coinflow's
  sandbox merchant isn't Apple Pay-enabled, the button may not appear. Verify creds first.
- **Coinflow API shape drift** — the copied calls assume current sandbox endpoints; if they
  change, the endpoint returns a visible `{ error }`.

## Out of scope / future

- If payout-page-specific, a follow-up may load a Coinflow-supplied sandbox payout URL via an
  env var in the same harness.
- **Alternative integration to try if the hosted form is the problem:** swap the WebView for
  Coinflow's documented `CoinflowApplePayButton` (`@coinflowlabs/react`). Out of scope for this
  minimal repro (it changes the architecture and isn't what production uses) but a likely fix
  direction if the hosted `/form/...` page is implicated.
