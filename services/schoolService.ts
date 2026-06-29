// School directory: a small PUBLIC collection (school_directory/{schoolId}) holding only
// the non-sensitive fields the signup/parent UI needs — school name, join code, meal-
// standard certifications, and school-year dates. Parents (even logged-out, at signup)
// read this instead of the full SCHOOL_ADMIN user doc, so admin email/phone/address/
// Stripe ids/coordinates are NOT exposed. The directory is maintained by the school
// admin (their own doc) and by staff (backfill), per the security rules.
import { db } from '../lib/firebase';
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';

export interface SchoolDirectoryEntry {
    id: string;
    name: string;
    code: string;
    dietaryCertifications: string[];
    schoolYearStart?: string;
    schoolYearEnd?: string;
}

// Upsert a school's public directory entry. Safe to call repeatedly (merge). Skips when
// there's no school name yet (e.g. a team member whose own doc has no school fields).
export const ensureSchoolDirectory = async (s: {
    id: string; schoolName?: string; schoolCode?: string;
    dietaryCertifications?: string[]; schoolYearStart?: string; schoolYearEnd?: string;
}): Promise<void> => {
    if (!s.id || !s.schoolName) return;
    try {
        await setDoc(doc(db, 'school_directory', s.id), {
            schoolId: s.id,
            schoolName: s.schoolName,
            schoolCode: String(s.schoolCode || '').toUpperCase(),
            dietaryCertifications: s.dietaryCertifications || [],
            ...(s.schoolYearStart ? { schoolYearStart: s.schoolYearStart } : {}),
            ...(s.schoolYearEnd ? { schoolYearEnd: s.schoolYearEnd } : {}),
            updatedAt: new Date().toISOString(),
        }, { merge: true });
    } catch (e) {
        console.warn('ensureSchoolDirectory failed:', e);
    }
};

// All schools (for the "find your school" picker). Public read.
export const listSchoolDirectory = async (): Promise<SchoolDirectoryEntry[]> => {
    try {
        const snap = await getDocs(collection(db, 'school_directory'));
        return snap.docs.map(d => {
            const x = d.data() as any;
            return {
                id: d.id,
                name: x.schoolName || 'School',
                code: String(x.schoolCode || ''),
                dietaryCertifications: x.dietaryCertifications || [],
                schoolYearStart: x.schoolYearStart,
                schoolYearEnd: x.schoolYearEnd,
            };
        });
    } catch (e) {
        console.warn('listSchoolDirectory failed:', e);
        return [];
    }
};

// One school's public entry (name/certs/year for a parent's active school).
export const getSchoolDirectoryEntry = async (schoolId: string): Promise<SchoolDirectoryEntry | null> => {
    if (!schoolId) return null;
    try {
        const snap = await getDoc(doc(db, 'school_directory', schoolId));
        if (!snap.exists()) return null;
        const x = snap.data() as any;
        return {
            id: schoolId,
            name: x.schoolName || 'School',
            code: String(x.schoolCode || ''),
            dietaryCertifications: x.dietaryCertifications || [],
            schoolYearStart: x.schoolYearStart,
            schoolYearEnd: x.schoolYearEnd,
        };
    } catch (e) {
        console.warn('getSchoolDirectoryEntry failed:', e);
        return null;
    }
};

// Validate a parent-entered school code against the public directory. Works logged-out
// (the directory is public-readable), so signup can verify the code before account
// creation. `configured: false` only when the lookup itself fails (offline/rules).
export const validateSchoolCode = async (
    code: string
): Promise<{ valid: boolean; schoolName?: string; schoolId?: string; dietaryCertifications?: string[]; configured: boolean }> => {
    const target = code.trim().toUpperCase();
    if (!target) return { valid: false, configured: true };
    try {
        const schools = await listSchoolDirectory();
        const match = schools.find(s => s.code.trim().toUpperCase() === target);
        if (match) return { valid: true, schoolName: match.name, schoolId: match.id, dietaryCertifications: match.dietaryCertifications, configured: true };
        return { valid: false, configured: true };
    } catch (e) {
        console.warn('School code validation failed:', e);
        return { valid: false, configured: false };
    }
};
