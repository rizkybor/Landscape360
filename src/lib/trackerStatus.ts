import type { TrackerPacket } from '../types/tracker';

// Team Monitor: what a member's last packet says, in one place for the marker, the popup and
// the member list. Packets carry speed in m/s (the app and TrackerService both send the
// device's GPS speed), a battery percentage and the time of the fix.

/** Slower than this counts as standing still (m/s, ~1 km/h: GPS drift while resting) */
export const IDLE_SPEED_MS = 0.3;
/** No packet for this long: the signal is late (positions come every few seconds while sharing) */
export const LATE_AFTER_MS = 2 * 60_000;
/** No packet for this long: lost (out of signal, phone off, or stopped sharing) */
export const LOST_AFTER_MS = 5 * 60_000;
/** At or below this the battery is low */
export const LOW_BATTERY = 20;

export type TrackerStatus = 'moving' | 'idle' | 'late' | 'lost';

export const packetTime = (p: Pick<TrackerPacket, 'timestamp'>) => {
  const t = Date.parse(p.timestamp);
  return Number.isFinite(t) ? t : Date.now();
};

export const trackerStatus = (p: Pick<TrackerPacket, 'timestamp' | 'speed'>, now = Date.now()): TrackerStatus => {
  const age = now - packetTime(p);
  if (age > LOST_AFTER_MS) return 'lost';
  if (age > LATE_AFTER_MS) return 'late';
  return (p.speed ?? 0) < IDLE_SPEED_MS ? 'idle' : 'moving';
};

export const STATUS_LABEL: Record<TrackerStatus, string> = {
  moving: 'Moving',
  idle: 'Stationary',
  late: 'Signal late',
  lost: 'Signal lost',
};

/** Needs a look first: lost, then late, then low battery, then the rest */
export const attentionRank = (status: TrackerStatus, battery: number | null | undefined) =>
  status === 'lost' ? 0 : status === 'late' ? 1 : battery != null && battery <= LOW_BATTERY ? 2 : 3;

export const speedKmh = (speedMs: number | null | undefined) => Math.max(0, (speedMs ?? 0) * 3.6);

/** "just now", "45 s ago", "7 min ago", "2 h ago", "3 d ago" */
export const seenAgo = (time: number, now = Date.now()) => {
  const s = Math.max(0, Math.round((now - time) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s} s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.floor(h / 24)} d ago`;
};

/** A battery percentage the app reported, or null when it is not a number */
export const batteryLevel = (b: unknown): number | null =>
  typeof b === 'number' && Number.isFinite(b) ? Math.min(100, Math.max(0, Math.round(b))) : null;

/** Time of a fix in the viewer's own time zone, with its short name (WIB, WITA, WIT, …) */
export const fixClock = (time: number, locale = 'id-ID') => {
  const parts = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'short' }).formatToParts(new Date(time));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { clock: `${get('hour')}:${get('minute')}:${get('second')}`, zone: get('timeZoneName') };
};

/** A member's colour, the same on every load (from their tracker id) */
export const stringToColor = (str: string) => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash);
  return `hsl(${Math.abs(hash % 360)}, 70%, 50%)`;
};

/** Up to two initials from a name or tracker id ('Rizky Ajie' → RA, 'RANGER-01' → R0) */
export const getInitials = (name: string) =>
  name
    .split(/[\s._-]+/)
    .map((part) => part[0])
    .join('')
    .substring(0, 2)
    .toUpperCase();

export const STATUS_DOT: Record<TrackerStatus, string> = {
  moving: 'bg-forest-600',
  idle: 'bg-gold-500',
  late: 'bg-ember-500',
  lost: 'bg-brick-600',
};
