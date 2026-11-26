import { useEffect, useState } from 'react';
import { supabase } from './supabaseClient';

// Team Monitor: the account behind a live tracker. Packets name a member by the email before
// the @ in capitals (TrackerService / the mobile app), so the monitor asks the server for the
// profile (monitor_tracker_profiles, 20261127000034, monitors and admins only).

export interface TrackerProfile {
  trackerId: string;
  userId: string;
  name: string | null;
  email: string | null;
  organization: string | null;
  phone: string | null;
  plan: string | null;
  role: string | null;
  /** Accounts whose email name is this tracker id; the one that logged last is shown */
  matches: number;
  /** Profile photo in the avatars bucket (src/lib/avatar.ts) */
  avatarPath: string | null;
}

type Row = Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

export const fetchTrackerProfiles = async (trackerIds: string[]): Promise<TrackerProfile[]> => {
  if (trackerIds.length === 0) return [];
  const { data, error } = await supabase.rpc('monitor_tracker_profiles', { p_trackers: trackerIds });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map((r) => ({
    trackerId: String(r.tracker_id ?? '').toUpperCase(),
    userId: r.user_id as string,
    name: text(r.name),
    email: text(r.email),
    organization: text(r.organization),
    phone: text(r.phone),
    plan: text(r.plan),
    role: text(r.role),
    matches: Number(r.matches ?? 1),
    avatarPath: text(r.avatar_path),
  }));
};

/** The name to show for a tracker: the account's name, else the tracker id */
export const trackerLabel = (trackerId: string, profile: TrackerProfile | null | undefined) =>
  profile?.name ?? trackerId;

export const roleLabel = (role: string | null) => (role === 'monitor360' ? 'Monitor' : 'Member');

// Asked once per tracker id for the page's life (null: no account found or not allowed)
const cache = new Map<string, TrackerProfile | null>();
const inFlight = new Set<string>();
const listeners = new Set<() => void>();
const BATCH = 200;

const load = async (ids: string[]) => {
  ids.forEach((id) => inFlight.add(id));
  try {
    for (let i = 0; i < ids.length; i += BATCH) {
      const part = ids.slice(i, i + BATCH);
      const found = await fetchTrackerProfiles(part);
      const byId = new Map(found.map((p) => [p.trackerId, p]));
      for (const id of part) cache.set(id, byId.get(id) ?? null);
    }
  } catch {
    // Not set up yet, not a monitor, or offline: show the tracker ids
    ids.forEach((id) => cache.set(id, null));
  } finally {
    ids.forEach((id) => inFlight.delete(id));
    listeners.forEach((l) => l());
  }
};

/** Profiles of these trackers (by upper-case tracker id), fetched as they appear */
export const useTrackerProfiles = (trackerIds: string[]): Map<string, TrackerProfile | null> => {
  const [, setVersion] = useState(0);
  const key = [...new Set(trackerIds.map((id) => id.toUpperCase()))].sort().join('|');

  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    listeners.add(bump);
    return () => {
      listeners.delete(bump);
    };
  }, []);

  useEffect(() => {
    const missing = key ? key.split('|').filter((id) => !cache.has(id) && !inFlight.has(id)) : [];
    if (missing.length) void load(missing);
  }, [key]);

  return cache;
};

/** For tests: forget what was fetched */
export const clearTrackerProfiles = () => {
  cache.clear();
  inFlight.clear();
};
