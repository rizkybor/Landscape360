import { Marker } from "react-map-gl/mapbox";
import { Crosshair, X } from "lucide-react";
import { useMapStore } from "../store/useMapStore";
import { toDMS, toUTM } from "../utils/surveyUtils";

// Pin for a coordinate found in Search (decimal, DMS or UTM), with both notations; closing removes it
export const SearchedPointMarker = () => {
  const point = useMapStore((s) => s.searchedPoint);
  const clear = useMapStore((s) => s.setSearchedPoint);
  if (!point) return null;

  return (
    <Marker longitude={point.lng} latitude={point.lat} anchor="bottom" style={{ zIndex: 40 }}>
      <div className="flex flex-col items-center">
        <div className="mb-1 flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-xl bg-white border border-forest-200 shadow-lg text-[10px] whitespace-nowrap">
          <div className="leading-tight">
            <div className="font-mono font-bold text-ink">
              {toDMS(point.lat, true)} {toDMS(point.lng, false)}
            </div>
            <div className="font-mono text-sand-600">UTM {toUTM(point.lat, point.lng)}</div>
          </div>
          <button
            onClick={() => clear(null)}
            className="cursor-pointer p-0.5 rounded-full hover:bg-sand-100 text-sand-500 hover:text-ink"
            aria-label="Remove the searched coordinate"
            title="Remove"
          >
            <X size={11} />
          </button>
        </div>
        <span className="w-9 h-9 rounded-full bg-forest-800 border-[3px] border-white shadow-lg flex items-center justify-center text-white">
          <Crosshair size={18} />
        </span>
      </div>
    </Marker>
  );
};
