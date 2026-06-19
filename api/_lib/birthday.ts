// Server-side birthday-treat rules. Mirrors constants.tsx (birthdayThisYear /
// isWithinBirthdayWindow) but standalone so the serverless functions don't import
// the React constants file. The comp ("free for members") is decided HERE, never
// trusted from the browser, and is granted at most once per child per year via a
// birthday_claims/{studentId}_{year} doc that only the Admin SDK can write.

export const BIRTHDAY_TREAT_WINDOW_DAYS = 7;

function birthdayThisYear(birthdayIso?: string): Date | null {
  if (!birthdayIso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(birthdayIso));
  if (!m) return null;
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return new Date(Date.UTC(new Date().getUTCFullYear(), month, day));
}

export function isWithinBirthdayWindow(birthdayIso: string | undefined, dateStr: string | undefined, days = BIRTHDAY_TREAT_WINDOW_DAYS): boolean {
  const bday = birthdayThisYear(birthdayIso);
  if (!bday || !dateStr) return false;
  const target = new Date(String(dateStr) + "T00:00:00Z");
  const diffDays = Math.abs((target.getTime() - bday.getTime()) / 86400000);
  return diffDays <= days;
}

// The deterministic id for a child's once-per-year birthday-treat claim.
export function birthdayClaimId(studentId: string, year = new Date().getUTCFullYear()): string {
  return `${studentId}_${year}`;
}

// Is this order ELIGIBLE for a comped birthday treat (ignoring the once-per-year
// claim, which the caller checks against birthday_claims)? Requires: an active
// member, a birthdayTreatId on the order, and a service date inside the window.
export function birthdayTreatEligible(student: any, order: any, isMember: boolean): boolean {
  if (!isMember || !order?.birthdayTreatId || !student) return false;
  return isWithinBirthdayWindow(student.birthday, order.date);
}
