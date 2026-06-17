// Server-side copy of the tiered cancellation-credit policy. Kept here (rather
// than importing the client constants.tsx, which contains JSX) so the serverless
// functions stay free of any browser dependencies.
//
//   >= 7 days out -> 100% credit
//   2-6 days out  -> 75%
//   1 day out     -> 50%
//   same day/past -> 0%
export function getRefundRate(dateStr: string): number {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  if (!y || !m || !d) return 0;
  const meal = new Date(y, m - 1, d);
  meal.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((meal.getTime() - today.getTime()) / 86400000);
  if (days >= 7) return 1;
  if (days >= 2) return 0.75;
  if (days === 1) return 0.5;
  return 0;
}
