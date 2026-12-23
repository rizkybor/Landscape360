import { describe, it, expect } from 'vitest';
import { attentionRank, batteryLevel, fixClock, getInitials, seenAgo, speedKmh, trackerStatus } from './trackerStatus';

const at = (msAgo: number, speed = 0, now = 1_800_000_000_000) => ({ p: { timestamp: new Date(now - msAgo).toISOString(), speed }, now });

describe('trackerStatus', () => {
  it('reads speed as m/s: a slow walk is moving, not stationary', () => {
    const walk = at(5_000, 0.8); // 0.8 m/s ≈ 2.9 km/h, used to count as idle
    expect(trackerStatus(walk.p, walk.now)).toBe('moving');
    const rest = at(5_000, 0.1);
    expect(trackerStatus(rest.p, rest.now)).toBe('idle');
    expect(speedKmh(1.4)).toBeCloseTo(5.04);
    expect(speedKmh(undefined)).toBe(0);
  });

  it('marks a late signal after 2 minutes and a lost one after 5', () => {
    const late = at(3 * 60_000, 2);
    expect(trackerStatus(late.p, late.now)).toBe('late');
    const lost = at(6 * 60_000, 2);
    expect(trackerStatus(lost.p, lost.now)).toBe('lost');
  });

  it('puts lost, then late, then low battery first', () => {
    expect(attentionRank('lost', 90)).toBe(0);
    expect(attentionRank('late', 90)).toBe(1);
    expect(attentionRank('moving', 15)).toBe(2);
    expect(attentionRank('idle', 80)).toBe(3);
    expect(attentionRank('idle', null)).toBe(3);
  });

  it('says how long ago, and clamps batteries', () => {
    const now = 1_000_000;
    expect(seenAgo(now - 3_000, now)).toBe('just now');
    expect(seenAgo(now - 42_000, now)).toBe('42 s ago');
    expect(seenAgo(now - 7 * 60_000, now)).toBe('7 min ago');
    expect(seenAgo(now - 3 * 3_600_000, now)).toBe('3 h ago');
    expect(batteryLevel(104)).toBe(100);
    expect(batteryLevel('x')).toBeNull();
    expect(getInitials('Rizky Ajie Kurniawan')).toBe('RA');
  });

  it('gives the clock with a time-zone name', () => {
    const { clock, zone } = fixClock(Date.UTC(2026, 11, 23, 12, 30, 5));
    expect(clock).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(zone.length).toBeGreaterThan(0);
  });
});
