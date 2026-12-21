const inviteCodePattern = /^[A-Za-z0-9_-]{8,128}$/;
const inviteLinkPattern =
  /^(?:https:\/\/kaesu\.atharvdange\.com\/join\/|kaesu:\/\/join\/)([A-Za-z0-9_-]{8,128})\/?$/;

export function isInviteCode(value: string): boolean {
  return inviteCodePattern.test(value);
}

export function inviteUrl(code: string): string {
  return `https://kaesu.atharvdange.com/join/${encodeURIComponent(code)}`;
}

export function parseInviteCode(input: string): string | null {
  const trimmed = input.trim();
  if (isInviteCode(trimmed)) {
    return trimmed;
  }

  for (const part of trimmed.split(/\s+/)) {
    const match = inviteLinkPattern.exec(part);
    if (match?.[1]) {
      return match[1];
    }
  }
  return null;
}

export function inviteShareMessage(code: string, ledgerName: string | null): string {
  const ledger = ledgerName ? `“${ledgerName}”` : 'my shared ledger';
  return `Hey! Join ${ledger} on Kaesu so we can track shared expenses, split bills, and settle up together.\n\nTap this link to join:\n${inviteUrl(code)}\n\nSign in or create an account to accept the invitation. Invite links are valid for up to 7 days.`;
}
