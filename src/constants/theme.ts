/**
 * Matcha Milk palette (decision D-021, superseding the D-009 palette).
 * Calm milky greens with a butter highlight. The green accent doubles as
 * the "you are owed" meaning in money screens; debt text uses deepened
 * shades of the accent hue and its warm counterpart for small-text contrast.
 */
export const colors = {
  background: '#F3F7EE',
  surface: '#E7F0DD',
  card: '#FFFFFF',
  accent: '#5B7F43',
  butter: '#F6D186',
  ink: '#21301C',
  inkMuted: '#21301CB3',
  owedToYou: '#3F6128',
  youOwe: '#B34A36',
  danger: '#B3261E',
  border: '#5B7F4333',
  avatarOtherBg: '#FBEED3',
  avatarOtherInk: '#8A6414',
  tagInkOnButter: '#5C470F',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

// Concentric corners: card radius = chip radius + the padding between them.
export const radius = {
  chip: 8,
  card: 16,
  pill: 999,
} as const;

export const fontSize = {
  caption: 12,
  body: 15,
  heading: 18,
  title: 28,
  amount: 32,
} as const;
