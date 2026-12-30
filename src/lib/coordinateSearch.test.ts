import { describe, it, expect } from 'vitest';
import { parseCoordinate, utmToLatLng } from './coordinateSearch';
import { toDMS, toUTM } from '../utils/surveyUtils';

const near = (p: { lat: number; lng: number } | null, lat: number, lng: number, tol = 1e-4) => {
  expect(p).not.toBeNull();
  expect(Math.abs(p!.lat - lat)).toBeLessThan(tol);
  expect(Math.abs(p!.lng - lng)).toBeLessThan(tol);
};

describe('parseCoordinate', () => {
  it('reads decimal degrees, lat first, with or without hemisphere letters', () => {
    near(parseCoordinate('-6.2088, 106.8456'), -6.2088, 106.8456);
    near(parseCoordinate('-6.2088 106.8456'), -6.2088, 106.8456);
    near(parseCoordinate('6.2088 S 106.8456 E'), -6.2088, 106.8456);
    near(parseCoordinate('S6.2088 E106.8456'), -6.2088, 106.8456);
    expect(parseCoordinate('-6.2088, 106.8456')?.kind).toBe('decimal');
  });

  it('swaps to lat, lng when the order is clear', () => {
    near(parseCoordinate('106.8456, -6.2088'), -6.2088, 106.8456); // 106 cannot be a latitude
    near(parseCoordinate('106.8456 E 6.2088 S'), -6.2088, 106.8456);
  });

  it('reads DMS and degrees with decimal minutes', () => {
    near(parseCoordinate(`6°12'31.7"S 106°50'44.2"E`), -6.208806, 106.845611);
    near(parseCoordinate('6 12 31.7 S 106 50 44.2 E'), -6.208806, 106.845611);
    near(parseCoordinate(`S 6°12'31.7" E 106°50'44.2"`), -6.208806, 106.845611);
    near(parseCoordinate(`6°12.528'S 106°50.736'E`), -6.2088, 106.8456);
    near(parseCoordinate(`6°12′31.7″S, 106°50′44.2″E`), -6.208806, 106.845611); // typographic marks
    expect(parseCoordinate(`6°12'31.7"S 106°50'44.2"E`)?.kind).toBe('dms');
  });

  it('reads back what the app shows (toDMS)', () => {
    for (const [lat, lng] of [[-7.4547, 110.4398], [3.5952, 98.6722], [-8.4095, 115.1889]]) {
      near(parseCoordinate(`${toDMS(lat, true)} ${toDMS(lng, false)}`), lat, lng, 1e-5);
    }
  });

  it('reads UTM in the app format and with MGRS bands', () => {
    // Monas, Jakarta: zone 48 south
    near(parseCoordinate('48S 702183 9317059'), -6.1754, 106.8272, 2e-4);
    near(parseCoordinate('48S 702183 mE 9317059 mN'), -6.1754, 106.8272, 2e-4);
    near(parseCoordinate('48 M 702183 9317059'), -6.1754, 106.8272, 2e-4); // band M = south
    near(parseCoordinate('48M 702183E 9317059N'), -6.1754, 106.8272, 2e-4);
    expect(parseCoordinate('48S 702183 9317059')?.kind).toBe('utm');
  });

  it('reads back what the app shows (toUTM), north and south', () => {
    for (const [lat, lng] of [[-6.1754, 106.8272], [-7.4547, 110.4398], [3.5952, 98.6722], [1.4927, 124.8413], [-2.5337, 140.718]]) {
      near(parseCoordinate(toUTM(lat, lng)), lat, lng, 2e-5);
    }
  });

  it('converts UTM exactly at the central meridian and equator', () => {
    const p = utmToLatLng(48, 500000, 0, false);
    expect(Math.abs(p.lat)).toBeLessThan(1e-9);
    expect(p.lng).toBeCloseTo(105, 9);
  });

  it('leaves place names and nonsense alone', () => {
    for (const q of ['Gunung Merbabu', 'Jl. Sudirman 12', '', '12', 'Pos 3 Wakpey', '95, 200', '48S 12 34', `6°75'0"S 106°0'0"E`]) {
      expect(parseCoordinate(q)).toBeNull();
    }
  });
});
