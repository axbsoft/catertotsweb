// Admin: re-queue a label print job for the kitchen Pi. The print_jobs collection
// is server-write-only (rules), so re-printing goes through an admin-only endpoint.
import { auth } from '../lib/firebase';

export async function reprintJob(jobId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return { ok: false, error: 'Please sign in again.' };
    const resp = await fetch('/api/print/reprint', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jobId }),
    });
    const data = await resp.json().catch(() => ({}));
    if (data.configured === false) return { ok: false, error: 'Printing isn’t configured yet.' };
    if (!resp.ok) return { ok: false, error: data.error || 'Could not re-print.' };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Could not re-print.' };
  }
}
