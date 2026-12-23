import { builds } from './builds';

/** The sounds a request can ask for, each with the board of mine that has it. */
export const SOUNDS = [
  { name: 'thocky', character: 'deep', slug: 'bauer-lite' },
  { name: 'marbly', character: 'balanced', slug: 'neo-ergo' },
  { name: 'clacky', character: 'crisp', slug: 'azoth-gmk' },
  { name: 'quiet', character: 'muted', slug: 'azoth-dev' },
].map(({ slug, ...sound }) => ({ ...sound, board: builds.find((build) => build.slug === slug)! }));
