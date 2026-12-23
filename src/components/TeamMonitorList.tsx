import { useEffect, useMemo, useState } from "react";
import type { MapRef } from "react-map-gl/mapbox";
import { BatteryFull, BatteryLow, BatteryMedium, ChevronDown, ChevronUp, Maximize2, Users } from "lucide-react";
import type { TrackerState } from "../types/tracker";
import { avatarUrl } from "../lib/avatar";
import { trackerLabel, type TrackerProfile } from "../lib/trackerProfiles";
import {
  attentionRank,
  batteryLevel,
  LOW_BATTERY,
  packetTime,
  seenAgo,
  speedKmh,
  getInitials,
  STATUS_DOT,
  STATUS_LABEL,
  stringToColor,
  trackerStatus,
  type TrackerStatus,
} from "../lib/trackerStatus";

// Team Monitor: everyone sharing their position, next to the map. Who needs a look comes
// first (signal lost, signal late, low battery); a click flies to them and opens their card.

export const BatteryIcon = ({ level, size = 14 }: { level: number; size?: number }) =>
  level <= LOW_BATTERY ? <BatteryLow size={size} /> : level < 60 ? <BatteryMedium size={size} /> : <BatteryFull size={size} />;

const COLLAPSED_KEY = "l360-team-list-collapsed";
const readCollapsed = (fallback: boolean) => {
  try {
    const v = localStorage.getItem(COLLAPSED_KEY);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
};

interface Row {
  id: string;
  label: string;
  profile: TrackerProfile | null | undefined;
  status: TrackerStatus;
  seenAt: number;
  battery: number | null;
  speed: number;
  lng: number;
  lat: number;
}

export const TeamMonitorList = ({
  trackers,
  profileOf,
  selectedId,
  onSelect,
  mapRef,
}: {
  trackers: Record<string, TrackerState>;
  profileOf: (trackerId: string) => TrackerProfile | null | undefined;
  selectedId: string | null;
  onSelect: (trackerId: string) => void;
  mapRef?: React.RefObject<MapRef | null>;
}) => {
  const isPhone = typeof window !== "undefined" && window.innerWidth < 768;
  // Phones start folded (the map comes first); computers start open
  const [collapsed, setCollapsed] = useState(() => readCollapsed(isPhone));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const rows = useMemo<Row[]>(() => {
    const t = now;
    return Object.values(trackers)
      .map(({ latestPacket: p }) => {
        const profile = profileOf(p.user_id);
        return {
          id: p.user_id,
          label: trackerLabel(p.user_id, profile),
          profile,
          status: trackerStatus(p, t),
          seenAt: packetTime(p),
          battery: batteryLevel(p.battery),
          speed: speedKmh(p.speed),
          lng: p.lng,
          lat: p.lat,
        };
      })
      .sort((a, b) => attentionRank(a.status, a.battery) - attentionRank(b.status, b.battery) || a.label.localeCompare(b.label));
  }, [trackers, profileOf, now]);

  const attention = rows.filter((r) => attentionRank(r.status, r.battery) < 3).length;

  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      } catch {
        // Private mode: just not remembered
      }
      return !c;
    });

  const flyTo = (r: Row) => {
    onSelect(r.id);
    const map = mapRef?.current?.getMap();
    map?.flyTo({ center: [r.lng, r.lat], zoom: Math.max(map.getZoom(), 15), duration: 900, essential: true });
    if (isPhone) setCollapsed(true);
  };

  const showAll = () => {
    const map = mapRef?.current?.getMap();
    if (!map || rows.length === 0) return;
    if (rows.length === 1) {
      map.flyTo({ center: [rows[0].lng, rows[0].lat], zoom: Math.max(map.getZoom(), 14), duration: 900 });
      return;
    }
    const lngs = rows.map((r) => r.lng), lats = rows.map((r) => r.lat);
    map.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: isPhone ? { top: 120, bottom: 220, left: 40, right: 40 } : { top: 80, bottom: 80, left: 440, right: 380 }, maxZoom: 16, duration: 900 },
    );
  };

  return (
    <div
      // Phones: clear of the map buttons on the right
      className="fixed z-30 top-3 left-3 right-[4.75rem] md:left-auto md:top-4 md:right-20 md:w-72 rounded-2xl border border-sand-200 bg-white/95 backdrop-blur-md shadow-xl text-ink overflow-hidden"
      role="region"
      aria-label="Team members"
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <button onClick={toggle} className="cursor-pointer flex-1 min-w-0 flex items-center gap-2 text-left" aria-expanded={!collapsed}>
          <Users size={15} className="shrink-0 text-forest-700" />
          <span className="text-sm font-bold">Team</span>
          <span className="text-xs text-sand-500">{rows.length}</span>
          {attention > 0 && (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-brick-50 text-brick-600 border border-brick-200" title="Signal lost or late, or low battery">
              {attention} need{attention === 1 ? "s" : ""} a look
            </span>
          )}
          {collapsed ? <ChevronDown size={14} className="ml-auto text-sand-500" /> : <ChevronUp size={14} className="ml-auto text-sand-500" />}
        </button>
        <button
          onClick={showAll}
          disabled={rows.length === 0}
          className="cursor-pointer shrink-0 p-1.5 rounded-lg hover:bg-sand-100 text-sand-600 disabled:opacity-40"
          title="Show everyone on the map"
          aria-label="Show everyone on the map"
        >
          <Maximize2 size={14} />
        </button>
      </div>

      {!collapsed && (
        <div className="max-h-[45vh] md:max-h-[60vh] overflow-y-auto border-t border-sand-100">
          {rows.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-sand-500">
              Nobody is sharing right now. Members share their position from the Landscape 360 Mobile App.
            </p>
          ) : (
            rows.map((r) => {
              const lowBattery = r.battery !== null && r.battery <= LOW_BATTERY;
              return (
                <button
                  key={r.id}
                  onClick={() => flyTo(r)}
                  aria-current={selectedId === r.id}
                  className={`cursor-pointer w-full flex items-center gap-2.5 px-3 py-2 text-left border-b border-sand-50 last:border-b-0 transition-colors ${
                    selectedId === r.id ? "bg-forest-50" : "hover:bg-sand-50"
                  }`}
                >
                  <span className="relative shrink-0">
                    {r.profile?.avatarPath ? (
                      <img src={avatarUrl(r.profile.avatarPath)} alt="" className={`w-9 h-9 rounded-full object-cover ${r.status === "lost" ? "grayscale opacity-70" : ""}`} />
                    ) : (
                      <span
                        className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-bold"
                        style={{ backgroundColor: r.status === "lost" ? "#9ca3af" : stringToColor(r.id) }}
                      >
                        {getInitials(r.label)}
                      </span>
                    )}
                    <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${STATUS_DOT[r.status]}`} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] font-bold truncate">{r.label}</span>
                    <span className="block text-[11px] text-sand-600 truncate">
                      <span className={r.status === "lost" ? "text-brick-600 font-bold" : r.status === "late" ? "text-ember-600 font-bold" : ""}>
                        {STATUS_LABEL[r.status]}
                      </span>
                      {r.status === "moving" && ` · ${r.speed.toFixed(1)} km/h`}
                      {" · "}
                      {seenAgo(r.seenAt, now)}
                    </span>
                  </span>
                  {r.battery !== null && (
                    <span
                      className={`shrink-0 flex items-center gap-0.5 text-[11px] font-bold ${lowBattery ? "text-brick-600" : "text-sand-600"}`}
                      title={lowBattery ? "Low battery" : "Phone battery"}
                    >
                      <BatteryIcon level={r.battery} size={13} />
                      {r.battery}%
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
