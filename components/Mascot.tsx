// CaterTots chef-tot mascot — the little character from the logo, for fun, friendly
// moments around the app (empty states, success, loading, errors, onboarding).
//
// Usage:   <Mascot pose="cheer" size={140} bob />
//
// `pose` accepts a literal pose name (the file under src/assets/images/mascot/) OR a
// semantic alias (success, empty, loading, error…). Unknown poses fall back to welcome,
// so it's always safe to reference a pose.
import React from 'react';
import appMenu from '../src/assets/images/mascot/app-menu.png';
import veggies from '../src/assets/images/mascot/veggies.png';
import welcome from '../src/assets/images/mascot/welcome.png';
import lunchbox from '../src/assets/images/mascot/lunchbox.png';
import speech from '../src/assets/images/mascot/speech.png';
import peek from '../src/assets/images/mascot/peek.png';
import mixing from '../src/assets/images/mascot/mixing.png';
import thumbsup from '../src/assets/images/mascot/thumbsup.png';
import search from '../src/assets/images/mascot/search.png';
import settings from '../src/assets/images/mascot/settings.png';
import spill from '../src/assets/images/mascot/spill.png';
import menu from '../src/assets/images/mascot/menu.png';
import eating from '../src/assets/images/mascot/eating.png';
import apple from '../src/assets/images/mascot/apple.png';
import chart from '../src/assets/images/mascot/chart.png';
import fruits from '../src/assets/images/mascot/fruits.png';
import cooking from '../src/assets/images/mascot/cooking.png';
import crying from '../src/assets/images/mascot/crying.png';
import menuboard from '../src/assets/images/mascot/menuboard.png';
import download from '../src/assets/images/mascot/download.png';
import strong from '../src/assets/images/mascot/strong.png';
import cheer from '../src/assets/images/mascot/cheer.png';

// Literal poses (filename → image).
const ART: Record<string, string> = {
  'app-menu': appMenu, veggies, welcome, lunchbox, speech, peek, mixing, thumbsup,
  search, settings, spill, menu, eating, apple, chart, fruits, cooking, crying,
  menuboard, download, strong, cheer,
};

// Semantic aliases used by app states → the pose that fits best.
const ALIAS: Record<string, string> = {
  default: 'welcome',
  success: 'cheer',
  ordered: 'cheer',
  empty: 'lunchbox',
  onboarding: 'welcome',
  loading: 'mixing',
  error: 'spill',
  thinking: 'search',
  noresults: 'search',
  nutrition: 'chart',
  allergy: 'veggies',
  install: 'download',
};

export type MascotPose = keyof typeof ART | keyof typeof ALIAS;

interface Props {
  pose?: MascotPose | string;
  size?: number;          // rendered width in px (height auto-scales)
  className?: string;
  alt?: string;
  bob?: boolean;          // gentle idle bob animation
}

export const Mascot: React.FC<Props> = ({ pose = 'welcome', size = 140, className = '', alt = '', bob = false }) => {
  const key = ALIAS[pose as string] || (pose as string);
  const src = ART[key] || ART.welcome;
  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      style={{ width: size, height: 'auto', objectFit: 'contain', animation: bob ? 'ct-mascot-bob 5s ease-in-out infinite' : undefined }}
      className={className}
    />
  );
};

export default Mascot;
