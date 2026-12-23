// Pure evaluator for trusted server-side observations; never accept browser claims as evidence.
export type ExpectedPayment = Readonly<{ chain: 'regtest'; txid: string; scriptPubKey: string; sats: number; minConfirmations: number }>;
export type ObservedPayment = Readonly<{ chain: string; txid: string; confirmations: number; outputs: readonly { scriptPubKey: string; sats: number }[] }>;
export type EvidenceResult = 'PENDING' | 'DETECTED' | 'VERIFIED' | 'REJECTED';
const hex64 = /^[a-f0-9]{64}$/;
const scriptHex = /^(?:[a-f0-9]{2})+$/;
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
export function evaluateEvidence(expected: ExpectedPayment, observed: ObservedPayment | null): EvidenceResult {
  if (expected.chain !== 'regtest' || !hex64.test(expected.txid) || !scriptHex.test(expected.scriptPubKey) || !positive(expected.sats) || !positive(expected.minConfirmations)) return 'REJECTED';
  if (!observed) return 'PENDING';
  if (observed.chain !== expected.chain || observed.txid !== expected.txid || !Number.isSafeInteger(observed.confirmations) || observed.confirmations < 0) return 'REJECTED';
  let total = 0;
  for (const output of observed.outputs) {
    if (!Number.isSafeInteger(output.sats) || output.sats < 0) return 'REJECTED';
    if (output.scriptPubKey === expected.scriptPubKey) {
      total += output.sats;
      if (!Number.isSafeInteger(total)) return 'REJECTED';
    }
  }
  if (total < expected.sats) return 'PENDING';
  return observed.confirmations >= expected.minConfirmations ? 'VERIFIED' : 'DETECTED';
}
// VERIFIED is evidence only, not a fulfillment authorization.
// A trusted observer and atomic order/outpoint allocation are required before settlement.
