import {
  CoinflowApiError,
  createCoinflowApplePayUrl,
  readCoinflowRequestConfig,
} from '@/lib/coinflow';

export async function GET(request: Request) {
  try {
    if (process.env.COINFLOW_PAYOUT_URL) {
      return Response.json({ url: process.env.COINFLOW_PAYOUT_URL, source: 'COINFLOW_PAYOUT_URL' });
    }

    const config = readCoinflowRequestConfig(new URL(request.url));
    const url = await createCoinflowApplePayUrl(config);

    return Response.json({ url, source: 'minted-deposit-apple-pay-form' });
  } catch (error) {
    if (error instanceof CoinflowApiError) {
      return Response.json(
        {
          error: error.message,
          status: error.status,
          body: error.body,
        },
        { status: 502 },
      );
    }

    return Response.json(
      {
        error: error instanceof Error ? error.message : 'Unknown Coinflow URL error',
      },
      { status: 500 },
    );
  }
}
