// Single source of truth for the loyalty rewards catalog, imported by BOTH the client
// (services/loyaltyService — display) and the server (api/_lib/loyalty — authoritative
// redemption) so the two can never drift. Pure data: no firebase/admin imports, so it's
// safe to bundle into either side.
//
// credit === cost / 100 (the 100 pts = $1 rate), just framed as tangible items with a
// lower entry point ($2) than the generic $5 redemption.
export interface LoyaltyReward {
  id: string;
  emoji: string;
  label: string;
  blurb: string;
  cost: number;    // points
  credit: number;  // dollars to the wallet
}

export const LOYALTY_REWARDS: LoyaltyReward[] = [
  { id: "drink", emoji: "🥤", label: "Free drink",  blurb: "Milk, juice or water on us", cost: 200,  credit: 2 },
  { id: "side",  emoji: "🥕", label: "Free side",   blurb: "Add a side to any lunch",    cost: 250,  credit: 2.5 },
  { id: "treat", emoji: "🍪", label: "Sweet treat", blurb: "A cookie or birthday treat", cost: 300,  credit: 3 },
  { id: "five",  emoji: "💵", label: "$5 off",      blurb: "$5 toward your next order",   cost: 500,  credit: 5 },
  { id: "lunch", emoji: "🍱", label: "Free lunch",  blurb: "A full lunch, covered",      cost: 700,  credit: 7 },
  { id: "ten",   emoji: "💎", label: "$10 off",     blurb: "$10 toward your next order",  cost: 1000, credit: 10 },
];
