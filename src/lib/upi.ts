/**
 * UPI intent URL for the settle flow (decision D-007). Android resolves
 * `upi://pay` through the intent chooser, so the payer picks their app.
 * Opening the intent records nothing; the confirm screen records only on tap.
 */

export interface UpiPayRequest {
  upiId: string;
  payeeName: string;
  amountPaise: number;
  note: string;
}

export function buildUpiPayUrl(request: UpiPayRequest): string {
  if (!Number.isSafeInteger(request.amountPaise) || request.amountPaise <= 0) {
    throw new RangeError(
      `amountPaise must be a positive integer count of paise, got ${request.amountPaise}`,
    );
  }
  const rupees = Math.floor(request.amountPaise / 100);
  const paise = request.amountPaise % 100;
  const params = new URLSearchParams({
    pa: request.upiId,
    pn: request.payeeName.slice(0, 50),
    am: `${rupees}.${String(paise).padStart(2, '0')}`,
    cu: 'INR',
  });
  const note = request.note.trim().slice(0, 80);
  if (note) {
    params.set('tn', note);
  }
  return `upi://pay?${params.toString()}`;
}

/** Check the displayed destination against the server before opening a payment app. */
export async function prepareUpiPayment(
  getMembers: () => Promise<readonly { userId: string; name: string; upiId: string | null }[]>,
  toId: string,
  expectedUpiId: string,
  amountPaise: number,
  note: string,
): Promise<{ kind: 'changed'; upiId: string | null } | { kind: 'ready'; url: string }> {
  const payee = (await getMembers()).find((member) => member.userId === toId);
  const upiId = payee?.upiId ?? null;
  if (!payee || !upiId || upiId !== expectedUpiId) return { kind: 'changed', upiId };
  return {
    kind: 'ready',
    url: buildUpiPayUrl({ upiId, payeeName: payee.name, amountPaise, note }),
  };
}
