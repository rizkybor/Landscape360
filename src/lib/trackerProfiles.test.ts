import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { clearTrackerProfiles, fetchTrackerProfiles, trackerLabel, useTrackerProfiles } from './trackerProfiles';

const rpc = vi.fn();
vi.mock('./supabaseClient', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));

const row = {
  tracker_id: '2431500673',
  user_id: 'u2',
  name: 'Rizky Ajie Kurniawan',
  email: '2431500673@student.ubl.ac.id',
  organization: 'Makopala UBL',
  phone: '0812 3456 7890',
  plan: 'Pro',
  role: 'pengguna360',
  matches: 1,
  avatar_path: 'u2/avatar-1.jpg',
};

describe('trackerProfiles', () => {
  beforeEach(() => {
    rpc.mockReset();
    clearTrackerProfiles();
  });

  it('maps the rows and asks for the given tracker ids', async () => {
    rpc.mockResolvedValue({ data: [{ ...row, organization: ' ', phone: null }], error: null });
    const [p] = await fetchTrackerProfiles(['2431500673']);
    expect(rpc).toHaveBeenCalledWith('monitor_tracker_profiles', { p_trackers: ['2431500673'] });
    expect(p).toMatchObject({ trackerId: '2431500673', name: 'Rizky Ajie Kurniawan', organization: null, phone: null, plan: 'Pro', matches: 1, avatarPath: 'u2/avatar-1.jpg' });
    expect(await fetchTrackerProfiles([])).toEqual([]);
  });

  it('labels a tracker by its account name, else its id', () => {
    expect(trackerLabel('SARI', null)).toBe('SARI');
    expect(trackerLabel('SARI', { name: null } as never)).toBe('SARI');
    expect(trackerLabel('SARI', { name: 'Sari W.' } as never)).toBe('Sari W.');
  });

  it('fetches each tracker once, in upper case, and remembers ones without an account', async () => {
    rpc.mockResolvedValue({ data: [row], error: null });
    const { result, rerender } = renderHook(({ ids }) => useTrackerProfiles(ids), {
      initialProps: { ids: ['2431500673', 'ranger-01'] },
    });
    await waitFor(() => expect(result.current.get('2431500673')?.name).toBe('Rizky Ajie Kurniawan'));
    expect(result.current.get('RANGER-01')).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][1]).toEqual({ p_trackers: ['2431500673', 'RANGER-01'] });

    // Same trackers moving again: no new request
    rerender({ ids: ['RANGER-01', '2431500673'] });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('shows the tracker ids when the server refuses (not a monitor)', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Only monitors can see tracker profiles' } });
    const { result } = renderHook(() => useTrackerProfiles(['SARI']));
    await waitFor(() => expect(result.current.has('SARI')).toBe(true));
    expect(result.current.get('SARI')).toBeNull();
  });
});
