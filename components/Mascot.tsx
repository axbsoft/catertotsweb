// CaterTots chef-tot mascot — the little character from the logo, for fun, friendly
// moments around the app (empty states, success, loading, errors, onboarding).
//
// Usage:   <Mascot pose="cheer" size={140} />
//
// To add more poses: drop a transparent PNG into src/assets/images/mascot/ (e.g.
// loading.png), import it below, and register it in POSES. Unknown poses fall back to
// the default, so it's always safe to reference a pose before its art exists.
import React from 'react';
import chef from '../src/assets/images/mascot/chef.png';

export type MascotPose =
  | 'default' | 'cheer' | 'welcome' | 'success' | 'empty' | 'loading' | 'error' | 'thinking';

// Every pose maps to an image. They all point at `chef` for now; as real pose art is
// added, repoint each key to its own file — no call sites need to change.
const POSES: Record<MascotPose, string> = {
  default: chef,
  cheer: chef,
  welcome: chef,
  success: chef,
  empty: chef,
  loading: chef,
  error: chef,
  thinking: chef,
};

interface Props {
  pose?: MascotPose;
  size?: number;          // rendered width in px (height auto-scales)
  className?: string;
  alt?: string;
  bob?: boolean;          // gentle idle bob animation
}

export const Mascot: React.FC<Props> = ({ pose = 'default', size = 120, className = '', alt = '', bob = false }) => (
  <img
    src={POSES[pose] || POSES.default}
    alt={alt}
    draggable={false}
    style={{ width: size, height: 'auto', objectFit: 'contain', animation: bob ? 'ct-mascot-bob 5s ease-in-out infinite' : undefined }}
    className={className}
  />
);

export default Mascot;
