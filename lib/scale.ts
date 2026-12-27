/** Slider positions run from 0 to 100 on a log scale, because counts range from tens to hundreds of thousands. */
export const STEPS = 100;

/** Rounds to two digits, so dragging gives tidy numbers. */
const tidy = (n: number) => {
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
  return Math.round(n / unit) * unit;
};

export interface Scale {
  bottom: number;
  top: number;
}

/** The two ends of the track mean "no limit". */
export const toCount = (position: number, { bottom, top }: Scale) =>
  position <= 0 || position >= STEPS ? null : tidy(bottom * (top / bottom) ** (position / STEPS));

/** How many of these counts fall in each part of the track, from 0 to 1 of the fullest part. */
export function spread(counts: number[], scale: Scale, parts: number): number[] {
  const bars = Array<number>(parts).fill(0);
  for (const n of counts) bars[Math.min(parts - 1, Math.floor((toPosition(n, scale) / STEPS) * parts))]!++;
  const most = Math.max(1, ...bars);
  return bars.map((n) => n / most);
}

/** Counts beyond the scale sit at its end. */
export const toPosition = (count: number, { bottom, top }: Scale) =>
  Math.min(STEPS, Math.max(0, (Math.log(Math.max(1, count) / bottom) / Math.log(top / bottom)) * STEPS));
