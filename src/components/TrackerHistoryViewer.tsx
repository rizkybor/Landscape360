import { useState, useEffect, useCallback, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { supabase } from "../lib/supabaseClient";
import { useSurveyStore } from "../store/useSurveyStore";
import { useTrackerStore } from "../store/useTrackerStore";
import { speedKmh } from "../lib/trackerStatus";
import {
  X,
  History,
  RefreshCw,
  Trash2,
  FileDown,
  Calendar,
  Map as MapIcon,
  List,
  Eye,
  EyeOff
} from "lucide-react";

interface TrackerLog {
  id: string;
  user_id: string;
  lat: number;
  lng: number;
  elevation: number;
  speed: number;
  timestamp: string;
  profiles?: { email: string } | null;
}

interface ActivitySummary {
  session_id: string;
  user_id: string;
  started_at: string;
  ended_at: string | null;
  distance_m: number;
  point_count: number;
  last_point_at: string | null;
  email?: string;
}

const toDMS = (deg: number, isLat: boolean): string => {
  const absolute = Math.abs(deg);
  const degrees = Math.floor(absolute);
  const minutesNotTruncated = (absolute - degrees) * 60;
  const minutes = Math.floor(minutesNotTruncated);
  const seconds = ((minutesNotTruncated - minutes) * 60).toFixed(1);

  const dir = isLat ? (deg >= 0 ? "N" : "S") : deg >= 0 ? "E" : "W";

  return `${degrees}° ${minutes}' ${seconds}" ${dir}`;
};

export const TrackerHistoryViewer = () => {
  const { user, userRole, subscriptionStatus } = useSurveyStore(
    useShallow((s) => ({ user: s.user, userRole: s.userRole, subscriptionStatus: s.subscriptionStatus })),
  );
  const { isLiveTrackingEnabled, isTrackingListsOpen, setTrackingListsOpen, toggleTrackingLists, setViewingSession, viewingSession, isSessionVisible, setSessionVisible } = useTrackerStore(
    useShallow((s) => ({ isLiveTrackingEnabled: s.isLiveTrackingEnabled, isTrackingListsOpen: s.isTrackingListsOpen, setTrackingListsOpen: s.setTrackingListsOpen, toggleTrackingLists: s.toggleTrackingLists, setViewingSession: s.setViewingSession, viewingSession: s.viewingSession, isSessionVisible: s.isSessionVisible, setSessionVisible: s.setSessionVisible })),
  );
  
  const [viewMode, setViewMode] = useState<'activities' | 'logs'>('activities');
  const [activities, setActivities] = useState<ActivitySummary[]>([]);
  
  const [logs, setLogs] = useState<TrackerLog[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [page, setPage] = useState(0);
  const [selectedUserFilter, setSelectedUserFilter] = useState<string>("all");
  const [availableUsers, setAvailableUsers] = useState<
    { id: string; name: string }[]
  >([]);
  const [hasMore, setHasMore] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [exportingGPXId, setExportingGPXId] = useState<string | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState<string | null>(null);
  const LIMIT = 20;

  // Access Control Logic
  const canAccess = useMemo(() => {
      if (userRole === 'monitor360' && subscriptionStatus === 'Enterprise') return true;
      if (userRole === 'pengguna360' && subscriptionStatus === 'Pro') return true;
      return false;
  }, [userRole, subscriptionStatus]);

  // Hooks below must always run; the early return happens just before render
  const isEnabled = canAccess && !!user && isLiveTrackingEnabled;

  // --- Activity Logic ---
  
  const [activityPage, setActivityPage] = useState(0);
  const [hasMoreActivities, setHasMoreActivities] = useState(true);
  const ACTIVITY_LIMIT = 20;

  const fetchActivities = useCallback(async (isLoadMore = false) => {
      setIsLoading(true);
      try {
          const { data, error } = await supabase.rpc('get_tracker_activity_sessions', {
             p_user_id: userRole === 'monitor360' && selectedUserFilter !== 'all' ? selectedUserFilter : null,
             p_limit: ACTIVITY_LIMIT,
             p_offset: isLoadMore ? activityPage * ACTIVITY_LIMIT : 0
          });

          if (error) throw error;

          if (!data || data.length === 0) {
              if (!isLoadMore) setActivities([]);
              setHasMoreActivities(false);
              return;
          }

          if (data.length < ACTIVITY_LIMIT) {
              setHasMoreActivities(false);
          } else {
              setHasMoreActivities(true);
          }

          const uniqueUserIds = Array.from(new Set(data.map((s: any) => s.user_id)));
          const { data: profileData } = await supabase
            .from("profiles")
            .select("id, email")
            .in("id", uniqueUserIds);
            
          const profileMap = new Map();
          profileData?.forEach((p: any) => profileMap.set(p.id, p));

          const activityList: ActivitySummary[] = data.map((s: any) => ({
            session_id: s.session_id,
            user_id: s.user_id,
            started_at: s.started_at,
            ended_at: s.ended_at,
            distance_m: Number(s.distance_m || 0),
            point_count: Number(s.point_count || 0),
            last_point_at: s.last_point_at,
            email: profileMap.get(s.user_id)?.email
          }));

          setActivities(prev => isLoadMore ? [...prev, ...activityList] : activityList);

      } catch (err) {
          console.error("Error fetching activities:", err);
      } finally {
          setIsLoading(false);
      }
  }, [userRole, selectedUserFilter, activityPage]);

  const handleLoadActivity = async (activity: ActivitySummary) => {
      setIsLoading(true);
      try {
          const { data, error } = await supabase
            .from("tracker_logs")
            .select("*")
            .eq("session_id", activity.session_id)
            .eq("user_id", activity.user_id)
            .order("timestamp", { ascending: true });

          if (error) throw error;

          if (data && data.length > 0) {
              const packets = data.map((row: any) => ({
                user_id: String(row.user_id),
                lat: row.lat,
                lng: row.lng,
                alt: row.elevation || 0,
                speed: row.speed || 0,
                battery: row.battery ?? 100,
                timestamp: row.timestamp,
                status: 'active'
              }));
              setViewingSession(packets as any);
              setTrackingListsOpen(false);
          } else {
              alert("No points found for this activity.");
          }
      } catch (err) {
          console.error("Failed to load activity:", err);
          alert("Failed to load activity data.");
      } finally {
          setIsLoading(false);
      }
  };

  const exportSessionGPX = async (activity: ActivitySummary) => {
      setExportingGPXId(activity.session_id);
      try {
          const { data, error } = await supabase
            .from("tracker_logs")
            .select("*")
            .eq("session_id", activity.session_id)
            .eq("user_id", activity.user_id)
            .order("timestamp", { ascending: true });

          if (error) throw error;

          if (!data || data.length === 0) {
              alert("No points found for this activity.");
              return;
          }

          let gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Landscape 360" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>Activity ${new Date(activity.started_at).toLocaleString('id-ID')}</name>
    <trkseg>\n`;
          
          data.forEach((pt: any) => {
            gpx += `      <trkpt lat="${pt.lat}" lon="${pt.lng}">
        <ele>${pt.elevation || 0}</ele>
        <time>${new Date(pt.timestamp).toISOString()}</time>
      </trkpt>\n`;
          });
          
          gpx += `    </trkseg>
  </trk>
</gpx>`;

          const blob = new Blob([gpx], { type: "application/gpx+xml" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `Activity_${new Date(activity.started_at).toISOString().slice(0, 10)}.gpx`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
      } catch (err) {
          console.error("Failed to export GPX:", err);
          alert("Failed to export GPX data.");
      } finally {
          setExportingGPXId(null);
      }
  };

  const exportAllLogsGPX = async () => {
      setExportingGPXId('all');
      try {
          let query = supabase
            .from("tracker_logs")
            .select("id, user_id, lat, lng, elevation, speed, timestamp")
            .order("timestamp", { ascending: true })
            .limit(2000); // Reasonable limit for GPX export

          if (userRole !== "monitor360") {
            if (!user) return;
            query = query.eq("user_id", user.id);
          } else if (selectedUserFilter !== "all") {
            query = query.eq("user_id", selectedUserFilter);
          }

          const { data, error } = await query;

          if (error) throw error;

          if (!data || data.length === 0) {
              alert("No points found to export.");
              return;
          }

          let gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Landscape 360" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>Tracking Logs ${new Date().toLocaleString('id-ID')}</name>
    <trkseg>\n`;
          
          data.forEach((pt: any) => {
            gpx += `      <trkpt lat="${pt.lat}" lon="${pt.lng}">
        <ele>${pt.elevation || 0}</ele>
        <time>${new Date(pt.timestamp).toISOString()}</time>
      </trkpt>\n`;
          });
          
          gpx += `    </trkseg>
  </trk>
</gpx>`;

          const blob = new Blob([gpx], { type: "application/gpx+xml" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `Tracking_Logs_${new Date().toISOString().slice(0, 10)}.gpx`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
      } catch (err) {
          console.error("Failed to export GPX:", err);
          alert("Failed to export GPX data.");
      } finally {
          setExportingGPXId(null);
      }
  };

  // --- Original Log Logic ---

  // Export PDF Function (Optimized - Fetches Full Data)
  const exportPDF = async () => {
    setIsExporting(true);
    try {
      // 1. Load Libraries Dynamically
      const { default: jsPDF } = await import("jspdf");
      const { default: autoTable } = await import("jspdf-autotable");

      // 2. Fetch ALL relevant data (up to 1000 records for PDF)
      let query = supabase
        .from("tracker_logs")
        .select("id, user_id, lat, lng, elevation, speed, timestamp")
        .order("timestamp", { ascending: false })
        .limit(1000); // Reasonable limit for export

      if (userRole !== "monitor360") {
        if (!user) return; // Guard clause
        query = query.eq("user_id", user.id);
      } else if (selectedUserFilter !== "all") {
        query = query.eq("user_id", selectedUserFilter);
      }

      const { data: logData, error } = await query;
      if (error) throw error;

      if (!logData || logData.length === 0) {
        alert("No logs to export.");
        return;
      }

      // 3. Fetch Profiles
      const userIds = Array.from(new Set(logData.map((l) => l.user_id)));
      const { data: profileData } = await supabase
        .from("profiles")
        .select("id, email")
        .in("id", userIds);

      const profileMap = new Map();
      profileData?.forEach((p: any) => profileMap.set(p.id, p));

      // 4. Generate PDF
      const doc = new jsPDF();
      const title =
        userRole === "monitor360" && selectedUserFilter !== "all"
          ? `Tracking Log - User: ${selectedUserFilter}`
          : "Tracking Logs Report";

      // --- Header & Layout ---
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.setTextColor(26, 34, 20); // ink
      doc.text(title, 14, 20); // Main Title

      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(127, 121, 101); // sand-500
      doc.text(`Generated: ${new Date().toLocaleString("id-ID")}`, 14, 28);
      doc.text(`Total Records: ${logData.length}`, 14, 33);

      // Add "Landscape 360" Watermark (Diagonal)
      // This needs to be added to every page, so we use the didDrawPage hook
      
      const tableColumn = [
        "Time",
        "Date",
        "User",
        "Latitude",
        "Longitude",
        "Elev (m)",
        "Speed",
      ];
      
      const tableRows = logData.map((log) => {
        const profile = profileMap.get(log.user_id);
        const email = profile?.email || log.user_id;
        const userName = email.includes("@")
          ? email.split("@")[0]
          : email.slice(0, 8);
        const dateObj = new Date(log.timestamp);

        return [
          dateObj.toLocaleTimeString("id-ID"),
          dateObj.toLocaleDateString("id-ID"),
          userName,
          toDMS(log.lat, true),  // Converted to DMS
          toDMS(log.lng, false), // Converted to DMS
          log.elevation?.toFixed(0) || "0",
          // tracker_logs keep the GPS speed in m/s
          speedKmh(log.speed).toFixed(1) + " km/h",
        ];
      });

      // Explicitly register plugin if needed or call directly if it's a default export function
      // In newer jspdf-autotable versions with dynamic import, we might need to call it as a function
      const autoTableOptions = {
        head: [tableColumn],
        body: tableRows,
        startY: 40,
        styles: { 
            fontSize: 9, 
            font: "helvetica",
            cellPadding: 3,
            textColor: [26, 34, 20], // ink
            lineColor: [231, 226, 212], // sand-200
        },
        headStyles: { 
            fillColor: [40, 74, 27], // forest-700 (brand)
            textColor: [255, 255, 255],
            fontStyle: 'bold'
        },
        alternateRowStyles: {
            fillColor: [250, 248, 243] // Zebra striping (sand-50)
        },
        columnStyles: {
            0: { cellWidth: 20 }, // Time
            1: { cellWidth: 20 }, // Date
            2: { cellWidth: 25 }, // User
            // Lat/Lng need more space for DMS
            3: { cellWidth: 35 }, 
            4: { cellWidth: 35 },
            5: { halign: 'right' }, // Elev right-align
            6: { halign: 'right' }  // Speed right-align
        },
        theme: "grid",
        
        // --- Watermark & Footer Hook ---
        didDrawPage: (_data: any) => {
            const pageSize = doc.internal.pageSize;
            const pageHeight = pageSize.height ? pageSize.height : pageSize.getHeight();
            const pageWidth = pageSize.width ? pageSize.width : pageSize.getWidth();

            // Watermark (Top Right, Small, Thin)
            doc.saveGraphicsState();
            doc.setTextColor(169, 162, 139); // sand-400
            doc.setFontSize(9);
            doc.setFont("helvetica", "normal"); 
            doc.text("Landscape 360", pageWidth - 14, 12, {
                align: 'right',
            });
            doc.restoreGraphicsState();

            // Footer
            const pageCount = (doc.internal as any).getNumberOfPages();
            const str = "Page " + pageCount;
            doc.setFontSize(8);
            doc.setTextColor(127, 121, 101); // sand-500
            doc.text(str, pageWidth - 20, pageHeight - 10, { align: 'right' });
            doc.text("Landscape 360 Tracking System", 14, pageHeight - 10);
        }
      };

      if (typeof autoTable === 'function') {
          // @ts-ignore
          autoTable(doc, autoTableOptions);
      } else {
          // Fallback to prototype method
          (doc as any).autoTable(autoTableOptions);
      }

      doc.save(`tracking_logs_${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (err) {
      console.error("Export failed:", err);
      // Detailed error for debugging
      alert(`Failed to export PDF: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsExporting(false);
    }
  };

  // Delete Log Function (Monitor Only)
  const deleteLog = async (logId: string) => {
    if (userRole !== "monitor360") return;
    // Removed default confirm alert
    
    try {
      const { error } = await supabase
        .from("tracker_logs")
        .delete()
        .eq("id", logId);

      if (error) throw error;

      // Remove from local state immediately
      setLogs((prev) => prev.filter((l) => l.id !== logId));
      setDeleteConfirmation(null); // Close modal on success
    } catch (err) {
      console.error("Failed to delete log:", err);
      alert("Failed to delete log. Ensure you have permission.");
    }
  };

  // Fetch unique users for filter (Monitor only) - Decoupled Approach
  useEffect(() => {
    if (isEnabled && isTrackingListsOpen && userRole === "monitor360") {
      const fetchUsers = async () => {
        // 1. Get recent unique user_ids from logs
        const { data: logData } = await supabase
          .from("tracker_logs")
          .select("user_id")
          .order("timestamp", { ascending: false })
          .limit(100);

        if (logData) {
          const userIds = Array.from(new Set(logData.map((l) => l.user_id)));

          // 2. Get profiles for these IDs
          const { data: profileData } = await supabase
            .from("profiles")
            .select("id, email")
            .in("id", userIds);

          const profileMap = new Map();
          profileData?.forEach((p: any) => profileMap.set(p.id, p));

          // 3. Merge
          const uniqueUsersList = userIds.map((id) => {
            const profile = profileMap.get(id);
            return {
              id,
              name: profile?.email || `User ${id.slice(0, 8)}`,
            };
          });

          setAvailableUsers(uniqueUsersList);
        }
      };
      fetchUsers();
    }
  }, [isEnabled, isTrackingListsOpen, userRole]);

  // Fetch Logs - Decoupled Approach & Memoized
  const fetchLogs = useCallback(async (isLoadMore = false) => {
    if (!user) return;
    setIsLoading(true);

    try {
      // Step 1: Fetch logs ONLY (No join)
      // Optimize: Select only needed fields to reduce payload
      let query = supabase
        .from("tracker_logs")
        .select("id, user_id, lat, lng, elevation, speed, timestamp")
        .order("timestamp", { ascending: false })
        .range(page * LIMIT, (page + 1) * LIMIT - 1);

      if (userRole !== "monitor360") {
        query = query.eq("user_id", user.id);
      } else if (selectedUserFilter !== "all") {
        query = query.eq("user_id", selectedUserFilter);
      }

      const { data: logData, error: logError } = await query;

      if (logError) throw logError;

      if (!logData || logData.length === 0) {
        if (!isLoadMore) setLogs([]);
        setHasMore(false);
        return;
      }
      
      if (logData.length < LIMIT) {
          setHasMore(false);
      } else {
          setHasMore(true);
      }

      // Step 2: Fetch profiles manually for the fetched logs
      const userIds = Array.from(new Set(logData.map((l) => l.user_id)));
      const { data: profileData } = await supabase
        .from("profiles")
        .select("id, email")
        .in("id", userIds);

      const profileMap = new Map();
      profileData?.forEach((p: any) => profileMap.set(p.id, p));

      // Step 3: Merge data
      const logsWithProfiles = logData.map((log) => ({
        ...log,
        profiles: profileMap.get(log.user_id) || null,
      }));

      setLogs(prev => isLoadMore ? [...prev, ...logsWithProfiles] : logsWithProfiles);
    } catch (err) {
      console.error("Error fetching logs:", err);
    } finally {
      setIsLoading(false);
    }
  }, [user, userRole, page, selectedUserFilter, LIMIT]);

  // Initial Load & Filter Change
  useEffect(() => {
    if (!isEnabled) return;
    setPage(0);
    setHasMore(true);
    setActivityPage(0);
    setHasMoreActivities(true);
    if (viewMode === 'activities') {
        fetchActivities(false);
    } else {
        fetchLogs(false);
    }
  }, [isEnabled, selectedUserFilter, viewMode]);

  // Load More when page changes (scrolling)
  useEffect(() => {
      if (isEnabled && page > 0 && viewMode === 'logs') {
          fetchLogs(true);
      }
  }, [isEnabled, page, viewMode]);

  // Load More Sessions
  useEffect(() => {
      if (isEnabled && activityPage > 0 && viewMode === 'activities') {
          fetchActivities(true);
      }
  }, [isEnabled, activityPage, viewMode]);

  // Infinite Scroll Handler
  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
      const { scrollTop, clientHeight, scrollHeight } = e.currentTarget;
      if (scrollHeight - scrollTop <= clientHeight + 50 && !isLoading) {
          if (viewMode === 'logs' && hasMore) {
              setPage(prev => prev + 1);
          } else if (viewMode === 'activities' && hasMoreActivities) {
              setActivityPage(prev => prev + 1);
          }
      }
  };

  if (!isEnabled || !user) return null;

  return (
    <>
      {/* Toggle Button - Repositioned to group with Mapbox Controls (Top Right) */}
      <div className="absolute top-[270px] right-4.5 flex flex-col items-center gap-2 z-[20]">
        <button
          onClick={toggleTrackingLists}
          className={`cursor-pointer w-[40px] h-[40px] rounded-xl flex items-center justify-center transition-colors border ${
            isTrackingListsOpen
              ? "bg-white text-ink border-sand-100"
              : "bg-white text-sand-400 border-sand-300 hover:bg-sand-900 active:bg-sand-800"
          }`}
          title="Tracking Lists"
        >
          <List size={16} strokeWidth={2.5} />
        </button>
      </div>

      {/* Slide-Up Panel (Bottom Sheet) */}
      <div
        className={`fixed inset-x-0 bottom-0 z-[60] bg-white rounded-t-2xl transition-transform duration-300 ease-out transform h-auto max-h-[75vh] md:max-h-[60vh] ${isTrackingListsOpen ? "translate-y-0" : "translate-y-full"}`}
      >
        {/* Drag Handle (Visual Only) */}
        <div
          className="flex justify-center pt-3 pb-1"
          onClick={toggleTrackingLists}
        >
          <div className="w-12 h-1.5 bg-sand-700 rounded-full cursor-pointer hover:bg-sand-500 transition-colors"></div>
        </div>

        {/* Header */}
        <div className="px-4 pb-3 border-b border-sand-300 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-forest-100 p-2 rounded-full text-forest-700">
              <History size={18} />
            </div>
            <div>
              <h2 className="font-bold text-sand-300 text-sm md:text-base">
                Tracking Lists
              </h2>
              <p className="text-xs text-sand-500">
                {userRole === "monitor360"
                  ? "Monitoring All Units"
                  : "Your Movement History"}
              </p>
            </div>
          </div>

          {/* Controls Group: Refresh + Filter */}
          <div className="flex items-center gap-2">
            
            {/* View Mode Toggle */}
            <div className="flex bg-sand-800 p-0.5 rounded-lg mr-2">
                <button
                    onClick={() => setViewMode('activities')}
                    className={`cursor-pointer px-2 py-1 text-[10px] font-bold rounded-md transition-all ${viewMode === 'activities' ? 'bg-white text-forest-700 shadow-sm' : 'text-sand-500 hover:text-sand-400'}`}
                >
                    Activities
                </button>
                <button
                    onClick={() => setViewMode('logs')}
                    className={`cursor-pointer px-2 py-1 text-[10px] font-bold rounded-md transition-all ${viewMode === 'logs' ? 'bg-white text-forest-700 shadow-sm' : 'text-sand-500 hover:text-sand-400'}`}
                >
                    Logs
                </button>
            </div>

            {/* Manual Refresh Button */}
            <button
              onClick={() => {
                  if (viewMode === 'activities') {
                      fetchActivities();
                  } else {
                      setPage(0);
                      setHasMore(true);
                      fetchLogs(false);
                  }
              }}
              className="cursor-pointer p-1.5 hover:bg-sand-800 rounded-full text-sand-600 hover:text-forest-700 transition-colors"
              title="Refresh Data"
            >
              <RefreshCw
                size={16}
                className={isLoading ? "animate-spin" : ""}
              />
            </button>
            
            {/* Export PDF (Monitor Only) */}
            {userRole === "monitor360" && viewMode === 'logs' && (
                <div className="flex items-center gap-1">
                  <button
                      onClick={exportPDF}
                      disabled={isExporting}
                      className="cursor-pointer p-1.5 hover:bg-sand-800 rounded-full text-sand-600 hover:text-brick-600 transition-colors disabled:opacity-50"
                      title="Export to PDF"
                  >
                      <FileDown size={16} className={isExporting ? "animate-bounce" : ""} />
                  </button>
                  <button
                      onClick={exportAllLogsGPX}
                      disabled={exportingGPXId === 'all'}
                      className="cursor-pointer p-1.5 hover:bg-sand-800 rounded-full text-sand-600 hover:text-forest-700 transition-colors disabled:opacity-50"
                      title="Export to GPX"
                  >
                      <FileDown size={16} className={exportingGPXId === 'all' ? "animate-bounce" : ""} />
                  </button>
                </div>
            )}

            {/* Monitor Filter */}
            {userRole === "monitor360" && (
              <div className="flex items-center gap-2">
                <select
                  value={selectedUserFilter}
                  onChange={(e) => {
                    setSelectedUserFilter(e.target.value);
                    setPage(0);
                  }}
                  className="cursor-pointer text-xs border border-sand-300 rounded-lg px-2 py-1.5 focus:outline-none bg-sand-900 text-sand-400 max-w-[120px]"
                >
                  <option value="all">All Users</option>
                  {availableUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name.includes("@")
                        ? u.name.split("@")[0]
                        : u.name.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              onClick={() => setTrackingListsOpen(false)}
              className="cursor-pointer p-1.5 hover:bg-sand-800 rounded-full text-sand-600 hover:text-sand-400 transition-colors"
              title="Close"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Content Area - Fixed Height for ~6 rows (~350px) + Scroll */}
        <div 
            className="overflow-y-auto bg-white scroll-smooth"
            style={{ height: '350px' }} // Approx height for 5-6 rows
            onScroll={handleScroll}
        >
          {/* --- ACTIVITIES VIEW --- */}
          {viewMode === 'activities' && (
              <div className="p-2 space-y-2">
                  {/* Clear View Button if Session Active */}
                  {viewingSession && (
                      <div className="mb-2 p-3 bg-forest-100 border border-forest-600 rounded-xl flex items-center justify-between">
                          <div className="flex items-center gap-2 text-forest-700">
                              <MapIcon size={16} />
                              <span className="text-xs font-bold">Currently Viewing Session on Map</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {/* Show/Hide Toggle */}
                            <button
                                onClick={() => setSessionVisible(!isSessionVisible)}
                                className="p-1.5 bg-white text-forest-700 rounded-lg border border-forest-600 hover:bg-forest-100 transition-colors"
                                title={isSessionVisible ? "Hide Path" : "Show Path"}
                            >
                                {isSessionVisible ? <Eye size={14} /> : <EyeOff size={14} />}
                            </button>
                            {/* Clear Button */}
                            <button 
                                onClick={() => setViewingSession(null)}
                                className="px-3 py-1.5 bg-white text-forest-700 text-xs font-bold rounded-lg border border-forest-600 hover:bg-forest-100 transition-colors"
                            >
                                Clear Map
                            </button>
                          </div>
                      </div>
                  )}

                  {isLoading && activities.length === 0 ? (
                      <div className="flex flex-col items-center justify-center h-40 text-sand-600 gap-2">
                          <RefreshCw size={24} className="animate-spin" />
                          <span className="text-xs">Loading activities...</span>
                      </div>
                  ) : activities.length === 0 ? (
                      <div className="text-center py-8 text-sand-600">
                          <Calendar size={32} className="mx-auto mb-2 opacity-20" />
                          <p className="text-xs">No recorded activities found.</p>
                      </div>
                  ) : (
                      activities.map((activity, idx) => (
                          <div key={idx} className="bg-white border border-sand-300 rounded-xl p-3 hover:border-forest-600 transition-all shadow-sm hover:shadow-md group">
                              <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-3">
                                      <div className="w-10 h-10 rounded-lg bg-forest-100 text-forest-700 flex flex-col items-center justify-center border border-forest-600">
                                          <span className="text-[10px] font-bold uppercase">{new Date(activity.started_at).toLocaleString('en-US', { month: 'short' })}</span>
                                          <span className="text-sm font-bold leading-none">{new Date(activity.started_at).getDate()}</span>
                                      </div>
                                      <div>
                                          <h4 className="text-sm font-bold text-sand-300">
                                              {activity.email ? activity.email.split('@')[0] : 'Activity'}
                                          </h4>
                                          <div className="flex items-center gap-2 text-[10px] text-sand-500">
                                              <span>
                                                {new Date(activity.started_at).toLocaleTimeString([], { hour: '2-digit', minute:'2-digit' })}
                                                {activity.ended_at ? ` - ${new Date(activity.ended_at).toLocaleTimeString([], { hour: '2-digit', minute:'2-digit' })}` : ''}
                                              </span>
                                              <span>•</span>
                                              <span>{activity.point_count} points</span>
                                              {activity.distance_m > 0 && (
                                                <>
                                                  <span>•</span>
                                                  <span>{(activity.distance_m / 1000).toFixed(2)} km</span>
                                                </>
                                              )}
                                          </div>
                                      </div>
                                  </div>
                                  <div className="flex items-center gap-1">
                                    <button 
                                      onClick={() => exportSessionGPX(activity)}
                                      disabled={exportingGPXId === activity.session_id}
                                      className="cursor-pointer p-2 rounded-full bg-sand-900 text-sand-600 hover:bg-forest-700 hover:text-white transition-colors disabled:opacity-50"
                                      title="Download GPX"
                                    >
                                        <FileDown size={18} className={exportingGPXId === activity.session_id ? "animate-bounce" : ""} />
                                    </button>
                                    <button 
                                      onClick={() => handleLoadActivity(activity)}
                                      className="cursor-pointer p-2 rounded-full bg-sand-900 text-sand-600 hover:bg-forest-700 hover:text-white transition-colors"
                                      title="View on Map"
                                    >
                                        <Eye size={18} />
                                    </button>
                                  </div>
                              </div>
                          </div>
                      ))
                  )}
                  {/* Loading Indicator for Infinite Scroll */}
              {isLoading && activities.length > 0 && (
                  <div className="p-4 flex justify-center items-center text-sand-600 gap-2 text-xs">
                      <RefreshCw size={14} className="animate-spin" /> Loading more...
                  </div>
              )}
              
              {!hasMoreActivities && activities.length > 0 && (
                  <div className="p-4 text-center text-[10px] text-sand-700 uppercase tracking-widest font-medium">
                      No more activities
                  </div>
              )}
          </div>
          )}

          {/* --- LOGS VIEW (Original) --- */}
          {viewMode === 'logs' && (
            isLoading && logs.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-sand-600 gap-2">
              <RefreshCw size={24} className="animate-spin" />
              <span className="text-xs">Loading data...</span>
            </div>
          ) : logs.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-sand-600 gap-2 p-8 text-center">
              <History size={32} className="opacity-20" />
              <span className="text-xs">No movement logs found.</span>
              <p className="text-[10px] max-w-[200px] text-sand-700">
                Activate "Broadcast My GPS" and move around to start generating
                history logs.
              </p>
              <button
                onClick={() => fetchLogs()}
                className="mt-2 text-xs text-forest-700 hover:underline flex items-center gap-1"
              >
                <RefreshCw size={10} /> Try Refreshing
              </button>
            </div>
          ) : (
            <div className="divide-y divide-sand-300">
              {logs.map((log, index) => (
                <div
                  key={log.id}
                  className="px-4 py-3 hover:bg-sand-900 transition-colors flex items-center justify-between group"
                >
                  {/* Left: User Info & Time */}
                  <div className="flex items-center gap-3 min-w-[120px] sm:min-w-[140px]">
                    <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-forest-100 flex items-center justify-center text-forest-700 font-bold text-[10px] sm:text-xs shrink-0">
                      {index + 1}
                    </div>

                    <div className="flex flex-col overflow-hidden">
                      <span className="text-xs sm:text-sm font-bold text-sand-300 truncate max-w-[80px] sm:max-w-none">
                        {/* Show Name/Email if available (Monitor), else Time */}
                        {(() => {
                          const email = log.profiles?.email;
                          return email ? email.split("@")[0] : "Me";
                        })()}
                      </span>
                      <div className="flex flex-col">
                        <span className="text-[9px] sm:text-[10px] text-sand-600 font-mono leading-tight">
                            {new Date(log.timestamp).toLocaleTimeString("id-ID", {
                                hour: "2-digit",
                                minute: "2-digit",
                                second: "2-digit",
                            }).replace(/\./g, ":")}
                        </span>
                        <span className="text-[8px] sm:text-[9px] text-sand-700 font-medium leading-tight">
                            {new Date(log.timestamp).toLocaleDateString("id-ID", {
                                weekday: "short",
                                day: "numeric",
                                month: "short",
                            })}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Middle: Coordinates (DMS) - Visible on Mobile now */}
                  <div className="flex-1 px-2 sm:px-4">
                    <div className="flex flex-col gap-0.5 sm:gap-1">
                      <div className="hidden sm:flex text-[10px] font-bold text-sand-600 uppercase tracking-wider items-center gap-1">
                        COORDINATES
                      </div>
                      <div className="text-[9px] sm:text-xs font-mono text-sand-400 bg-sand-900 px-1.5 py-1 sm:px-2 sm:py-1.5 rounded border border-sand-300 whitespace-nowrap overflow-x-auto no-scrollbar">
                        <div>{toDMS(log.lat, true)}</div>
                        <div>{toDMS(log.lng, false)}</div>
                      </div>
                    </div>
                  </div>

                  {/* Right: Stats & Actions */}
                  <div className="flex items-center gap-2 sm:gap-4 text-right">
                    <div className="flex flex-col items-end w-[40px] sm:w-[60px]">
                      <span className="text-xs sm:text-sm font-bold text-sand-400">
                        {log.elevation?.toFixed(0) || 0}
                      </span>
                      <span className="text-[8px] sm:text-[9px] text-sand-600 uppercase">
                        mdpl
                      </span>
                    </div>
                    <div className="flex flex-col items-end w-[35px] sm:w-[50px]">
                      <span className="text-xs sm:text-sm font-bold text-sand-400">
                        {speedKmh(log.speed).toFixed(1)}
                      </span>
                      <span className="text-[8px] sm:text-[9px] text-sand-600 uppercase">
                        km/h
                      </span>
                    </div>

                    {/* Delete Action (Monitor Only) */}
                    {userRole === "monitor360" && (
                      <button
                        onClick={() => setDeleteConfirmation(log.id)}
                        className="cursor-pointer p-1.5 text-brick-600 hover:text-brick-600 hover:bg-brick-50 rounded-full transition-colors ml-1"
                        title="Delete Log"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              
              {/* Loading Indicator for Infinite Scroll */}
              {isLoading && logs.length > 0 && (
                  <div className="p-4 flex justify-center items-center text-sand-600 gap-2 text-xs">
                      <RefreshCw size={14} className="animate-spin" /> Loading more...
                  </div>
              )}
              
              {!hasMore && logs.length > 0 && (
                  <div className="p-4 text-center text-[10px] text-sand-700 uppercase tracking-widest font-medium">
                      No more logs
                  </div>
              )}
            </div>
          ))}
        </div>
      </div>
      {/* Custom Delete Confirmation Modal */}
      {deleteConfirmation && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/40 backdrop-blur-sm p-4 animate-in fade-in duration-200">
            <div className="bg-sand-100 rounded-xl shadow-2xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 duration-200 border border-sand-200">
                {/* Header */}
                <div className="px-5 py-4 border-b border-sand-200 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-brick-50 flex items-center justify-center shrink-0">
                         <Trash2 size={16} className="text-brick-600" />
                    </div>
                    <div>
                        <h3 className="text-ink font-semibold text-sm">Delete Log Entry</h3>
                        <p className="text-sand-600 text-xs mt-0.5">This action cannot be undone.</p>
                    </div>
                </div>
                
                {/* Content */}
                <div className="px-5 py-4 text-sand-700 text-sm leading-relaxed">
                    Are you sure you want to delete this tracking history record permanently?
                </div>

                {/* Footer Actions */}
                <div className="px-5 py-4 bg-sand-50 border-t border-sand-200 flex items-center justify-end gap-3">
                    <button 
                        onClick={() => setDeleteConfirmation(null)}
                        className="cursor-pointer px-4 py-2 rounded-lg text-sand-600 text-xs font-medium hover:text-ink hover:bg-sand-200 transition-colors"
                    >
                        Cancel
                    </button>
                    <button 
                        onClick={() => deleteLog(deleteConfirmation)}
                        className="cursor-pointer px-4 py-2 rounded-lg bg-brick-500 hover:bg-brick-600 text-white text-xs font-bold shadow-lg transition-all transform active:scale-95"
                    >
                        Yes, Delete it
                    </button>
                </div>
            </div>
        </div>
      )}
    </>
  );
};
