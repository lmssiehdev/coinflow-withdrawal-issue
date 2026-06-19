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

async function postCoinflowJson<T>(
  config: CoinflowRequestConfig,
  path: string,
  body: unknown,
  fetcher: Fetcher,
): Promise<T> {
  const response = await fetcher(`${getApiBase(config.env)}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: config.apiKey,
    },
    body: JSON.stringify(body),
  });
  const data = await readJsonResponse(response);

  if (!response.ok) {
    throw new CoinflowApiError(`Coinflow ${path} failed`, response.status, data);
  }

  return data as T;
}

export async function createCoinflowApplePayUrl(config: CoinflowRequestConfig, fetcher: Fetcher = fetch) {
  const sessionResponse = await postCoinflowJson<{ sessionKey?: string }>(
    config,
    '/auth/session-key',
    { userId: config.userId },
    fetcher,
  );
  const sessionKey = sessionResponse.sessionKey;
  if (!sessionKey) {
    throw new CoinflowApiError('Coinflow session-key response did not include sessionKey', 200, sessionResponse);
  }

  const jwtResponse = await postCoinflowJson<{ jwtToken?: string }>(
    config,
    '/checkout/jwt-token',
    {
      userId: config.userId,
      sessionKey,
      merchantId: config.merchantId,
      subtotal: {
        cents: config.amountCents,
        currency: config.currency,
      },
      includeApiKey: true,
    },
    fetcher,
  );
  const jwtToken = jwtResponse.jwtToken;
  if (!jwtToken) {
    throw new CoinflowApiError('Coinflow checkout JWT response did not include jwtToken', 200, jwtResponse);
  }

  return buildApplePayUrl(config, {
    sessionKey,
    jwtToken,
    userId: config.userId,
  });
}
