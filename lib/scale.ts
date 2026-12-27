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

/** Which end of the range a slider handle sets. */
export type End = 'low' | 'high';

/** A handle at its own end of the track means "no limit". At the other end it is as strict as the track goes. */
export function toCount(position: number, { bottom, top }: Scale, end: End): number | null {
  if (position <= 0) return end === 'low' ? null : bottom;
  if (position >= STEPS) return end === 'high' ? null : top;
  return tidy(bottom * (top / bottom) ** (position / STEPS));
}

/** One arrow key press. Moves by at least one, because rounding would undo a smaller step. */
export function nudge(count: number | null, by: 1 | -1, scale: Scale, end: End): number | null {
  const position = count === null ? (end === 'low' ? 0 : STEPS) : toPosition(count, scale);
  const next = toCount(position + by, scale, end);
  if (count === null || next === null || (next - count) * by > 0) return next;
  const one = count + by;
  return one >= scale.bottom && one <= scale.top ? one : count;
}

/** Counts beyond the scale sit at its end. */
export const toPosition = (count: number, { bottom, top }: Scale) =>
  Math.min(STEPS, Math.max(0, (Math.log(Math.max(1, count) / bottom) / Math.log(top / bottom)) * STEPS));
