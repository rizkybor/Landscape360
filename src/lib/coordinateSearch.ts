// Coordinates typed in Search: decimal degrees, DMS (or degrees and decimal minutes) and UTM.
// Returns the point in WGS84, or null when the text is not a coordinate (then Search looks up
// places as usual).
//
// UTM follows the app's own format (toUTM in src/utils/surveyUtils.ts: "48S 703000 mE 9313000 mN"),
// where the letter after the zone is the hemisphere, N or S. Other letters are read as MGRS
// latitude bands (C–M south, P–X north), so "48M 703000 9313000" works too.

export type CoordinateKind = 'decimal' | 'dms' | 'utm';

export interface ParsedCoordinate {
  lat: number;
  lng: number;
  kind: CoordinateKind;
}

const valid = (lat: number, lng: number) =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

// ---------- UTM -> latitude / longitude (WGS84, inverse transverse Mercator) ----------

export const utmToLatLng = (zone: number, easting: number, northing: number, south: boolean): { lat: number; lng: number } => {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);

  const x = easting - 500000.0;
  const y = south ? northing - 10000000.0 : northing;

  const M = y / k0;
  const mu = M / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);

  const sin1 = Math.sin(phi1), cos1 = Math.cos(phi1), tan1 = Math.tan(phi1);
  const N1 = a / Math.sqrt(1 - e2 * sin1 ** 2);
  const T1 = tan1 ** 2;
  const C1 = ep2 * cos1 ** 2;
  const R1 = (a * (1 - e2)) / (1 - e2 * sin1 ** 2) ** 1.5;
  const D = x / (N1 * k0);

  const lat =
    phi1 -
    ((N1 * tan1) / R1) *
      (D ** 2 / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4) / 24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6) / 720);
  const lng0 = ((zone - 1) * 6 - 180 + 3) * (Math.PI / 180);
  const lng =
    lng0 +
    (D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5) / 120) / cos1;

  return { lat: (lat * 180) / Math.PI, lng: (lng * 180) / Math.PI };
};

// "48S 703000 9313000", "48 S 703000 mE 9313000 mN", "48M 703000E 9313000N"
const UTM = /^(\d{1,2})\s*([C-HJ-NP-X])\s*,?\s*(\d{5,7}(?:\.\d+)?)\s*(?:m\s*)?E?\s*,?\s*(\d{6,8}(?:\.\d+)?)\s*(?:m\s*)?N?$/i;

const parseUtm = (text: string): ParsedCoordinate | null => {
  const m = text.match(UTM);
  if (!m) return null;
  const zone = Number(m[1]);
  const letter = m[2].toUpperCase();
  const easting = Number(m[3]);
  const northing = Number(m[4]);
  if (zone < 1 || zone > 60 || easting < 100000 || easting > 900000 || northing > 10000000) return null;
  // N / S: hemisphere (the app's format); other letters: MGRS bands, C–M south of the equator
  const south = letter === 'S' ? true : letter === 'N' ? false : letter < 'N';
  const { lat, lng } = utmToLatLng(zone, easting, northing, south);
  return valid(lat, lng) ? { lat, lng, kind: 'utm' } : null;
};

// ---------- DMS / degrees and decimal minutes ----------

// One angle: 6°12'31.7"S, S 6 12 31.7, 6°12.528', -6 12 31.7 …
// (no letter unit for seconds: a lone S after the number is the hemisphere, as written in Indonesia)
const ANGLE = String.raw`([NSEW])?\s*(-?\d{1,3}(?:[.,]\d+)?)\s*(?:°|º|d|deg|\s)\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*(?:'|′|’|m|min|\s)\s*)?(?:(\d{1,2}(?:[.,]\d+)?)\s*(?:"|″|”|'')?\s*)?([NSEW])?`;
const DMS_PAIR = new RegExp(`^${ANGLE}\\s*[,;/]?\\s*${ANGLE}$`, 'i');

const num = (s: string | undefined) => (s ? Number(s.replace(',', '.')) : 0);

const angle = (deg: string, min: string | undefined, sec: string | undefined, hemi: string | undefined) => {
  const d = num(deg), m = num(min), s = num(sec);
  if (m >= 60 || s >= 60) return NaN;
  const value = Math.abs(d) + m / 60 + s / 3600;
  const negative = d < 0 || deg.startsWith('-') || hemi === 'S' || hemi === 'W';
  return negative ? -value : value;
};

const parseDms = (text: string): ParsedCoordinate | null => {
  const m = text.match(DMS_PAIR);
  if (!m) return null;
  // Must carry a DMS mark or minutes; plain "lat, lng" numbers are handled as decimal
  if (!/[°º'′’"″”]|\d\s+\d/.test(text)) return null;
  const [, h1a, d1, m1, s1, h1b, h2a, d2, m2, s2, h2b] = m;
  const hemi1 = (h1a || h1b || '').toUpperCase();
  const hemi2 = (h2a || h2b || '').toUpperCase();
  let a1 = angle(d1, m1, s1, hemi1);
  let a2 = angle(d2, m2, s2, hemi2);
  if (!Number.isFinite(a1) || !Number.isFinite(a2)) return null;
  // Longitude first when it is marked E/W first
  if (hemi1 === 'E' || hemi1 === 'W' || hemi2 === 'N' || hemi2 === 'S') [a1, a2] = [a2, a1];
  return valid(a1, a2) ? { lat: a1, lng: a2, kind: 'dms' } : null;
};

// ---------- decimal degrees ----------

const DECIMAL = /^([NSEW])?\s*(-?\d{1,3}(?:\.\d+)?)\s*([NSEW])?\s*[,;\s]\s*([NSEW])?\s*(-?\d{1,3}(?:\.\d+)?)\s*([NSEW])?$/i;

const parseDecimal = (text: string): ParsedCoordinate | null => {
  const m = text.match(DECIMAL);
  if (!m) return null;
  const hemi1 = (m[1] || m[3] || '').toUpperCase();
  const hemi2 = (m[4] || m[6] || '').toUpperCase();
  const sign = (v: number, h: string) => (h === 'S' || h === 'W' ? -Math.abs(v) : v);
  let v1 = sign(Number(m[2]), hemi1);
  let v2 = sign(Number(m[5]), hemi2);
  if (hemi1 === 'E' || hemi1 === 'W' || hemi2 === 'N' || hemi2 === 'S') [v1, v2] = [v2, v1];
  // Without letters: "lat, lng" (as on Google Maps); "lng, lat" when the first cannot be a latitude
  else if (!hemi1 && !hemi2 && Math.abs(v1) > 90 && Math.abs(v2) <= 90) [v1, v2] = [v2, v1];
  return valid(v1, v2) ? { lat: v1, lng: v2, kind: 'decimal' } : null;
};

/** A coordinate typed in Search, or null */
export const parseCoordinate = (input: string): ParsedCoordinate | null => {
  const text = input.trim().replace(/\s+/g, ' ');
  if (!text || !/\d/.test(text)) return null;
  return parseUtm(text) ?? parseDecimal(text) ?? parseDms(text);
};
