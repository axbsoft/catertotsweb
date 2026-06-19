// Admin-only customer lifecycle actions (archive / reassign / delete), routed
// through the secure server endpoint which verifies the caller is an admin.
import { auth } from '../lib/firebase';

interface Result { ok: boolean; error?: string; resetLink?: string; archived?: boolean }

async function call(action: string, payload: Record<string, any>): Promise<Result> {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return { ok: false, error: 'Please sign in again.' };
    const resp = await fetch('/api/admin/customer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, ...payload }),
    });
    const data = await resp.json().catch(() => ({}));
    if (data.configured === false) return { ok: false, error: 'This isn’t available yet (server not configured).' };
    if (!resp.ok) return { ok: false, error: data.error || 'Action failed.' };
    return { ok: true, ...data };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Action failed.' };
  }
}

export const archiveCustomer = (uid: string, archived: boolean) => call(archived ? 'archive' : 'unarchive', { uid });
export const reassignAccount = (uid: string, email: string) => call('reassign', { uid, email });
export const deleteCustomer = (uid: string) => call('delete', { uid });
