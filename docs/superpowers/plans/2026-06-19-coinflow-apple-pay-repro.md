# Coinflow Apple Pay Repro Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the approved minimal Expo 55 repro for Coinflow Apple Pay WebView tap behavior.

**Architecture:** Put Coinflow URL/session construction in a testable server-only helper, expose it through an Expo Router API route, and render a native WebView harness with presets that mirror production deposit and withdrawal props. Keep the app standalone and sandbox-only by default.

**Tech Stack:** Expo SDK 55, Expo Router, React Native 0.83.6, `react-native-webview` 13.16.0, Bun tests.

## Global Constraints

- Read Expo v56 docs before code.
- Custom dev build on physical iPhone is required for meaningful Apple Pay verification.
- Sandbox Coinflow only by default.
- No production app auth or database.
- WebView prop presets must mirror the approved spec.

---

### Task 1: Coinflow Helper

**Files:**
- Create: `src/lib/coinflow.ts`
- Create: `src/lib/coinflow.test.ts`

**Interfaces:**
- Produces: `buildApplePayUrl(config, session): string`
- Produces: `readCoinflowRequestConfig(url): CoinflowRequestConfig`
- Produces: `createCoinflowApplePayUrl(config, fetcher): Promise<string>`

- [ ] Write failing tests for sandbox URL construction and query overrides.
- [ ] Run `bun test src/lib/coinflow.test.ts` and confirm failure.
- [ ] Implement the helper module.
- [ ] Run `bun test src/lib/coinflow.test.ts` and confirm pass.

### Task 2: API Route

**Files:**
- Create: `src/app/api/coinflow-url+api.ts`

**Interfaces:**
- Consumes: `readCoinflowRequestConfig(url)` and `createCoinflowApplePayUrl(config)`.
- Produces: `GET(request): Promise<Response>`.

- [ ] Implement `GET` with visible JSON errors.
- [ ] Ensure Coinflow failures include `status` and `body`.

### Task 3: Repro Harness

**Files:**
- Modify: `src/app/_layout.tsx`
- Modify: `src/app/index.tsx`

**Interfaces:**
- Consumes: `GET /api/coinflow-url`.
- Produces: a single-screen WebView harness with presets, remounting keys, modal/plain containers, URL reload, and event log.

- [ ] Replace the starter tab root with `GestureHandlerRootView`.
- [ ] Replace the home screen with the Coinflow controls and WebView.
- [ ] Log `onMessage` and `onNavigationStateChange`.

### Task 4: Dependencies And Docs

**Files:**
- Modify: `package.json`
- Modify: `bun.lock`
- Create: `.env.example`
- Modify: `README.md`

**Interfaces:**
- Adds `react-native-webview`.
- Documents `bun install`, env setup, prebuild, and physical iPhone flow.

- [ ] Install Expo-compatible WebView.
- [ ] Add sandbox env example.
- [ ] Replace starter README with repro instructions.

### Task 5: Verification

- [ ] Run `bun test src/lib/coinflow.test.ts`.
- [ ] Run `bun run typecheck` if available, otherwise `bunx tsc --noEmit`.
- [ ] Run `bun run lint`.
- [ ] Note that Apple Pay tap behavior still requires a physical iPhone dev build.
