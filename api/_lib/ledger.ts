// Append a wallet ledger entry (transactions collection) so the parent's Wallet
// shows every credit movement. Best-effort: a logging hiccup must never roll back
// the money operation it accompanies, so callers invoke this outside their txn.
export type LedgerType = "CREDIT" | "REFUND" | "ADJUSTMENT";

export async function logTransaction(
  db: any,
  entry: {
    userId: string;
    type: LedgerType;
    amount: number; // signed: positive = credit in, negative = credit out
    description: string;
    orderId?: string;
    userName?: string;
    userRole?: string;
    performedBy?: string;
  }
): Promise<void> {
  try {
    await db.collection("transactions").add({
      date: new Date().toISOString(),
      performedBy: "System",
      ...entry,
    });
  } catch (e) {
    console.warn("logTransaction failed:", e);
  }
}
