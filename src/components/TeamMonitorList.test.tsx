import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TeamMonitorList } from './TeamMonitorList';
import type { TrackerState } from '../types/tracker';

vi.mock('../lib/supabaseClient', () => ({ supabase: {} }));
vi.mock('../lib/avatar', () => ({ avatarUrl: (p: string) => `https://cdn/${p}` }));

const now = Date.now();
const tracker = (id: string, msAgo: number, speed: number, battery: number): TrackerState => ({
  latestPacket: { user_id: id, lat: -7.45, lng: 110.44, speed, battery, timestamp: new Date(now - msAgo).toISOString(), status: 'active' },
  history: [],
  lastUpdate: now - msAgo,
  isOffline: false,
});

describe('TeamMonitorList', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
  });

  const trackers = {
    'RANGER-01': tracker('RANGER-01', 5_000, 1.5, 80),
    'CLIMBER-A': tracker('CLIMBER-A', 10 * 60_000, 0, 60),
    'CLIMBER-B': tracker('CLIMBER-B', 5_000, 0, 12),
  };
  const profileOf = (id: string) =>
    id === 'RANGER-01' ? ({ name: 'Rizky Ajie', avatarPath: 'u1/avatar-1.jpg' } as never) : null;

  it('lists members with who needs a look first, status, speed in km/h and battery', () => {
    render(<TeamMonitorList trackers={trackers} profileOf={profileOf} selectedId={null} onSelect={() => undefined} />);
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('2 need a look')).toBeTruthy();
    const rows = screen.getAllByRole('button').filter((b) => b.querySelector('.truncate'));
    expect(rows.map((r) => r.querySelector('.truncate')?.textContent)).toEqual(['CLIMBER-A', 'CLIMBER-B', 'Rizky Ajie']);
    expect(rows[0].textContent).toMatch(/Signal lost · 10 min ago/);
    expect(rows[1].textContent).toMatch(/12%/);
    expect(rows[2].textContent).toMatch(/Moving · 5\.4 km\/h/);
    expect(rows[2].querySelector('img')?.getAttribute('src')).toBe('https://cdn/u1/avatar-1.jpg');
  });

  it('selects a member and remembers when it is folded', () => {
    const onSelect = vi.fn();
    render(<TeamMonitorList trackers={trackers} profileOf={profileOf} selectedId={null} onSelect={onSelect} />);
    fireEvent.click(screen.getByText('Rizky Ajie'));
    expect(onSelect).toHaveBeenCalledWith('RANGER-01');
    fireEvent.click(screen.getByRole('button', { expanded: true }));
    expect(screen.queryByText('Rizky Ajie')).toBeNull();
    expect(localStorage.getItem('l360-team-list-collapsed')).toBe('1');
  });

  it('says nobody is sharing', () => {
    render(<TeamMonitorList trackers={{}} profileOf={() => null} selectedId={null} onSelect={() => undefined} />);
    expect(screen.getByText(/Nobody is sharing right now/)).toBeTruthy();
  });
});
