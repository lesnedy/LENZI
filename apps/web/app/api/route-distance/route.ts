import { setDefaultResultOrder } from "node:dns";
import { NextResponse } from "next/server";

// Prefer IPv4 when a host publishes both records: the routing demo servers
// reachable from some networks stall on IPv6 long enough to trip the timeout.
setDefaultResultOrder("ipv4first");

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
 * for production traffic. Every configured provider is raced in parallel and
 * the first valid route wins, so one slow or rate-limited server does not stop
 * a passenger from seeing a fare. `ROUTING_FALLBACK_URLS` defaults to the
 * FOSSGIS OSRM instance, which serves the same data.
 */
const PRIMARY_BASE_URL = (
  process.env.ROUTING_BASE_URL ?? "https://router.project-osrm.org"
).replace(/\/+$/, "");

const FALLBACK_BASE_URLS = (
  process.env.ROUTING_FALLBACK_URLS ?? "https://routing.openstreetmap.de/routed-car"
)
  .split(",")
  .map((value) => value.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const ROUTING_BASE_URLS = Array.from(
  new Set([PRIMARY_BASE_URL, ...FALLBACK_BASE_URLS].filter(Boolean)),
);

const REQUEST_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 30 * 60 * 1000;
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

async function fetchRoute(baseUrl: string, coordinates: string): Promise<RouteEstimate> {
  const url =
    `${baseUrl}/route/v1/driving/${coordinates}` +
    "?overview=false&alternatives=false&steps=false";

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

  return {
    distanceKm: round(distance / 1000, 2),
    durationMin:
      Number.isFinite(duration) && duration > 0
        ? round(duration / 60, 1)
        : Math.max(1, round((distance / 1000 / 28) * 60, 1)),
    source: "osrm",
  };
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

  const coordinates =
    `${pickupLng},${pickupLat};${dropoffLng},${dropoffLat}`;

  try {
    const value = await Promise.any(
      ROUTING_BASE_URLS.map((baseUrl) => fetchRoute(baseUrl, coordinates)),
    );

    remember(key, value);
    return NextResponse.json(value, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    // A known pair should keep quoting even when every provider is briefly
    // unreachable; the stored road distance does not change between calls.
    if (cached) {
      return NextResponse.json(cached.value, {
        headers: { "Cache-Control": "no-store", "X-Route-Cache": "stale" },
      });
    }

    const failures =
      error instanceof AggregateError ? (error.errors as unknown[]) : [error];
    console.warn(
      "[route-distance] all routing providers failed",
      failures.map((failure) =>
        failure instanceof Error ? failure.message : String(failure),
      ),
    );

    const allTimedOut =
      failures.length > 0 &&
      failures.every(
        (failure) =>
          failure instanceof Error &&
          (failure.name === "TimeoutError" || failure.name === "AbortError"),
      );

    return NextResponse.json(
      {
        error: allTimedOut
          ? "Routing service timed out"
          : "Road distance is unavailable right now",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
