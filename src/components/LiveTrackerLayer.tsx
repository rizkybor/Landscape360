import { useEffect, useState, useRef, useMemo, memo } from 'react';
import { useShallow } from "zustand/react/shallow";
import { Marker, Popup, Source, Layer } from 'react-map-gl/mapbox';
import type { MapRef } from 'react-map-gl/mapbox';
import { useTrackerStore } from '../store/useTrackerStore';
import { useTrackerService } from '../services/TrackerService';
import { TRACKER_CONFIG } from '../types/tracker';
import type { TrackerPacket } from '../types/tracker';
import { Signal, WifiOff, MapPin, Mountain, Mail, Phone, Building2, MessageCircle } from 'lucide-react';
import type { LineLayer } from 'mapbox-gl';
import { X } from 'lucide-react';
import { TrackerHistoryViewer } from './TrackerHistoryViewer';
import { roleLabel, trackerLabel, useTrackerProfiles, type TrackerProfile } from '../lib/trackerProfiles';
import { whatsappUrl } from '../lib/profileContact';
import { avatarUrl } from '../lib/avatar';
import { batteryLevel, fixClock, getInitials, LOW_BATTERY, packetTime, seenAgo, speedKmh, STATUS_DOT, STATUS_LABEL, stringToColor, trackerStatus } from '../lib/trackerStatus';
import { BatteryIcon, TeamMonitorList } from './TeamMonitorList';

const toDMS = (deg: number, isLat: boolean): string => {
    const absolute = Math.abs(deg);
    const degrees = Math.floor(absolute);
    const minutesNotTruncated = (absolute - degrees) * 60;
    const minutes = Math.floor(minutesNotTruncated);
    const seconds = ((minutesNotTruncated - minutes) * 60).toFixed(1);
    
    const dir = isLat 
        ? (deg >= 0 ? "N" : "S") 
        : (deg >= 0 ? "E" : "W");
        
    return `${degrees}° ${minutes}' ${seconds}" ${dir}`;
};

// --- HELPER: Interpolated Marker for Smooth Movement ---
const InterpolatedMarker = memo(({ packet, profile, onClick }: { packet: TrackerPacket; profile: TrackerProfile | null | undefined; onClick: () => void }) => {
  const [position, setPosition] = useState({ lat: packet.lat, lng: packet.lng });
  const [isHovered, setIsHovered] = useState(false); // State for hover visibility
  const [, setTick] = useState(0); // Force re-render for offline status check
  const requestRef = useRef<number>(0);
  const startTimeRef = useRef<number>(0);
  const startPosRef = useRef({ lat: packet.lat, lng: packet.lng });
  const targetPosRef = useRef({ lat: packet.lat, lng: packet.lng });

  // Force re-render periodically to update 'isOffline' status
  useEffect(() => {
    const interval = setInterval(() => {
      setTick(t => t + 1);
    }, 5000); // Check every 5 seconds
    return () => clearInterval(interval);
  }, []);

  // Update target when packet changes
  useEffect(() => {
    startPosRef.current = position;
    targetPosRef.current = { lat: packet.lat, lng: packet.lng };
    startTimeRef.current = performance.now();
    
    const animate = (time: number) => {
      if (!startTimeRef.current) startTimeRef.current = time;
      const elapsed = time - startTimeRef.current;
      // Glide to the new position in at most 1 s, then stop. Stretching it over the whole
      // update interval kept every marker re-rendering every frame, nonstop.
      const duration = Math.min(TRACKER_CONFIG.UPDATE_INTERVAL_MS, 1000);
      
      const progress = Math.min(elapsed / duration, 1);
      const ease = progress; // Linear or ease-out (t * (2 - t))

      const newLat = startPosRef.current.lat + (targetPosRef.current.lat - startPosRef.current.lat) * ease;
      const newLng = startPosRef.current.lng + (targetPosRef.current.lng - startPosRef.current.lng) * ease;

      setPosition({ lat: newLat, lng: newLng });

      if (progress < 1) {
        requestRef.current = requestAnimationFrame(animate);
      }
    };

    requestRef.current = requestAnimationFrame(animate);

    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [packet.lat, packet.lng]);

  // Determine status: Online, Idle (Stationary), Offline
  // 1. Offline: No update for > 5 minutes (Truly offline)
  // Optimization: Pre-calculate date object to avoid double instantiation
  // Fix: packet.timestamp can be undefined in simulation sometimes? Ensure it exists.
  // Optimization: Use ref for current time to avoid re-render loop, but we need re-render for status update.
  // 'setTick' handles the re-render trigger every 5s.
  
  // One status for the marker, the popup and the member list (src/lib/trackerStatus.ts):
  // lost after 5 min without a packet, stationary below ~1 km/h (speed comes in m/s)
  const status = trackerStatus(packet);
  const isOffline = status === 'lost';
  const isIdle = status === 'idle' || status === 'late';
  
  // Unique Identity Color
  // Optimization: Memoize color and initials to prevent re-calculation on every render
  const userColor = useMemo(() => stringToColor(packet.user_id), [packet.user_id]);
  const label = trackerLabel(packet.user_id, profile);
  const userInitials = useMemo(() => getInitials(label), [label]);

  // Styling based on User Request
  // Online: Green Dot, Pulse
  // Idle: Amber Dot, Dashed Border
  // Offline: Red Dot, Gray Bg, WifiOff Icon

  let markerBg = userColor;
  let dotColor = '#22c55e'; // Green (Online)
  
  if (isOffline) {
      markerBg = '#6b7280'; // Gray
      dotColor = '#ef4444'; // Red
  } else if (isIdle) {
      markerBg = userColor; // Keep user color
      dotColor = '#f59e0b'; // Amber
  }

  return (
    <Marker
      longitude={position.lng}
      latitude={position.lat}
      anchor="center"
      onClick={(e: any) => {
        e.originalEvent.stopPropagation();
        onClick();
      }}
      style={{ cursor: 'pointer', zIndex: isHovered ? 50 : 10 }} // Elevate z-index on hover
    >
      <div 
        className="relative group transition-transform duration-300 hover:scale-110"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        {/* Status Ring (Online Pulse) */}
        {!isOffline && !isIdle && (
             <div 
               className="absolute -inset-3 rounded-full opacity-30 animate-ping"
               style={{ backgroundColor: markerBg }} 
             />
        )}
        
        {/* Idle Ring (Static Dashed Amber) */}
        {isIdle && (
             <div 
               className="absolute -inset-1 rounded-full border-2 border-dashed border-gold-500 opacity-80"
             />
        )}

        {/* Main Marker Body */}
        <div 
          className={`w-10 h-10 rounded-full shadow-xl border-[3px] flex items-center justify-center text-white font-bold backdrop-blur-sm transition-colors duration-300 ${isOffline ? 'border-sand-300' : 'border-white'}`}
          style={{ backgroundColor: markerBg }}
        >
          {isOffline ? (
            <WifiOff size={18} />
          ) : profile?.avatarPath ? (
            <img src={avatarUrl(profile.avatarPath)} alt="" className="w-full h-full rounded-full object-cover" />
          ) : (
            <span className="text-xs tracking-tighter drop-shadow-md">{userInitials}</span>
          )}
        </div>

        {/* Status Dot Indicator (Bottom Right) */}
        <div className="absolute -bottom-1 -right-1 bg-white rounded-full p-0.5 shadow-md z-10">
           <div 
             className={`w-3 h-3 rounded-full border-2 border-white`}
             style={{ backgroundColor: dotColor }}
           />
        </div>

        {/* Hover Label */}
        {isHovered && (
            <div className="absolute -top-12 left-1/2 -translate-x-1/2 bg-sand-900 text-white text-xs font-bold px-3 py-1.5 rounded-lg shadow-xl whitespace-nowrap z-50 border border-sand-700 animate-in fade-in zoom-in-95 duration-200">
              {label}
              <div className="text-[9px] font-normal text-sand-400 mt-0.5 uppercase tracking-wide">
                  {profile?.name && <span className="font-mono normal-case">{packet.user_id} · </span>}
                  {STATUS_LABEL[status]} · {seenAgo(packetTime(packet))}
              </div>
              {/* Tooltip Arrow */}
              <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-sand-900 rotate-45 border-b border-r border-sand-700"></div>
            </div>
        )}
      </div>
    </Marker>
  );
});

// Runs the realtime tracker connection; mounted once even when several maps are shown
const TrackerServiceHost = () => {
  useTrackerService();
  return null;
};

export const LiveTrackerLayer = ({
  mapRef,
  runService = true,
}: {
  mapRef?: React.RefObject<MapRef | null>;
  runService?: boolean;
}) => {
  const { trackers, selectedTrackerId, selectTracker, isLiveTrackingEnabled, viewingSession, isSessionVisible } = useTrackerStore(
    useShallow((s) => ({ trackers: s.trackers, selectedTrackerId: s.selectedTrackerId, selectTracker: s.selectTracker, isLiveTrackingEnabled: s.isLiveTrackingEnabled, viewingSession: s.viewingSession, isSessionVisible: s.isSessionVisible })),
  );
  const [terrainElevation, setTerrainElevation] = useState<number | null>(null);
  
  useEffect(() => {
    console.log("LiveTrackerLayer Mounted. Trackers count:", Object.keys(trackers).length);
  }, [trackers]);

  // Initialize Service (Start Simulation/Connection)

  // Update elevation when selected tracker moves
  useEffect(() => {
    // Safety check for mapRef
    if (!mapRef || !mapRef.current) return;

    const map = mapRef.current.getMap();
    
    // Ensure map and tracker exist
    if (selectedTrackerId && trackers[selectedTrackerId] && map) {
        const { lat, lng } = trackers[selectedTrackerId].latestPacket;
        
        // Use type assertion to avoid TS errors if queryTerrainElevation is missing in types
        // queryTerrainElevation returns number | null. It might be undefined if map style has no terrain.
        const rawElev = (map as any).queryTerrainElevation ? (map as any).queryTerrainElevation({ lng, lat }) : null;
        
        if (rawElev !== null && rawElev !== undefined) {
             const terrain = map.getTerrain();
             const exaggeration = (terrain && typeof terrain.exaggeration === 'number') ? terrain.exaggeration : 1;
             // Protect against division by zero (unlikely but safe)
             const validExaggeration = exaggeration === 0 ? 1 : exaggeration;
             setTerrainElevation(rawElev / validExaggeration);
        } else {
             setTerrainElevation(null);
        }
    } else {
        setTerrainElevation(null);
    }
  }, [selectedTrackerId, trackers, mapRef]);

  // Generate GeoJSON for Trails (History)
  const trailsGeoJSON = useMemo(() => {
    if (!isLiveTrackingEnabled) return null;
    
    const activeTrackers = Object.values(trackers);
    
    return {
      type: 'FeatureCollection',
      features: activeTrackers.map(t => ({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: t.history.map(h => [h.lng, h.lat])
        },
        properties: {
          user_id: t.latestPacket.user_id,
          // Use unique user color if selected, otherwise standard gray
          color: t.latestPacket.user_id === selectedTrackerId ? stringToColor(t.latestPacket.user_id) : '#94a3b8',
          opacity: t.latestPacket.user_id === selectedTrackerId ? 1 : 0.4
        }
      }))
    };
  }, [trackers, selectedTrackerId, isLiveTrackingEnabled]);

  // Generate GeoJSON for Viewing Session (Recalled History)
  const sessionGeoJSON = useMemo(() => {
    if (!viewingSession || viewingSession.length < 2) return null;

    const start = viewingSession[0];
    const end = viewingSession[viewingSession.length - 1];

    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: viewingSession.map(p => [p.lng, p.lat])
          },
          properties: {
            user_id: viewingSession[0]?.user_id || 'session',
            kind: 'path',
            color: '#3b82f6',
            opacity: 0.8
          }
        },
        {
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [start.lng, start.lat]
          },
          properties: {
            kind: 'start'
          }
        },
        {
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [end.lng, end.lat]
          },
          properties: {
            kind: 'end'
          }
        }
      ]
    };
  }, [viewingSession]);

  // The account behind each tracker (name, email, organization, phone, plan); a hook, so it
  // stays above the early return below
  const profiles = useTrackerProfiles(isLiveTrackingEnabled ? Object.keys(trackers) : []);
  // "seen 3 min ago" in the popup keeps counting without new packets
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!selectedTrackerId) return;
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, [selectedTrackerId]);

  if (!isLiveTrackingEnabled && !viewingSession) return null;

  const activeTrackers = Object.values(trackers);
  const selectedTracker = selectedTrackerId ? trackers[selectedTrackerId] : null;
  const profileOf = (trackerId: string) => profiles.get(trackerId.toUpperCase());
  const selectedProfile = selectedTracker ? profileOf(selectedTracker.latestPacket.user_id) : null;
  const selectedWhatsapp = selectedProfile?.phone ? whatsappUrl(selectedProfile.phone) : null;
  const selectedStatus = selectedTracker ? trackerStatus(selectedTracker.latestPacket, now) : 'idle';
  const selectedBattery = selectedTracker ? batteryLevel(selectedTracker.latestPacket.battery) : null;
  const selectedClock = selectedTracker ? fixClock(packetTime(selectedTracker.latestPacket)) : { clock: '', zone: '' };

  const sessionLayerStyle: LineLayer = {
    id: 'tracker-session-line',
    source: 'tracker-session-source',
    type: 'line',
    paint: {
      'line-color': '#3b82f6',
      'line-width': 4,
      'line-opacity': 0.8,
    },
    layout: {
      'line-cap': 'round',
      'line-join': 'round'
    }
  };

  const trailLayerStyle: LineLayer = {
    id: 'tracker-trails',
    source: 'tracker-trails-source', // Added source to satisfy type
    type: 'line',
    paint: {
      'line-color': ['get', 'color'],
      'line-width': ['case', ['==', ['get', 'user_id'], selectedTrackerId || ''], 4, 2],
      'line-opacity': ['get', 'opacity'],
      'line-dasharray': [2, 1]
    },
    layout: {
      'line-cap': 'round',
      'line-join': 'round'
    }
  };

  return (
    <>
      {runService && <TrackerServiceHost />}

      {/* History Viewer Button & Panel (once, on the primary map) */}
      {runService && <TrackerHistoryViewer />}

      {/* 0. Viewing Session Layer (Recalled) */}
      {sessionGeoJSON && (
        <Source id="tracker-session-source" type="geojson" data={sessionGeoJSON as any}>
            <Layer 
                {...sessionLayerStyle} 
                paint={{
                    ...sessionLayerStyle.paint,
                    'line-opacity': isSessionVisible ? 0.8 : 0
                }}
            />
            {/* Start Point */}
            <Layer
                id="session-start-point"
                type="circle"
                paint={{
                    'circle-radius': 6,
                    'circle-color': '#22c55e', // Green
                    'circle-stroke-width': 2,
                    'circle-stroke-color': '#fff',
                    'circle-opacity': isSessionVisible ? 1 : 0,
                    'circle-stroke-opacity': isSessionVisible ? 1 : 0
                }}
                filter={['==', ['get', 'kind'], 'start']}
            />
            {/* End Point */}
             <Layer
                id="session-end-point"
                type="circle"
                paint={{
                    'circle-radius': 6,
                    'circle-color': '#ef4444', // Red
                    'circle-stroke-width': 2,
                    'circle-stroke-color': '#fff',
                    'circle-opacity': isSessionVisible ? 1 : 0,
                    'circle-stroke-opacity': isSessionVisible ? 1 : 0
                }}
                filter={['==', ['get', 'kind'], 'end']}
            />
        </Source>
      )}

      {/* 1. Trails Layer */}
      {trailsGeoJSON && (
        <Source id="tracker-trails-source" type="geojson" data={trailsGeoJSON as any}>
          <Layer {...trailLayerStyle} />
        </Source>
      )}

      {/* Everyone sharing, next to the map (once, not in each split-screen map) */}
      {isLiveTrackingEnabled && runService && (
        <TeamMonitorList
          trackers={trackers}
          profileOf={profileOf}
          selectedId={selectedTrackerId}
          onSelect={selectTracker}
          mapRef={mapRef}
        />
      )}

      {/* 2. Realtime Markers */}
      {activeTrackers.map((tracker) => (
        <InterpolatedMarker 
          key={tracker.latestPacket.user_id}
          packet={tracker.latestPacket}
          profile={profileOf(tracker.latestPacket.user_id)}
          onClick={() => selectTracker(tracker.latestPacket.user_id)}
        />
      ))}

      {/* 3. Popup for Selected Tracker */}
      {selectedTracker && (
        <Popup
          longitude={selectedTracker.latestPacket.lng}
          latitude={selectedTracker.latestPacket.lat}
          // No fixed side: with the profile it is taller, so Mapbox puts it where it fits
          offset={25}
          onClose={() => selectTracker(null)}
          closeButton={false}
          closeOnClick={false}
          className="z-50 tracker-popup"
          maxWidth="300px"
        >
          {/* Glassmorphism Container */}
          <div className="p-0 w-[260px] sm:w-[280px] overflow-hidden rounded-2xl bg-white/90 backdrop-blur-md shadow-2xl border border-white/40">
            <div className="p-4 relative">
                
                {/* Close Button (Absolute Top-Right) */}
                <button 
                    onClick={() => selectTracker(null)}
                    className="absolute top-3 right-3 text-sand-400 hover:text-sand-600 p-1 rounded-full hover:bg-white/90 transition-colors z-10"
                    title="Close"
                >
                    <X size={16} />
                </button>

                {/* Header Section */}
                <div className="flex items-start gap-3 mb-4">
                    {/* Avatar Badge */}
                    {selectedProfile?.avatarPath ? (
                        <img
                            src={avatarUrl(selectedProfile.avatarPath)}
                            alt=""
                            className="w-12 h-12 rounded-full object-cover shadow-lg ring-2 ring-white shrink-0 bg-sand-100"
                        />
                    ) : (
                    <div 
                        className="w-12 h-12 rounded-full flex items-center justify-center text-white text-lg font-bold shadow-lg ring-2 ring-white shrink-0" 
                        style={{ backgroundColor: '#ec4899' }} // Fixed Pink/Magenta as per request
                    >
                        {getInitials(trackerLabel(selectedTracker.latestPacket.user_id, selectedProfile))}
                    </div>
                    )}
                    
                    {/* Title & Status */}
                    <div className="flex flex-col min-w-0 pt-0.5">
                        {selectedProfile?.name ? (
                            <>
                                <h3 className="font-bold text-sand-800 text-lg leading-tight line-clamp-2 break-words pr-6" title={selectedProfile.name}>
                                    {selectedProfile.name}
                                </h3>
                                <span className="font-mono text-[11px] text-sand-500 truncate pr-6">{selectedTracker.latestPacket.user_id}</span>
                            </>
                        ) : (
                            <h3 className="font-bold text-sand-800 text-lg leading-tight truncate pr-6 uppercase tracking-wide">
                                {selectedTracker.latestPacket.user_id}
                            </h3>
                        )}
                        <div className="flex items-center gap-1.5 mt-1">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${STATUS_DOT[selectedStatus]}`}></span>
                            <span className="text-[10px] font-bold text-sand-500 uppercase tracking-widest">
                                {STATUS_LABEL[selectedStatus]}
                            </span>
                            <span className="text-[10px] text-sand-400">· {seenAgo(packetTime(selectedTracker.latestPacket), now)}</span>
                        </div>
                    </div>
                </div>
                
                {/* Profile of the account (monitors only; nothing while it loads or when none is found) */}
                {selectedProfile && (
                    <div className="mb-4 space-y-1.5 text-xs text-sand-700" data-testid="tracker-profile">
                        <div className="flex flex-wrap items-center gap-1.5">
                            {selectedProfile.plan && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gold-50 text-gold-700 border border-gold-200">
                                    {selectedProfile.plan}
                                </span>
                            )}
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-forest-50 text-forest-700 border border-forest-200">
                                {roleLabel(selectedProfile.role)}
                            </span>
                        </div>
                        {selectedProfile.organization && (
                            <p className="flex items-center gap-1.5 min-w-0">
                                <Building2 size={13} className="shrink-0 text-sand-400" />
                                <span className="truncate">{selectedProfile.organization}</span>
                            </p>
                        )}
                        {selectedProfile.email && (
                            <a href={`mailto:${selectedProfile.email}`} className="flex items-center gap-1.5 min-w-0 hover:text-forest-700">
                                <Mail size={13} className="shrink-0 text-sand-400" />
                                <span className="truncate">{selectedProfile.email}</span>
                            </a>
                        )}
                        {selectedProfile.phone && (
                            <div className="flex items-center gap-1.5 min-w-0">
                                <Phone size={13} className="shrink-0 text-sand-400" />
                                <a href={`tel:${selectedProfile.phone.replace(/[^\d+]/g, '')}`} className="truncate hover:text-forest-700">
                                    {selectedProfile.phone}
                                </a>
                                {selectedWhatsapp && (
                                    <a
                                        href={selectedWhatsapp}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="ml-auto shrink-0 flex items-center gap-1 text-[10px] font-bold text-forest-700 hover:underline"
                                    >
                                        <MessageCircle size={12} /> WhatsApp
                                    </a>
                                )}
                            </div>
                        )}
                        {selectedProfile.matches > 1 && (
                            <p className="text-[10px] text-gold-700">
                                {selectedProfile.matches} accounts use this email name; showing the one that shared last.
                            </p>
                        )}
                    </div>
                )}

                {/* Coordinates Card (Translucent Inner Panel) */}
                <div className="bg-sand-100/50 p-3 rounded-xl border border-sand-200/50 mb-4 backdrop-blur-sm">
                    <div className="flex items-center gap-2 text-[10px] font-bold text-sand-400 uppercase tracking-wider mb-1.5">
                        <MapPin size={12} /> COORDINATES
                    </div>
                    <div className="font-mono text-sm font-semibold text-sand-700 leading-relaxed tracking-tight">
                        <div>{toDMS(selectedTracker.latestPacket.lat, true)}</div>
                        <div>{toDMS(selectedTracker.latestPacket.lng, false)}</div>
                    </div>
                </div>

                {/* Metrics Row */}
                <div className="grid grid-cols-2 gap-4 mb-4 px-1">
                    {/* Elevation */}
                    <div className="flex flex-col">
                        <span className="flex items-center gap-1.5 text-[10px] font-bold text-sand-400 uppercase tracking-wider mb-1">
                            <Mountain size={14} className="text-sand-400"/> ELEVATION
                        </span>
                        <div className="flex items-baseline gap-1">
                            <span className="font-bold text-sand-800 text-xl">
                                {terrainElevation !== null ? terrainElevation.toFixed(0) : (selectedTracker.latestPacket.alt?.toFixed(0) || '-')}
                            </span>
                            <span className="text-xs font-medium text-sand-500 lowercase">mdpl</span>
                        </div>
                    </div>
                    
                    {/* Speed */}
                    <div className="flex flex-col">
                        <span className="flex items-center gap-1.5 text-[10px] font-bold text-sand-400 uppercase tracking-wider mb-1">
                            <Signal size={14} className="text-sand-400"/> SPEED
                        </span>
                        <div className="flex items-baseline gap-1">
                            <span className="font-bold text-sand-800 text-xl">
                                {speedKmh(selectedTracker.latestPacket.speed).toFixed(1)}
                            </span>
                            <span className="text-xs font-medium text-sand-500 lowercase">km/h</span>
                        </div>
                    </div>
                </div>

                {/* Footer */}
                <div className="border-t border-sand-200/60 pt-3 flex justify-between items-end">
                    <div className="flex flex-col gap-1">
                      {selectedBattery !== null && (
                        <span className={`flex items-center gap-1 text-xs font-bold ${selectedBattery <= LOW_BATTERY ? 'text-brick-600' : 'text-sand-700'}`} title="Phone battery">
                          <BatteryIcon level={selectedBattery} /> {selectedBattery}%
                        </span>
                      )}
                      <span className="text-[10px] text-sand-400 font-medium">Last update</span>
                    </div>
                    <div className="text-right flex flex-col items-end">
                      <span className="text-sand-700 font-bold text-xs font-mono">
                        {selectedClock.clock} {selectedClock.zone}
                      </span>
                      <span className="text-[10px] text-sand-400 font-medium mt-0.5">
                        {new Date(selectedTracker.latestPacket.timestamp).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                      </span>
                    </div>
                </div>
            </div>
          </div>
        </Popup>
      )}
    </>
  );
};
