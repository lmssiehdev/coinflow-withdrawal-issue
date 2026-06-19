import { describe, expect, test } from 'bun:test';

import {
  buildApplePayUrl,
  createCoinflowApplePayUrl,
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

  test('creates a URL by calling session-key then checkout JWT endpoints', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const fetcher = async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });

      if (url.endsWith('/auth/session-key')) {
        return Response.json({ sessionKey: 'session-123' });
      }

      if (url.endsWith('/checkout/jwt-token')) {
        return Response.json({ jwtToken: 'jwt-456' });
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
    expect(calls[0]).toEqual({
      url: 'https://api-sandbox.coinflow.cash/api/auth/session-key',
      body: { userId: 'repro-user-1' },
    });
    expect(calls[1].url).toBe('https://api-sandbox.coinflow.cash/api/checkout/jwt-token');
    expect(calls[1].body).toMatchObject({
      userId: 'repro-user-1',
      includeApiKey: true,
      subtotal: { cents: 100, currency: 'USD' },
    });
    expect(url).toContain('sessionKey=session-123');
    expect(url).toContain('jwtToken=jwt-456');
  });
});
