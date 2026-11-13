export const DEFAULT_ACCENT_COLOR = '#e11d48';

export const ACCENT_PRESETS: Array<{ name: string; hex: string }> = [
  { name: 'YouTube Rose', hex: '#e11d48' },
  { name: 'Windows Blue', hex: '#2563eb' },
  { name: 'Electric Violet', hex: '#7c3aed' },
  { name: 'Emerald', hex: '#059669' },
  { name: 'Cyan', hex: '#0891b2' },
  { name: 'Amber', hex: '#d97706' },
  { name: 'Magenta', hex: '#db2777' },
];

export function isValidHexColor(input: string): boolean {
  let cleaned = input.trim();
  if (cleaned.startsWith('#')) cleaned = cleaned.slice(1);
  return /^[0-9a-f]{6}$/i.test(cleaned) || /^[0-9a-f]{3}$/i.test(cleaned);
}

export function normalizeHexColor(input: string): string {
  let cleaned = input.trim().toLowerCase();
  if (!cleaned.startsWith('#')) cleaned = '#' + cleaned;
  if (/^#[0-9a-f]{6}$/.test(cleaned)) return cleaned;
  if (/^#[0-9a-f]{3}$/.test(cleaned)) {
    const [, r, g, b] = cleaned;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return DEFAULT_ACCENT_COLOR;
}

export function hexToRgb(hex: string): [number, number, number] {
  const norm = normalizeHexColor(hex);
  return [
    parseInt(norm.slice(1, 3), 16),
    parseInt(norm.slice(3, 5), 16),
    parseInt(norm.slice(5, 7), 16),
  ];
}

export function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): string {
  const r = Math.round(a[0] + (b[0] - a[0]) * t);
  const g = Math.round(a[1] + (b[1] - a[1]) * t);
  const bl = Math.round(a[2] + (b[2] - a[2]) * t);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl
    .toString(16)
    .padStart(2, '0')}`;
}

export function applyAccentColor(hex: string): void {
  if (typeof document === 'undefined') return;
  const base = hexToRgb(hex);
  const white: [number, number, number] = [255, 255, 255];
  const black: [number, number, number] = [0, 0, 0];

  const ramp: Record<string, string> = {
    '50': mixRgb(base, white, 0.92),
    '100': mixRgb(base, white, 0.82),
    '200': mixRgb(base, white, 0.65),
    '300': mixRgb(base, white, 0.46),
    '400': mixRgb(base, white, 0.28),
    '500': mixRgb(base, white, 0.12),
    '600': normalizeHexColor(hex),
    '700': mixRgb(base, black, 0.18),
    '800': mixRgb(base, black, 0.34),
    '900': mixRgb(base, black, 0.5),
    '950': mixRgb(base, black, 0.68),
  };

  const rootStyle = document.documentElement.style;
  for (const [step, value] of Object.entries(ramp)) {
    rootStyle.setProperty(`--color-rose-${step}`, value);
  }
  const rgb500 = hexToRgb(ramp['500']);
  rootStyle.setProperty('--accent-500-hex', ramp['500']);
  rootStyle.setProperty('--accent-500-rgb', `${rgb500[0]}, ${rgb500[1]}, ${rgb500[2]}`);
}
