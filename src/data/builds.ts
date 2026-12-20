// Every board on the site. Photos live in photos/<slug>/ and a sound test,
// if there is one, at photos/<slug>/sound.mp3 (see scripts/photos.mjs).

export type Part = [label: string, value: string];

// Synth voicings, not measured specs. Switch and damping cues from
// design/mockups/home-listen.html and the polycarbonate plate in SystemPage.
export interface SoundProfile {
  tone: string;
  bodyHz: number;
  plateHz: number;
  decayMs: number;
  brightness: number;
  tactile: boolean;
}

export interface Build {
  slug: string;
  title: string;
  sound: SoundProfile;
  /** Year it was built, e.g. "2025". */
  built: string;
  /** One line under the name, e.g. "a 65% aluminium board". */
  summary?: string;
  /** Cover photo, as "<slug>/<name>" (see src/lib/photo.ts). */
  image: string;
  /** Optional wide crop for the home slideshow. */
  feature?: string;
  images: string[];
  parts: Part[];
  /** Paragraphs of notes about the build. */
  notes: string[];
}

export const builds: Build[] = [
  {
    slug: 'bauer-lite',
    title: 'Bauer Lite',
    sound: { tone: 'deep thock', bodyHz: 310, plateHz: 940, decayMs: 14, brightness: 0.32, tactile: false },
    built: '2025',
    image: 'bauer-lite/cover',
    feature: 'bauer-lite/1',
    images: ['bauer-lite/cover', 'bauer-lite/1', 'bauer-lite/2', 'bauer-lite/3'],
    parts: [],
    notes: [],
  },
  {
    slug: 'azoth',
    title: 'Azoth',
    sound: { tone: 'soft pop', bodyHz: 475, plateHz: 1450, decayMs: 8, brightness: 0.52, tactile: false },
    built: '2025',
    image: 'azoth/cover',
    images: ['azoth/cover', 'azoth/1'],
    parts: [],
    notes: [],
  },
  {
    slug: 'azoth-dev',
    title: 'Azoth Dev',
    sound: { tone: 'muted tactile', bodyHz: 385, plateHz: 1180, decayMs: 6, brightness: 0.28, tactile: true },
    built: '2025',
    image: 'azoth-dev/cover',
    images: ['azoth-dev/cover'],
    parts: [],
    notes: [],
  },
  {
    slug: 'azoth-gmk',
    title: 'Azoth GMK',
    sound: { tone: 'crisp clack', bodyHz: 625, plateHz: 2480, decayMs: 10, brightness: 0.94, tactile: false },
    built: '2025',
    image: 'azoth-gmk/cover',
    images: ['azoth-gmk/cover'],
    parts: [],
    notes: [],
  },
  {
    slug: 'neo-ergo',
    title: 'Neo Ergo',
    sound: { tone: 'round clack', bodyHz: 410, plateHz: 1880, decayMs: 16, brightness: 0.72, tactile: false },
    built: '2025',
    image: 'neo-ergo/cover',
    images: ['neo-ergo/cover', 'neo-ergo/1', 'neo-ergo/2'],
    parts: [],
    notes: [],
  },
  {
    slug: 'nuphy65',
    title: 'NuPhy 65',
    sound: { tone: 'bright tactile', bodyHz: 570, plateHz: 2120, decayMs: 7, brightness: 0.78, tactile: true },
    built: '2025',
    image: 'nuphy65/cover',
    images: ['nuphy65/cover', 'nuphy65/1', 'nuphy65/2'],
    parts: [],
    notes: [],
  },
];
