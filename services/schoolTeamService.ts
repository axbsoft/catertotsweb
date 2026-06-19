// School team management client helper (list / invite / remove). The server
// authorizes the caller as the school owner or a CaterTots admin. Pass schoolId
// only when a CaterTots admin is managing a specific school; owners omit it.
import { auth } from '../lib/firebase';

export interface TeamMember { id: string; name: string; email: string }

async function call(action: string, payload: Record<string, any>): Promise<any> {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return { ok: false, error: 'Please sign in again.' };
    const resp = await fetch('/api/school/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, ...payload }),
    });
    const data = await resp.json().catch(() => ({}));
    if (data.configured === false) return { ok: false, error: 'Team management isn’t available yet.' };
    if (!resp.ok) return { ok: false, error: data.error || 'Action failed.' };
    return { ok: true, ...data };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Action failed.' };
  }
}

export const listTeam = (schoolId?: string) => call('list', schoolId ? { schoolId } : {});
export const inviteMember = (email: string, name: string, schoolId?: string) => call('invite', { email, name, ...(schoolId ? { schoolId } : {}) });
export const removeMember = (memberUid: string, schoolId?: string) => call('remove', { memberUid, ...(schoolId ? { schoolId } : {}) });
