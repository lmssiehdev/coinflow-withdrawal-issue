import { describe, expect, test } from 'bun:test';

import {
  buildApplePayUrl,
  buildWithdrawBankLinkUrl,
  createCoinflowApplePayUrl,
  createCoinflowWithdrawBankLinkUrl,
  readCoinflowRequestConfig,
  type CoinflowSession,
} from './coinflow';

const session: CoinflowSession = {
  sessionKey: 'session-123',
  jwtToken: 'jwt-456',
  userId: 'repro-user-1',
};

describe('Coinflow URL helpers', () => {
  test('builds a sandbox Apple Pay hosted-form URL', () => {
    const url = buildApplePayUrl(
      {
        apiKey: 'secret',
        merchantId: 'merchant-abc',
        env: 'sandbox',
        blockchain: 'solana',
        amountCents: 100,
        currency: 'USD',
        userId: 'repro-user-1',
      },
      session,
    );

    expect(url).toStartWith('https://sandbox.coinflow.cash/form/solana/apple-pay/merchant-abc?');

    const parsed = new URL(url);
    expect(parsed.searchParams.get('sessionKey')).toBe('session-123');
    expect(parsed.searchParams.get('jwtToken')).toBe('jwt-456');
    expect(parsed.searchParams.get('amount')).toBe('100');
    expect(parsed.searchParams.get('currency')).toBe('USD');
    expect(parsed.searchParams.get('userId')).toBe('repro-user-1');
  });

  test('reads defaults from env and lets query params override safe fields', () => {
    const previous = { ...process.env };
    process.env.COINFLOW_API_KEY = 'env-key';
    process.env.COINFLOW_MERCHANT_ID = 'env-merchant';
    process.env.COINFLOW_ENV = 'sandbox';
    process.env.COINFLOW_BLOCKCHAIN = 'solana';
    process.env.COINFLOW_AMOUNT_CENTS = '100';
    process.env.COINFLOW_CURRENCY = 'USD';

    try {
      const config = readCoinflowRequestConfig(
        new URL('https://local.test/api/coinflow-url?amountCents=250&currency=eur&blockchain=polygon&userId=alice'),
      );

      expect(config).toEqual({
        apiKey: 'env-key',
        merchantId: 'env-merchant',
        env: 'sandbox',
        blockchain: 'polygon',
        amountCents: 250,
        currency: 'EUR',
        userId: 'alice',
      });
    } finally {
      process.env = previous;
    }
  });

  test('creates a URL by calling documented session-key then checkout JWT endpoints', async () => {
    const calls: { url: string; method: string | undefined; headers: Record<string, string>; body: unknown }[] = [];
    const fetcher = async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      calls.push({
        url,
        method: init?.method,
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });

      if (url.endsWith('/auth/session-key')) {
        return Response.json({ key: 'session-123' });
      }

      if (url.endsWith('/checkout/jwt-token')) {
        return Response.json({ checkoutJwtToken: 'jwt-456' });
      }

      return Response.json({ error: 'unexpected URL' }, { status: 500 });
    };

    const url = await createCoinflowApplePayUrl(
      {
        apiKey: 'secret',
        merchantId: 'merchant-abc',
        env: 'sandbox',
        blockchain: 'solana',
        amountCents: 100,
        currency: 'USD',
        userId: 'repro-user-1',
      },
      fetcher,
    );

    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({
      url: 'https://api-sandbox.coinflow.cash/api/auth/session-key',
      method: 'GET',
      body: undefined,
      headers: {
        authorization: 'secret',
        'x-coinflow-auth-user-id': 'repro-user-1',
      },
    });
    expect(calls[1].url).toBe('https://api-sandbox.coinflow.cash/api/checkout/jwt-token');
    expect(calls[1].method).toBe('POST');
    expect(calls[1].headers.authorization).toBe('secret');
    expect(calls[1].body).toMatchObject({
      userId: 'repro-user-1',
      includeApiKey: true,
      subtotal: { cents: 100, currency: 'USD' },
    });
    expect(url).toContain('sessionKey=session-123');
    expect(url).toContain('jwtToken=jwt-456');
  });

  test('builds a sandbox withdraw bank-link URL that matches the backend flow', () => {
    const url = buildWithdrawBankLinkUrl(
      {
        apiKey: 'secret',
        merchantId: 'merchant-abc',
        env: 'sandbox',
        blockchain: 'solana',
        amountCents: 100,
        currency: 'USD',
        userId: 'repro-user-1',
      },
      'session-123',
      'coinflowwithdrawalissue://cash-out?bank_link=success',
    );

    expect(url).toStartWith('https://sandbox.coinflow.cash/solana/withdraw/merchant-abc?');

    const parsed = new URL(url);
    expect(parsed.searchParams.get('sessionKey')).toBe('session-123');
    expect(parsed.searchParams.get('allowedWithdrawSpeeds')).toBe('standard,same_day,card');
    expect(parsed.searchParams.get('bankAccountLinkRedirect')).toBe(
      'coinflowwithdrawalissue://cash-out?bank_link=success',
    );
  });

  test('creates a withdraw bank-link URL using only the session-key endpoint', async () => {
    const calls: { url: string; method: string | undefined; headers: Record<string, string> }[] = [];
    const fetcher = async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      calls.push({
        url,
        method: init?.method,
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
      });

      return Response.json({ key: 'session-123' });
    };

    const url = await createCoinflowWithdrawBankLinkUrl(
      {
        apiKey: 'secret',
        merchantId: 'merchant-abc',
        env: 'sandbox',
        blockchain: 'solana',
        amountCents: 100,
        currency: 'USD',
        userId: 'repro-user-1',
      },
      'coinflowwithdrawalissue://cash-out?bank_link=success',
      fetcher,
    );

    expect(calls).toEqual([
      {
        url: 'https://api-sandbox.coinflow.cash/api/auth/session-key',
        method: 'GET',
        headers: {
          accept: 'application/json',
          authorization: 'secret',
          'x-coinflow-auth-user-id': 'repro-user-1',
        },
      },
    ]);
    expect(url).toContain('/solana/withdraw/merchant-abc?');
    expect(url).toContain('sessionKey=session-123');
    expect(url).toContain('allowedWithdrawSpeeds=standard%2Csame_day%2Ccard');
  });
});
