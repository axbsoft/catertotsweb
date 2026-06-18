// Validates a parent-entered school code against real schools using the CLIENT
// Firestore SDK. This works even when logged-out (and with no server/Admin SDK)
// because the security rules already allow reading SCHOOL_ADMIN user docs, and a
// query constrained to role == 'SCHOOL_ADMIN' satisfies that rule.
//
// `configured: false` is returned only when the lookup itself fails (offline,
// rules), so the caller degrades gracefully instead of blocking a real code.
import { db } from '../lib/firebase';
import { collection, query, where, getDocs } from 'firebase/firestore';

export const validateSchoolCode = async (
    code: string
): Promise<{ valid: boolean; schoolName?: string; schoolId?: string; dietaryCertifications?: string[]; configured: boolean }> => {
    const target = code.trim().toUpperCase();
    if (!target) return { valid: false, configured: true };
    try {
        const snap = await getDocs(query(collection(db, 'users'), where('role', '==', 'SCHOOL_ADMIN')));
        let match: { schoolId: string; schoolName: string; dietaryCertifications: string[] } | null = null;
        snap.forEach(d => {
            const u = d.data() as any;
            if (!match && String(u.schoolCode || '').trim().toUpperCase() === target) {
                match = { schoolId: d.id, schoolName: u.schoolName || 'School', dietaryCertifications: u.dietaryCertifications || [] };
            }
        });
        if (match) return { valid: true, schoolName: match.schoolName, schoolId: match.schoolId, dietaryCertifications: match.dietaryCertifications, configured: true };
        return { valid: false, configured: true };
    } catch (e) {
        console.warn('School code validation failed:', e);
        return { valid: false, configured: false };
    }
};
