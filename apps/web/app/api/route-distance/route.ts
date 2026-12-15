import { NextResponse } from "next/server";

/**
 * Server-side road-distance lookup.
 *
 * Fares are priced from the distance a vehicle actually drives, not the
 * straight line between two points. The browser calls this route with the
 * pickup and drop-off, and the route queries a routing engine. Keeping the
 * call on the server means the routing base URL (and any future API key) is
 * never shipped to the browser, and the response can be cached in one place.
 *
 * OSRM's public demo server is the default because it needs no key. Set
 * `ROUTING_BASE_URL` to a self-hosted or commercial OSRM-compatible endpoint
 * for production traffic.
 */
const ROUTING_BASE_URL = (
  process.env.ROUTING_BASE_URL ?? "https://router.project-osrm.org"
).replace(/\/+$/, "");

const REQUEST_TIMEOUT_MS = 7000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_LIMIT = 500;

type RouteEstimate = {
  distanceKm: number;
  durationMin: number;
  source: "osrm";
};

const cache = new Map<string, { expiresAt: number; value: RouteEstimate }>();

function parseCoordinate(value: string | null, min: number, max: number) {
  if (value === null || value.trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

function round(value: number, decimals: number) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function remember(key: string, value: RouteEstimate) {
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const pickupLat = parseCoordinate(params.get("pickupLat"), -90, 90);
  const pickupLng = parseCoordinate(params.get("pickupLng"), -180, 180);
  const dropoffLat = parseCoordinate(params.get("dropoffLat"), -90, 90);
  const dropoffLng = parseCoordinate(params.get("dropoffLng"), -180, 180);

  if (
    pickupLat === null ||
    pickupLng === null ||
    dropoffLat === null ||
    dropoffLng === null
  ) {
    return NextResponse.json(
      { error: "Valid pickup and dropoff coordinates are required" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const key = [pickupLat, pickupLng, dropoffLat, dropoffLng]
    .map((value) => value.toFixed(5))
    .join(",");
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json(cached.value, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  const url =
    `${ROUTING_BASE_URL}/route/v1/driving/` +
    `${pickupLng},${pickupLat};${dropoffLng},${dropoffLat}` +
    "?overview=false&alternatives=false&steps=false";

  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      throw new Error(`Routing service returned ${response.status}`);
    }

    const payload = (await response.json()) as {
      code?: string;
      routes?: { distance?: number; duration?: number }[];
    };
    const route = payload.routes?.[0];

    if (payload.code !== "Ok" || !route) {
      throw new Error("Routing service found no route");
    }

    const distance = Number(route.distance);
    const duration = Number(route.duration);
    if (!Number.isFinite(distance) || distance <= 0) {
      throw new Error("Routing service returned an invalid distance");
    }

    const value: RouteEstimate = {
      distanceKm: round(distance / 1000, 2),
      durationMin: Number.isFinite(duration) && duration > 0
        ? round(duration / 60, 1)
        : Math.max(1, round((distance / 1000 / 28) * 60, 1)),
      source: "osrm",
    };

    remember(key, value);
    return NextResponse.json(value, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message =
      error instanceof Error && error.name === "TimeoutError"
        ? "Routing service timed out"
        : "Road distance is unavailable right now";
    return NextResponse.json(
      { error: message },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
