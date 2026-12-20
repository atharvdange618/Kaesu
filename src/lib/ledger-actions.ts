import type { JoinedLedger, KaesuApi } from './api';

export async function acceptInviteAndRefresh(
  client: Pick<KaesuApi, 'acceptInvite'>,
  code: string,
  submitKey: string,
  forceRefresh: () => void,
): Promise<JoinedLedger> {
  const ledger = await client.acceptInvite(code, submitKey);
  forceRefresh();
  return ledger;
}
