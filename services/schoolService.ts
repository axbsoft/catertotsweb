// Looks up a parent-entered school code against real schools (server-side, no
// auth needed). `configured: false` means the server isn't set up to validate,
// so the caller should degrade gracefully (don't hard-block signup).
export const validateSchoolCode = async (
    code: string
): Promise<{ valid: boolean; schoolName?: string; schoolId?: string; configured: boolean }> => {
    try {
        const resp = await fetch(`/api/schools/validate-code?code=${encodeURIComponent(code.trim())}`);
        // Endpoint missing/unreachable/errored → we simply can't validate; never treat
        // that as "invalid" (that would wrongly block a real code). Degrade gracefully.
        if (!resp.ok) return { valid: false, configured: false };
        const data = await resp.json();
        if (data.configured === false) return { valid: false, configured: false };
        return { valid: !!data.valid, schoolName: data.schoolName, schoolId: data.schoolId, configured: true };
    } catch (e) {
        console.warn('School code validation unavailable:', e);
        return { valid: false, configured: false };
    }
};
