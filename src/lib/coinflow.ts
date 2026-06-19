export type CoinflowEnv = 'sandbox' | 'prod';

export type CoinflowRequestConfig = {
  apiKey: string;
  merchantId: string;
  env: CoinflowEnv;
  blockchain: string;
  amountCents: number;
  currency: string;
  userId: string;
};

export type CoinflowSession = {
  sessionKey: string;
  jwtToken: string;
  userId: string;
};

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

export class CoinflowApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
    this.name = 'CoinflowApiError';
  }
}

const DEFAULT_USER_ID = 'repro-user-1';

function getApiBase(env: CoinflowEnv) {
  return env === 'sandbox' ? 'https://api-sandbox.coinflow.cash/api' : 'https://api.coinflow.cash/api';
}

function getFormBase(env: CoinflowEnv) {
  return env === 'sandbox' ? 'https://sandbox.coinflow.cash' : 'https://coinflow.cash';
}

function requireEnv(name: 'COINFLOW_API_KEY' | 'COINFLOW_MERCHANT_ID') {
  const value =
    name === 'COINFLOW_API_KEY' ? process.env.COINFLOW_API_KEY : process.env.COINFLOW_MERCHANT_ID;
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function readEnvName(value: string | undefined): CoinflowEnv {
  if (!value || value === 'sandbox') {
    return 'sandbox';
  }
  if (value === 'prod' || value === 'production') {
    return 'prod';
  }
  throw new Error(`Unsupported COINFLOW_ENV: ${value}`);
}

function readPositiveInteger(value: string | null | undefined, fallback: string | undefined, name: string) {
  const raw = value ?? fallback;
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

export function readCoinflowRequestConfig(url: URL): CoinflowRequestConfig {
  return {
    apiKey: requireEnv('COINFLOW_API_KEY'),
    merchantId: requireEnv('COINFLOW_MERCHANT_ID'),
    env: readEnvName(process.env.COINFLOW_ENV),
    blockchain: url.searchParams.get('blockchain') ?? process.env.COINFLOW_BLOCKCHAIN ?? 'solana',
    amountCents: readPositiveInteger(
      url.searchParams.get('amountCents'),
      process.env.COINFLOW_AMOUNT_CENTS ?? '100',
      'amountCents',
    ),
    currency: (url.searchParams.get('currency') ?? process.env.COINFLOW_CURRENCY ?? 'USD').toUpperCase(),
    userId: url.searchParams.get('userId') ?? process.env.COINFLOW_USER_ID ?? DEFAULT_USER_ID,
  };
}

export function buildApplePayUrl(config: CoinflowRequestConfig, session: CoinflowSession) {
  const url = new URL(
    `/form/${encodeURIComponent(config.blockchain)}/apple-pay/${encodeURIComponent(config.merchantId)}`,
    getFormBase(config.env),
  );

  url.searchParams.set('sessionKey', session.sessionKey);
  url.searchParams.set('jwtToken', session.jwtToken);
  url.searchParams.set('amount', String(config.amountCents));
  url.searchParams.set('currency', config.currency);
  url.searchParams.set('userId', session.userId);

  return url.toString();
}

export function buildWithdrawBankLinkUrl(
  config: CoinflowRequestConfig,
  sessionKey: string,
  redirectUrl?: string | null,
) {
  const url = new URL(
    `/${encodeURIComponent(config.blockchain)}/withdraw/${encodeURIComponent(config.merchantId)}`,
    getFormBase(config.env),
  );

  url.searchParams.set('sessionKey', sessionKey);
  url.searchParams.set('allowedWithdrawSpeeds', 'standard,same_day,card');
  if (redirectUrl) {
    url.searchParams.set('bankAccountLinkRedirect', redirectUrl);
  }

  return url.toString();
}

async function readJsonResponse(response: Response) {
  const text = await response.text();
  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function requestCoinflowJson<T>(
  config: CoinflowRequestConfig,
  path: string,
  init: RequestInit,
  fetcher: Fetcher,
): Promise<T> {
  const response = await fetcher(`${getApiBase(config.env)}${path}`, {
    ...init,
    headers: {
      Authorization: config.apiKey,
      ...init.headers,
    },
  });
  const data = await readJsonResponse(response);

  if (!response.ok) {
    throw new CoinflowApiError(`Coinflow ${path} failed`, response.status, data);
  }

  return data as T;
}

export async function createCoinflowApplePayUrl(config: CoinflowRequestConfig, fetcher: Fetcher = fetch) {
  const sessionResponse = await requestCoinflowJson<{ key?: string; sessionKey?: string }>(
    config,
    '/auth/session-key',
    {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'x-coinflow-auth-user-id': config.userId,
      },
    },
    fetcher,
  );
  const sessionKey = sessionResponse.key ?? sessionResponse.sessionKey;
  if (!sessionKey) {
    throw new CoinflowApiError('Coinflow session-key response did not include key', 200, sessionResponse);
  }

  const jwtResponse = await requestCoinflowJson<{ checkoutJwtToken?: string; jwtToken?: string }>(
    config,
    '/checkout/jwt-token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        userId: config.userId,
        sessionKey,
        merchantId: config.merchantId,
        subtotal: {
          cents: config.amountCents,
          currency: config.currency,
        },
        includeApiKey: true,
        blockchain: config.blockchain,
      }),
    },
    fetcher,
  );
  const jwtToken = jwtResponse.checkoutJwtToken ?? jwtResponse.jwtToken;
  if (!jwtToken) {
    throw new CoinflowApiError('Coinflow checkout JWT response did not include checkoutJwtToken', 200, jwtResponse);
  }

  return buildApplePayUrl(config, {
    sessionKey,
    jwtToken,
    userId: config.userId,
  });
}

export async function createCoinflowWithdrawBankLinkUrl(
  config: CoinflowRequestConfig,
  redirectUrl?: string | null,
  fetcher: Fetcher = fetch,
) {
  const sessionResponse = await requestCoinflowJson<{ key?: string; sessionKey?: string }>(
    config,
    '/auth/session-key',
    {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'x-coinflow-auth-user-id': config.userId,
      },
    },
    fetcher,
  );
  const sessionKey = sessionResponse.key ?? sessionResponse.sessionKey;
  if (!sessionKey) {
    throw new CoinflowApiError('Coinflow session-key response did not include key', 200, sessionResponse);
  }

  return buildWithdrawBankLinkUrl(config, sessionKey, redirectUrl);
}
