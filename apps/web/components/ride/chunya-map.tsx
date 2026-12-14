"use client";

import type { LatLng } from "@lenzi/shared";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import "leaflet/dist/leaflet.css";

const CHUNYA_CENTER: LatLng = { lat: -8.5333, lng: 33.4167 };
const SERVICE_RADIUS_M = 12000;

type Map = import("leaflet").Map;
type LayerGroup = import("leaflet").LayerGroup;

export type MapPickTarget = "pickup" | "dropoff";

const LABELS = {
  sw: {
    pickup: "Kuanzia",
    dropoff: "Mwisho",
    hintPickup: "Gusa ramani kuweka mahali pa kuanzia",
    hintDropoff: "Gusa ramani kuweka unakokwenda",
    live: "Ramani hai · OpenStreetMap",
  },
  en: {
    pickup: "Start",
    dropoff: "Destination",
    hintPickup: "Tap the map to set the start point",
    hintDropoff: "Tap the map to set the destination",
    live: "Live map · OpenStreetMap",
  },
} as const;

/**
 * Live OpenStreetMap view of the Chunya pilot area. With `onPick`, tapping the
 * map sets the active endpoint (start or destination), like a map picker in a
 * ride-hailing app. Coordinates are still validated by the backend, which also
 * computes the authoritative distance and fare.
 */
export function ChunyaMap({
  pickup,
  dropoff,
  onPick,
  language = "sw",
  className,
}: {
  pickup: LatLng | null;
  dropoff: LatLng | null;
  onPick?: (point: LatLng, target: MapPickTarget) => void;
  language?: "sw" | "en";
  className?: string;
}) {
  const labels = LABELS[language];
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Map | null>(null);
  const overlayRef = useRef<LayerGroup | null>(null);
  const onPickRef = useRef(onPick);
  const targetRef = useRef<MapPickTarget>("pickup");
  const [chosenTarget, setChosenTarget] = useState<MapPickTarget | null>(null);
  const [ready, setReady] = useState(false);
  const [tilesFailed, setTilesFailed] = useState(false);

  const interactive = Boolean(onPick);

  // Start first, then destination. Once both exist the user's chosen chip
  // stays selected until the form is reset.
  const target: MapPickTarget = !pickup ? "pickup" : (chosenTarget ?? "dropoff");

  useEffect(() => {
    onPickRef.current = onPick;
  }, [onPick]);

  useEffect(() => {
    targetRef.current = target;
  }, [target]);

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
        const callback = onPickRef.current;
        if (!callback) return;
        const point = {
          lat: Number(event.latlng.lat.toFixed(5)),
          lng: Number(event.latlng.lng.toFixed(5)),
        };
        const active = targetRef.current;
        callback(point, active);
        if (active === "pickup") setChosenTarget("dropoff");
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
      const map = mapRef.current;
      const overlay = overlayRef.current;
      if (cancelled || !map || !overlay) return;

      overlay.clearLayers();

      const endpointIcon = (letter: "A" | "B", active: MapPickTarget) =>
        L.divIcon({
          className: "",
          iconSize: [30, 30],
          iconAnchor: [15, 15],
          html: `<span style="display:grid;place-items:center;width:30px;height:30px;border-radius:9999px;background:${
            active === "pickup" ? "#B7F34A" : "#101B2D"
          };color:${
            active === "pickup" ? "#101B2D" : "#B7F34A"
          };border:2px solid #fff;box-shadow:0 6px 16px rgba(16,27,45,.35);font:800 12px/1 ui-sans-serif,system-ui;">${letter}</span>`,
        });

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
        L.marker([pickup.lat, pickup.lng], {
          icon: endpointIcon("A", "pickup"),
          keyboard: false,
          zIndexOffset: 400,
        })
          .bindTooltip(labels.pickup, { direction: "top", offset: [0, -14] })
          .addTo(overlay);
      }

      if (dropoff) {
        L.marker([dropoff.lat, dropoff.lng], {
          icon: endpointIcon("B", "dropoff"),
          keyboard: false,
          zIndexOffset: 400,
        })
          .bindTooltip(labels.dropoff, { direction: "top", offset: [0, -14] })
          .addTo(overlay);
      }

      if (pickup && dropoff) {
        map.fitBounds(
          [
            [pickup.lat, pickup.lng],
            [dropoff.lat, dropoff.lng],
          ],
          { padding: [48, 48], maxZoom: 15 },
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pickup, dropoff, ready, labels.pickup, labels.dropoff]);

  return (
    <div
      className={cn(
        "relative isolate z-0 h-[360px] w-full overflow-hidden rounded-3xl border border-sage-200 bg-[#EDF2F6]",
        interactive && "cursor-crosshair",
        className,
      )}
    >
      <div
        ref={containerRef}
        className="absolute inset-0 z-0"
        aria-label="OpenStreetMap map of Chunya"
      />

      {tilesFailed && (
        <div className="pointer-events-none absolute inset-x-3 top-16 z-[500] rounded-xl bg-white/95 px-3 py-2 text-[11px] font-semibold text-graphite-500 shadow-sm">
          Map tiles could not load. Check the connection and refresh.
        </div>
      )}

      {interactive && (
        <div className="absolute left-1/2 top-3 z-[500] flex -translate-x-1/2 items-center gap-1 rounded-full border border-sage-200 bg-white/95 p-1 shadow-sm backdrop-blur">
          {(["pickup", "dropoff"] as const).map((item) => {
            const active = target === item;
            return (
              <button
                key={item}
                type="button"
                onClick={() => setChosenTarget(item)}
                aria-pressed={active}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors",
                  active
                    ? item === "pickup"
                      ? "bg-ink text-white"
                      : "bg-leaf text-ink"
                    : "text-graphite-500 hover:text-ink",
                )}
              >
                <span
                  className={cn(
                    "grid h-4 w-4 place-items-center rounded-full text-[9px] font-extrabold",
                    item === "pickup" ? "bg-leaf text-ink" : "bg-ink text-lime",
                  )}
                >
                  {item === "pickup" ? "A" : "B"}
                </span>
                {item === "pickup" ? labels.pickup : labels.dropoff}
              </button>
            );
          })}
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-3 bottom-3 z-[500] flex items-center justify-between gap-3">
        <span className="rounded-full bg-white/90 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-graphite-500 backdrop-blur">
          {interactive
            ? target === "pickup"
              ? labels.hintPickup
              : labels.hintDropoff
            : labels.live}
        </span>
      </div>
    </div>
  );
}
