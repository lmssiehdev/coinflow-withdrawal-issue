import {
  CoinflowApiError,
  createCoinflowWithdrawBankLinkUrl,
  readCoinflowRequestConfig,
} from '@/lib/coinflow';

export async function GET(request: Request) {
  try {
    const requestUrl = new URL(request.url);

    if (process.env.COINFLOW_PAYOUT_URL) {
      return Response.json({ url: process.env.COINFLOW_PAYOUT_URL, source: 'COINFLOW_PAYOUT_URL' });
    }

    const config = readCoinflowRequestConfig(requestUrl);
    const redirectUrl =
      requestUrl.searchParams.get('redirectUrl') ??
      process.env.COINFLOW_BANK_LINK_REDIRECT_URL ??
      'coinflowwithdrawalissue://cash-out?bank_link=success';
    const url = await createCoinflowWithdrawBankLinkUrl(config, redirectUrl);

    return Response.json({ url, source: 'minted-coinflow-withdraw-url' });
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
