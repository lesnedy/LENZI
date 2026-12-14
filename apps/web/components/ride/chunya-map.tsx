"use client";

import type { LatLng } from "@lenzi/shared";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import "leaflet/dist/leaflet.css";

const CHUNYA_CENTER: LatLng = { lat: -8.5333, lng: 33.4167 };
const SERVICE_RADIUS_M = 12000;

type Map = import("leaflet").Map;
type LayerGroup = import("leaflet").LayerGroup;

/**
 * Live OpenStreetMap view of the Chunya pilot area. Pickup and drop-off are
 * plotted as real coordinates and the backend still validates the service area
 * and computes the authoritative distance.
 */
export function ChunyaMap({
  pickup,
  dropoff,
  onPick,
  className,
}: {
  pickup: LatLng | null;
  dropoff: LatLng | null;
  onPick?: (point: LatLng) => void;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Map | null>(null);
  const overlayRef = useRef<LayerGroup | null>(null);
  const onPickRef = useRef(onPick);
  const [ready, setReady] = useState(false);
  const [tilesFailed, setTilesFailed] = useState(false);

  useEffect(() => {
    onPickRef.current = onPick;
  }, [onPick]);

  useEffect(() => {
    let cancelled = false;
    let map: Map | null = null;

    void (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !containerRef.current) return;

      map = L.map(containerRef.current, {
        center: [CHUNYA_CENTER.lat, CHUNYA_CENTER.lng],
        zoom: 13,
        minZoom: 5,
        maxZoom: 19,
        scrollWheelZoom: false,
        zoomControl: true,
      });
      mapRef.current = map;

      const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      });
      tiles.on("tileerror", () => setTilesFailed(true));
      tiles.addTo(map);

      L.circle([CHUNYA_CENTER.lat, CHUNYA_CENTER.lng], {
        radius: SERVICE_RADIUS_M,
        color: "#5F8A1B",
        weight: 1.5,
        dashArray: "6 6",
        fillColor: "#B7F34A",
        fillOpacity: 0.07,
        interactive: false,
      }).addTo(map);

      L.marker([CHUNYA_CENTER.lat, CHUNYA_CENTER.lng], {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: "lenzi-map-town-label",
          iconSize: [0, 0],
          html: '<span style="display:inline-block;transform:translate(-50%,-50%);white-space:nowrap;background:rgba(16,27,45,0.82);color:#B7F34A;font:800 10px/1 ui-sans-serif,system-ui;letter-spacing:0.16em;padding:5px 8px;border-radius:9999px;">CHUNYA · MBEYA</span>',
        }),
      }).addTo(map);

      overlayRef.current = L.layerGroup().addTo(map);

      map.on("click", (event) => {
        onPickRef.current?.({
          lat: Number(event.latlng.lat.toFixed(5)),
          lng: Number(event.latlng.lng.toFixed(5)),
        });
      });

      setReady(true);
    })();

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      overlayRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;

    void (async () => {
      const L = (await import("leaflet")).default;
      const overlay = overlayRef.current;
      if (cancelled || !overlay) return;

      overlay.clearLayers();

      if (pickup && dropoff) {
        L.polyline(
          [
            [pickup.lat, pickup.lng],
            [dropoff.lat, dropoff.lng],
          ],
          {
            color: "#101B2D",
            weight: 2.5,
            opacity: 0.85,
            dashArray: "7 6",
            interactive: false,
          },
        ).addTo(overlay);
      }

      if (pickup) {
        L.circleMarker([pickup.lat, pickup.lng], {
          radius: 8,
          color: "#ffffff",
          weight: 2.5,
          fillColor: "#B7F34A",
          fillOpacity: 1,
        })
          .bindTooltip("Pickup", { direction: "top", offset: [0, -8] })
          .addTo(overlay);
      }

      if (dropoff) {
        L.circleMarker([dropoff.lat, dropoff.lng], {
          radius: 8,
          color: "#B7F34A",
          weight: 2.5,
          fillColor: "#101B2D",
          fillOpacity: 1,
        })
          .bindTooltip("Drop-off", { direction: "top", offset: [0, -8] })
          .addTo(overlay);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pickup, dropoff, ready]);

  const interactive = Boolean(onPick);

  return (
    <div
      className={cn(
        "relative isolate z-0 h-[360px] w-full overflow-hidden rounded-3xl border border-sage-200 bg-[#EDF2F6]",
        interactive && "cursor-crosshair",
        className,
      )}
    >
      <div ref={containerRef} className="absolute inset-0 z-0" aria-label="OpenStreetMap map of Chunya" />

      {tilesFailed && (
        <div className="pointer-events-none absolute inset-x-3 top-3 z-[500] rounded-xl bg-white/95 px-3 py-2 text-[11px] font-semibold text-graphite-500 shadow-sm">
          Map tiles could not load. Check the connection and refresh.
        </div>
      )}

      <span className="pointer-events-none absolute right-3 top-3 z-[500] rounded-full bg-forest-950/90 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-lime backdrop-blur">
        Chunya pilot
      </span>

      <div className="pointer-events-none absolute inset-x-3 bottom-3 z-[500] flex items-center justify-between gap-3">
        <span className="rounded-full bg-white/90 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-graphite-500 backdrop-blur">
          {interactive ? "Tap the map to set drop-off" : "Live map · OpenStreetMap"}
        </span>
      </div>
    </div>
  );
}
