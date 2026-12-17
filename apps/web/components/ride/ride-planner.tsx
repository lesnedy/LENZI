"use client";

import type { LatLng, RideStatus, VehicleCategory } from "@lenzi/shared";
import { formatDistance, formatTzs, relativeMinutes } from "@lenzi/shared";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Banknote,
  Check,
  CircleAlert,
  Crosshair,
  Loader2,
  MapPin,
  Phone,
  RefreshCw,
  ShieldCheck,
  Star,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChunyaMap } from "@/components/ride/chunya-map";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { cn } from "@/lib/utils";

type Language = "sw" | "en";

interface ServiceTypeRow {
  id: string;
  code: VehicleCategory;
  name_sw: string;
  name_en: string;
  description_sw: string;
  description_en: string;
  seats: number;
}

interface QuoteBreakdown {
  baseFare: number;
  perKm?: number;
  minimumFare?: number;
  distanceFare: number;
  timeFare: number;
  subtotal: number;
  discount: number;
  total: number;
  minimumApplied: boolean;
}

interface FareRate {
  service_code: VehicleCategory;
  per_km: number;
  minimum_fare: number;
  currency: string;
}

interface Quote {
  serviceTypeId: string;
  operatingAreaId: string;
  distanceKm: number;
  durationMinutes: number;
  estimateSource: string;
  total: number;
  fareBreakdown: QuoteBreakdown;
}

interface NearbyDriver {
  driver_id: string;
  display_name: string;
  vehicle_id: string;
  category: VehicleCategory;
  make: string | null;
  model: string | null;
  color: string | null;
  plate_number: string;
  rating: number | null;
  total_trips: number;
  distance_km: number;
  eta_minutes: number;
  lat: number;
  lng: number;
}

interface RideDetail {
  id: string;
  status: RideStatus;
  pickup: { lat: number; lng: number; address: string };
  dropoff: { lat: number; lng: number; address: string };
  estimatedDistanceKm: number | null;
  estimatedDurationMinutes: number | null;
  fareBreakdown: (QuoteBreakdown & { commissionAmount?: number }) | null;
  estimatedFare: number | null;
  finalFare: number | null;
  paymentMethod: string;
  paymentStatus: string | null;
  paymentAmount: number | null;
  paymentPaidAt: string | null;
  cancellationFee: number | null;
  counterpart: {
    fullName: string | null;
    phone: string | null;
    // The driver-facing payload omits rating and totalTrips, so keep these optional.
    rating?: number | null;
    totalTrips?: number | null;
    vehicle: {
      category?: VehicleCategory;
      make: string | null;
      model: string | null;
      color: string | null;
      plateNumber: string | null;
    } | null;
  } | null;
  driverLocation: { lat: number; lng: number; heading?: number | null; recordedAt?: string } | null;
  events: { eventType: string; toStatus: string | null; createdAt: string }[];
}

const SERVICE_PHOTOS: Record<
  VehicleCategory,
  { src: string; alt: string }
> = {
  boda_boda: {
    src: "/vehicles/boda.jpg",
    alt: "Boda boda riders waiting for passengers in a Tanzanian town",
  },
  bajaji: {
    src: "/vehicles/bajaji.jpg",
    alt: "Bajaji three-wheelers driving through a Tanzanian town",
  },
  car: {
    src: "/vehicles/car.jpg",
    alt: "A taxi car parked on a road in Tanzania",
  },
};

const SERVICE_ACCENT: Record<VehicleCategory, string> = {
  boda_boda: "bg-leaf text-ink",
  bajaji: "bg-[#F6C445] text-ink",
  car: "bg-forest-500 text-white",
};

const CATEGORY_NAME: Record<VehicleCategory, { sw: string; en: string }> = {
  boda_boda: { sw: "Boda Boda", en: "Boda Boda" },
  bajaji: { sw: "Bajaji", en: "Bajaji" },
  car: { sw: "Gari", en: "Car" },
};

const APPROACH_ROAD_FACTOR = 1.35;
const APPROACH_SPEED_KMH = 28;

function distanceKmBetween(from: LatLng, to: LatLng): number {
  const radius = 6371;
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * radius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatNearbyDistance(distanceKm: number): string {
  if (distanceKm < 1) return `${Math.max(50, Math.round(distanceKm * 1000))} m`;
  return `${distanceKm.toFixed(1)} km`;
}

const FALLBACK_SERVICES: ServiceTypeRow[] = [
  {
    id: "boda",
    code: "boda_boda",
    name_sw: "Boda Boda",
    name_en: "Boda Boda",
    description_sw: "Haraka kwa safari fupi na barabara nyembamba.",
    description_en: "Fast for short trips and narrow streets.",
    seats: 1,
  },
  {
    id: "bajaji",
    code: "bajaji",
    name_sw: "Bajaji",
    name_en: "Bajaji",
    description_sw: "Nafasi ya kati kwa safari za mjini.",
    description_en: "The middle ground for town trips.",
    seats: 3,
  },
  {
    id: "car",
    code: "car",
    name_sw: "Magari",
    name_en: "Cars",
    description_sw: "Faraja zaidi kwa familia na mizigo.",
    description_en: "More comfort for families and luggage.",
    seats: 4,
  },
];

const STATUS_COPY: Record<RideStatus, { sw: string; en: string; note: { sw: string; en: string } }> = {
  requested: {
    sw: "Ombi limepokelewa",
    en: "Request received",
    note: { sw: "Tunatafuta dereva.", en: "We are finding a driver." },
  },
  searching: {
    sw: "Tunatafuta dereva",
    en: "Finding your driver",
    note: {
      sw: "Madereva waliokaribu wanapokea ombi lako.",
      en: "Nearby drivers are receiving your request.",
    },
  },
  accepted: {
    sw: "Dereva amepatikana",
    en: "Driver assigned",
    note: { sw: "Dereva wako anaandaa safari.", en: "Your driver is preparing the ride." },
  },
  driver_arriving: {
    sw: "Dereva anakuja",
    en: "Driver on the way",
    note: { sw: "Fuatilia dereva hadi mahali ulipo.", en: "Track your driver to the pickup point." },
  },
  driver_arrived: {
    sw: "Dereva amefika",
    en: "Driver has arrived",
    note: { sw: "Karibu. Thibitisha chombo kabla ya kuanza.", en: "Check the vehicle before you start." },
  },
  in_progress: {
    sw: "Safari inaendelea",
    en: "Ride in progress",
    note: { sw: "Fika salama.", en: "Travel safely." },
  },
  completed: {
    sw: "Safari imekamilika",
    en: "Ride completed",
    note: { sw: "Asante kwa kutumia LENZI.", en: "Thank you for riding with LENZI." },
  },
  cancelled: {
    sw: "Safari imeghairiwa",
    en: "Ride cancelled",
    note: { sw: "Safari hii imeghairiwa.", en: "This ride has been cancelled." },
  },
  no_driver_found: {
    sw: "Hakuna dereva",
    en: "No driver found",
    note: {
      sw: "Hakuna dereva aliyepatikana karibu. Jaribu tena.",
      en: "No nearby driver was available. Please try again.",
    },
  },
  disputed: {
    sw: "Inachunguzwa",
    en: "Under review",
    note: { sw: "Timu ya msaada inachunguza safari hii.", en: "Support is reviewing this ride." },
  },
};

export function RidePlanner() {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const [language, setLanguage] = useState<Language>("sw");
  const [userId, setUserId] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);
  const [services, setServices] = useState<ServiceTypeRow[]>(supabase ? [] : FALLBACK_SERVICES);
  const [servicesState, setServicesState] = useState<"loading" | "ready" | "unavailable">(
    supabase ? "loading" : "unavailable",
  );
  const [serviceId, setServiceId] = useState<string>("");
  const [rates, setRates] = useState<Partial<Record<VehicleCategory, FareRate>>>({});
  const [pickup, setPickup] = useState<LatLng | null>(null);
  const [dropoff, setDropoff] = useState<LatLng | null>(null);
  const [pickupAddress, setPickupAddress] = useState("");
  const [dropoffAddress, setDropoffAddress] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteState, setQuoteState] = useState<"idle" | "loading" | "error">("idle");
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteAttempt, setQuoteAttempt] = useState(0);
  const [promo, setPromo] = useState("");
  const [ride, setRide] = useState<RideDetail | null>(null);
  const [nearbyDrivers, setNearbyDrivers] = useState<NearbyDriver[]>([]);
  const [nearbyState, setNearbyState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [preferredDriverId, setPreferredDriverId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const t = language === "sw" ? SW : EN;

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      setUserId(data.user?.id ?? null);
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase
      .from("service_types")
      .select("id, code, name_sw, name_en, description_sw, description_en, seats")
      .eq("active", true)
      .order("sort_order")
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !data || data.length === 0) {
          setServicesState("unavailable");
          setServices(FALLBACK_SERVICES);
          return;
        }
        setServices(data as ServiceTypeRow[]);
        setServiceId((current) => current || (data[0] as ServiceTypeRow).id);
        setServicesState("ready");
      });
    return () => {
      active = false;
    };
  }, [supabase]);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase
      .rpc("fare_catalogue")
      .then(({ data, error }) => {
        if (!active || error || !Array.isArray(data)) return;
        const next: Partial<Record<VehicleCategory, FareRate>> = {};
        for (const row of data as FareRate[]) {
          if (!next[row.service_code]) next[row.service_code] = row;
        }
        setRates(next);
      });
    return () => {
      active = false;
    };
  }, [supabase]);

  const loadRide = useCallback(
    async (rideId: string) => {
      if (!supabase) return;
      const { data, error } = await supabase.rpc("get_ride_detail", {
        p_ride_id: rideId,
      });
      if (!error && data) {
        setRide(data as RideDetail);
      }
    },
    [supabase],
  );

  const refreshRide = useCallback(
    async (rideId: string) => {
      if (!supabase) return;
      setRefreshing(true);
      setActionError(null);
      try {
        const { data, error } = await supabase.rpc("get_ride_detail", {
          p_ride_id: rideId,
        });
        if (error) {
          setActionError(error.message);
          return;
        }
        if (data) setRide(data as RideDetail);
      } finally {
        setRefreshing(false);
      }
    },
    [supabase],
  );

  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    supabase
      .from("rides")
      .select("id")
      .eq("passenger_id", userId)
      .in("status", [
        "requested",
        "searching",
        "accepted",
        "driver_arriving",
        "driver_arrived",
        "in_progress",
      ])
      .order("requested_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (active && data?.id) {
          void loadRide(data.id);
        }
      });
    return () => {
      active = false;
    };
  }, [supabase, userId, loadRide]);

  useEffect(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (!ride || ["completed", "cancelled", "no_driver_found"].includes(ride.status)) {
      return;
    }
    pollRef.current = setInterval(() => {
      void loadRide(ride.id);
    }, 6000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [ride, loadRide]);

  useEffect(() => {
    if (!supabase || !userId || !pickup || !serviceId || ride) return;

    let active = true;
    const loadNearby = async () => {
      const { data, error } = await supabase.rpc("get_nearby_drivers", {
        p_lat: pickup.lat,
        p_lng: pickup.lng,
        p_service_type_id: serviceId,
      });
      if (!active) return;
      if (error) {
        setNearbyState("error");
        setNearbyDrivers([]);
        return;
      }
      const rows = (data as NearbyDriver[] | null) ?? [];
      setNearbyDrivers(rows);
      setNearbyState("ready");
      setPreferredDriverId((current) =>
        current && rows.some((row) => row.driver_id === current) ? current : null,
      );
    };
    void loadNearby();
    const timer = setInterval(() => void loadNearby(), 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [supabase, userId, pickup, serviceId, ride]);

  useEffect(() => {
    if (!supabase || !pickup || !dropoff || !serviceId || servicesState !== "ready") return;

    let active = true;
    const timer = setTimeout(async () => {
      setQuoteState("loading");
      setQuoteError(null);
      setQuote(null);

      // Fare must follow the distance a vehicle actually drives. The browser
      // asks our server route for the routed distance, then the fare engine
      // prices it; straight-line displacement is only a sanity bound in SQL.
      const params = new URLSearchParams({
        pickupLat: String(pickup.lat),
        pickupLng: String(pickup.lng),
        dropoffLat: String(dropoff.lat),
        dropoffLng: String(dropoff.lng),
      });

      const loadRoute = async () => {
        try {
          const response = await fetch(`/api/route-distance?${params.toString()}`, {
            cache: "no-store",
          });
          if (!response.ok) return null;
          const route = (await response.json()) as {
            distanceKm?: unknown;
            durationMin?: unknown;
          };
          if (typeof route.distanceKm !== "number" || !Number.isFinite(route.distanceKm)) {
            return null;
          }
          return {
            distanceKm: route.distanceKm,
            durationMin:
              typeof route.durationMin === "number" && Number.isFinite(route.durationMin)
                ? route.durationMin
                : null,
          };
        } catch {
          return null;
        }
      };

      // Public routing servers are occasionally slow. Retry once before
      // giving up, then offer a manual retry in the fare panel.
      let route = await loadRoute();
      if (!route && active) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        if (active) route = await loadRoute();
      }
      if (!active) return;

      if (!route) {
        setQuote(null);
        setQuoteState("error");
        setQuoteError(language === "sw" ? SW.routeUnavailable : EN.routeUnavailable);
        return;
      }

      const { data, error } = await supabase.rpc("quote_ride", {
        p_service_type_id: serviceId,
        p_pickup_lat: pickup.lat,
        p_pickup_lng: pickup.lng,
        p_dropoff_lat: dropoff.lat,
        p_dropoff_lng: dropoff.lng,
        p_route_distance_km: route.distanceKm,
        p_route_duration_min: route.durationMin,
      });
      if (!active) return;
      if (error) {
        setQuote(null);
        setQuoteState("error");
        setQuoteError(error.message);
        return;
      }
      setQuote(data as Quote);
      setQuoteState("idle");
    }, 450);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [supabase, pickup, dropoff, serviceId, servicesState, language, quoteAttempt]);

  function useMyLocation() {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError(t.geoUnsupported);
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setPickup({
          lat: Number(position.coords.latitude.toFixed(5)),
          lng: Number(position.coords.longitude.toFixed(5)),
        });
        setPickupAddress(t.gpsAddress);
        setLocating(false);
      },
      () => {
        setGeoError(t.geoDenied);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  function pickPoint(point: LatLng, target: "pickup" | "dropoff") {
    if (target === "pickup") {
      setPickup(point);
      setPickupAddress(`${t.pinnedAddress} (${point.lat}, ${point.lng})`);
      setGeoError(null);
      return;
    }
    setDropoff(point);
    setDropoffAddress(`${t.pinnedAddress} (${point.lat}, ${point.lng})`);
  }

  async function requestRide() {
    if (!supabase || !quote || !pickup || !dropoff) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const { data, error } = await supabase.rpc("request_ride", {
        p_service_type_id: serviceId,
        p_pickup_lat: pickup.lat,
        p_pickup_lng: pickup.lng,
        p_pickup_address: pickupAddress,
        p_dropoff_lat: dropoff.lat,
        p_dropoff_lng: dropoff.lng,
        p_dropoff_address: dropoffAddress,
        p_route_distance_km: quote.distanceKm,
        p_route_duration_min: quote.durationMinutes,
        p_payment_method: "cash",
        p_client_request_id: crypto.randomUUID(),
        p_promotion_code: promo.trim() || null,
        p_preferred_driver_id: preferredDriverId,
      });
      if (error) {
        if (error.message.includes("Selected driver is no longer available")) {
          setActionError(t.driverGone);
          setPreferredDriverId(null);
        } else if (error.message.includes("You already have an active ride")) {
          setActionError(t.activeRideExists);
        } else {
          setActionError(error.message);
        }
        return;
      }
      setRide(data as RideDetail);
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelRide() {
    if (!supabase || !ride) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const { data, error } = await supabase.rpc("cancel_ride", {
        p_ride_id: ride.id,
        p_reason: "Cancelled by passenger in web app",
      });
      if (error) {
        setActionError(error.message);
        return;
      }
      setRide(data as RideDetail);
    } finally {
      setSubmitting(false);
    }
  }

  async function confirmCashPayment() {
    if (!supabase || !ride) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const { error } = await supabase.rpc("confirm_cash_payment", {
        p_ride_id: ride.id,
      });
      if (error) {
        setActionError(error.message);
        return;
      }
      await loadRide(ride.id);
    } finally {
      setSubmitting(false);
    }
  }

  function resetRide() {
    setRide(null);
    setQuote(null);
    setDropoff(null);
    setDropoffAddress("");
    setPromo("");
    setPreferredDriverId(null);
  }

  function selectService(id: string) {
    setServiceId(id);
    setPreferredDriverId(null);
    setActionError(null);
  }

  const selected = services.find((service) => service.id === serviceId) ?? services[0];
  const preferredDriver =
    nearbyDrivers.find((driver) => driver.driver_id === preferredDriverId) ?? null;
  const mapDrivers = nearbyDrivers.map((driver) => ({
    id: driver.driver_id,
    lat: driver.lat,
    lng: driver.lng,
    category: driver.category,
    label: `${driver.display_name} · ${CATEGORY_NAME[driver.category][language]} · ${formatNearbyDistance(driver.distance_km)}`,
  }));

  return (
    <div className="bg-mist pb-20 pt-10 sm:pt-14">
      <div className="container-lenzi">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-sage-300 bg-white px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-graphite-500">
              <span className="h-1.5 w-1.5 rounded-full bg-leaf" />
              {t.eyebrow}
            </span>
            <h1 className="mt-4 text-3xl font-extrabold tracking-[-0.035em] text-ink sm:text-[42px] sm:leading-[1.05]">
              {t.title}
            </h1>
            <p className="mt-3 max-w-xl text-[15px] leading-7 text-graphite-500">{t.subtitle}</p>
          </div>
          <div className="flex rounded-full border border-sage-300 bg-white p-0.5 text-[11px] font-extrabold uppercase">
            {(["sw", "en"] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setLanguage(item)}
                aria-pressed={language === item}
                className={cn(
                  "rounded-full px-3 py-2",
                  language === item ? "bg-ink text-white" : "text-graphite-500",
                )}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        {!isSupabaseConfigured && (
          <Notice tone="amber" title={t.notConfiguredTitle}>
            {t.notConfiguredBody}
          </Notice>
        )}

        {servicesState === "unavailable" && isSupabaseConfigured && (
          <Notice tone="amber" title={t.catalogueUnavailableTitle}>
            {t.catalogueUnavailableBody}
          </Notice>
        )}

        {!authReady ? (
          <div className="mt-10 grid place-items-center rounded-3xl border border-sage-200 bg-white py-24">
            <Loader2 className="animate-spin text-deep" />
          </div>
        ) : ride ? (
          <RideStatusPanel
            ride={ride}
            language={language}
            onRefresh={() => void refreshRide(ride.id)}
            refreshing={refreshing}
            onCancel={cancelRide}
            onConfirmCash={confirmCashPayment}
            onReset={resetRide}
            busy={submitting}
            error={actionError}
          />
        ) : (
          <div className="mt-8 grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
            <section className="rounded-3xl border border-sage-200 bg-white p-5 sm:p-7">
              <StepHeader index="01" title={t.routeTitle} />

              <div className="mt-5 space-y-4">
                <div className="relative rounded-2xl border border-sage-200 bg-sage-50/60 p-4">
                  <div className="flex items-start gap-3">
                    <span className="mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-leaf/15 text-deep">
                      <span className="h-2 w-2 rounded-full bg-leaf" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-graphite-400">
                        {t.pickupLabel}
                      </p>
                      <input
                        value={pickupAddress}
                        onChange={(event) => setPickupAddress(event.target.value)}
                        placeholder={t.pickupPlaceholder}
                        className="mt-1 w-full bg-transparent text-sm font-semibold text-ink outline-none placeholder:font-normal placeholder:text-graphite-400"
                      />
                      <p className="mt-1 text-[11px] text-graphite-400">
                        {pickup
                          ? `${pickup.lat.toFixed(4)}, ${pickup.lng.toFixed(4)}`
                          : t.noPickup}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={useMyLocation}
                      disabled={locating}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-sage-300 bg-white px-3 py-2 text-[11px] font-bold text-deep hover:border-ink"
                    >
                      {locating ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Crosshair size={13} />
                      )}
                      {t.locate}
                    </button>
                  </div>
                  {geoError && (
                    <p className="mt-2 pl-10 text-[11px] leading-5 text-amber-700">{geoError}</p>
                  )}
                </div>

                <div className="relative rounded-2xl border border-sage-200 p-4">
                  <div className="flex items-start gap-3">
                    <span className="mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink text-lime">
                      <MapPin size={14} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-graphite-400">
                        {t.dropoffLabel}
                      </p>
                      <input
                        value={dropoffAddress}
                        onChange={(event) => setDropoffAddress(event.target.value)}
                        placeholder={t.dropoffPlaceholder}
                        className="mt-1 w-full bg-transparent text-sm font-semibold text-ink outline-none placeholder:font-normal placeholder:text-graphite-400"
                      />
                      <p className="mt-1 text-[11px] text-graphite-400">
                        {dropoff
                          ? `${dropoff.lat.toFixed(4)}, ${dropoff.lng.toFixed(4)}`
                          : t.noDropoff}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-6">
                <StepHeader index="02" title={t.chooseTitle} />
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  {services.map((service) => {
                    const active = service.id === serviceId;
                    const rate = rates[service.code];
                    const photo = SERVICE_PHOTOS[service.code] ?? SERVICE_PHOTOS.boda_boda;
                    return (
                      <button
                        key={service.id}
                        type="button"
                        onClick={() => selectService(service.id)}
                        disabled={servicesState !== "ready"}
                        aria-pressed={active}
                        className={cn(
                          "group relative overflow-hidden rounded-3xl border bg-white text-left transition-all duration-300",
                          active
                            ? "border-ink shadow-float ring-2 ring-ink/10"
                            : "border-sage-200 hover:-translate-y-1 hover:border-sage-400 hover:shadow-float",
                          servicesState !== "ready" && "cursor-not-allowed opacity-60",
                        )}
                      >
                        <div className="relative h-28 overflow-hidden bg-forest-50">
                          <Image
                            src={photo.src}
                            alt={photo.alt}
                            fill
                            sizes="(min-width: 640px) 30vw, 100vw"
                            className={cn(
                              "object-cover transition-transform duration-700 ease-out",
                              active ? "scale-105" : "group-hover:scale-105",
                            )}
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-ink/80 via-ink/15 to-transparent" />
                          <span className="absolute left-2.5 top-2.5 rounded-full bg-white/90 px-2 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] text-ink backdrop-blur">
                            {service.seats} {language === "sw" ? "abiria" : "seats"}
                          </span>
                          {active && (
                            <span className="absolute right-2.5 top-2.5 grid h-6 w-6 place-items-center rounded-full bg-leaf text-ink shadow-sm">
                              <Check size={13} strokeWidth={3.5} />
                            </span>
                          )}
                          <span className="absolute bottom-2.5 left-2.5 inline-flex items-baseline gap-1 rounded-full bg-ink/85 px-2.5 py-1 text-white backdrop-blur">
                            <span className="text-[13px] font-extrabold tracking-tight">
                              {rate ? formatTzs(rate.per_km, language) : "—"}
                            </span>
                            <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-white/60">
                              / km
                            </span>
                          </span>
                        </div>
                        <div className="p-4">
                          <span className="block text-[15px] font-extrabold tracking-[-0.01em] text-ink">
                            {language === "sw" ? service.name_sw : service.name_en}
                          </span>
                          <span className="mt-1 block text-[11px] leading-[1.45] text-graphite-500">
                            {language === "sw" ? service.description_sw : service.description_en}
                          </span>
                        </div>
                        <span
                          className={cn(
                            "absolute inset-x-0 bottom-0 h-1 transition-colors",
                            active ? "bg-leaf" : "bg-transparent",
                          )}
                        />
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 flex items-center gap-2 px-1 text-[11px] text-graphite-400">
                  <span className="h-1 w-1 shrink-0 rounded-full bg-leaf" />
                  {language === "sw"
                    ? "Bei kwa kilomita; kila huduma ina kiwango chake cha chini cha kilomita moja."
                    : "Price per kilometre; each service has its own one-kilometre minimum."}
                </p>
              </div>

              <div className="mt-6">
                <StepHeader index="03" title={t.paymentTitle} />
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="flex items-start gap-3 rounded-2xl border border-ink bg-white p-4">
                    <Banknote size={18} className="mt-0.5 text-deep" />
                    <div>
                      <p className="text-sm font-bold text-ink">{t.cash}</p>
                      <p className="mt-0.5 text-[11px] leading-4 text-graphite-500">{t.cashNote}</p>
                    </div>
                    <Check size={16} className="ml-auto text-deep" />
                  </div>
                  <div className="rounded-2xl border border-dashed border-sage-300 bg-sage-50/60 p-4 opacity-70">
                    <p className="text-sm font-bold text-graphite-500">{t.mobileMoney}</p>
                    <p className="mt-0.5 text-[11px] leading-4 text-graphite-400">{t.mobileNote}</p>
                  </div>
                </div>
              </div>

              <label className="mt-6 block">
                <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.16em] text-graphite-400">
                  {t.promo}
                </span>
                <input
                  value={promo}
                  onChange={(event) => setPromo(event.target.value.toUpperCase())}
                  placeholder={t.promoPlaceholder}
                  className="h-11 w-full rounded-xl border border-sage-300 bg-white px-3 text-sm font-semibold uppercase tracking-wide text-ink outline-none focus:border-ink"
                />
              </label>
            </section>

            <section className="space-y-5">
              <ChunyaMap
                pickup={pickup}
                dropoff={dropoff}
                drivers={userId ? mapDrivers : []}
                onPick={pickPoint}
                language={language}
                className="h-[320px] sm:h-[360px]"
              />
              <p className="flex items-start gap-2 px-1 text-[11px] leading-5 text-graphite-400">
                <MapPin size={13} className="mt-0.5 shrink-0" />
                {t.mapHint}
              </p>

              {userId && pickup && (
                <div className="rounded-3xl border border-sage-200 bg-white p-5 sm:p-6">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-extrabold text-ink">{t.nearbyTitle}</h2>
                      <p className="mt-0.5 text-[11px] text-graphite-400">{t.nearbyNote}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-leaf/15 px-2.5 py-1 text-[11px] font-extrabold text-deep">
                      {nearbyDrivers.length}
                    </span>
                  </div>

                  <div className="mt-4 space-y-2">
                    <button
                      type="button"
                      onClick={() => setPreferredDriverId(null)}
                      aria-pressed={preferredDriverId === null}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors",
                        preferredDriverId === null
                          ? "border-ink bg-ink text-white"
                          : "border-sage-200 bg-white text-ink hover:border-sage-400",
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block text-[12px] font-extrabold">{t.nearbyAny}</span>
                        <span
                          className={cn(
                            "mt-0.5 block text-[10px]",
                            preferredDriverId === null ? "text-white/65" : "text-graphite-400",
                          )}
                        >
                          {t.nearbyAnyNote}
                        </span>
                      </span>
                      {preferredDriverId === null && (
                        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-leaf text-ink">
                          <Check size={12} strokeWidth={3.5} />
                        </span>
                      )}
                    </button>

                    {nearbyState === "loading" && nearbyDrivers.length === 0 && (
                      <p className="flex items-center gap-2 px-1 py-2 text-[11px] text-graphite-400">
                        <Loader2 size={12} className="animate-spin" />
                        {t.nearbyLoading}
                      </p>
                    )}
                    {nearbyState === "error" && nearbyDrivers.length === 0 && (
                      <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] leading-5 text-amber-900">
                        {t.nearbyError}
                      </p>
                    )}
                    {nearbyState === "ready" && nearbyDrivers.length === 0 && (
                      <p className="rounded-xl border border-dashed border-sage-300 bg-sage-50/60 px-3 py-3 text-[11px] leading-5 text-graphite-500">
                        {t.nearbyEmpty}
                      </p>
                    )}

                    {nearbyDrivers.map((driver) => {
                      const active = preferredDriverId === driver.driver_id;
                      return (
                        <button
                          key={driver.driver_id}
                          type="button"
                          onClick={() => setPreferredDriverId(driver.driver_id)}
                          aria-pressed={active}
                          className={cn(
                            "flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors",
                            active
                              ? "border-ink bg-leaf/10 ring-2 ring-ink/10"
                              : "border-sage-200 bg-white hover:border-sage-400",
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            <span
                              className={cn(
                                "grid h-9 w-9 shrink-0 place-items-center rounded-full text-[12px] font-extrabold",
                                SERVICE_ACCENT[driver.category],
                              )}
                            >
                              {driver.display_name.slice(0, 1).toUpperCase()}
                            </span>
                            <span className="min-w-0">
                              <span className="flex items-center gap-1.5">
                                <span className="truncate text-[12px] font-extrabold text-ink">
                                  {driver.display_name}
                                </span>
                                {driver.rating !== null && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-graphite-500">
                                    <Star size={10} className="fill-amber-400 text-amber-400" />
                                    {driver.rating.toFixed(1)}
                                  </span>
                                )}
                              </span>
                              <span className="mt-0.5 block truncate text-[10px] text-graphite-400">
                                {CATEGORY_NAME[driver.category][language]} ·{" "}
                                {[driver.make, driver.model, driver.color]
                                  .filter(Boolean)
                                  .join(" ") || t.vehiclePending}{" "}
                                · {driver.plate_number}
                              </span>
                            </span>
                          </span>
                          <span className="shrink-0 text-right">
                            <span className="block text-[11px] font-extrabold text-ink">
                              {formatNearbyDistance(driver.distance_km)}
                            </span>
                            <span className="mt-0.5 block text-[10px] text-graphite-400">
                              ~{driver.eta_minutes} {t.minutes}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="rounded-3xl border border-sage-200 bg-white p-5 sm:p-6">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="text-sm font-extrabold text-ink">{t.summaryTitle}</h2>
                  {quoteState === "loading" && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-graphite-400">
                      <Loader2 size={12} className="animate-spin" />
                      {t.calculating}
                    </span>
                  )}
                </div>

                {quote ? (
                  <>
                    <div className="mt-4 flex items-end justify-between gap-4">
                      <div>
                        <p className="font-display text-4xl leading-none tracking-[-0.02em] text-ink">
                          {formatTzs(quote.total, language)}
                        </p>
                        <p className="mt-1.5 text-[11px] text-graphite-400">
                          {formatDistance(quote.distanceKm, language)} ·{" "}
                          {relativeMinutes(quote.durationMinutes, language)} · {t.estimate}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.14em] shadow-sm",
                          selected ? SERVICE_ACCENT[selected.code] : "bg-leaf/10 text-deep",
                        )}
                      >
                        {selected
                          ? language === "sw"
                            ? selected.name_sw
                            : selected.name_en
                          : ""}
                      </span>
                    </div>

                    <dl className="mt-4 space-y-2 border-t border-sage-100 pt-4 text-[12px]">
                      {quote.fareBreakdown.baseFare > 0 && (
                        <Row
                          label={t.base}
                          value={formatTzs(quote.fareBreakdown.baseFare, language)}
                        />
                      )}
                      <Row
                        label={
                          quote.fareBreakdown.perKm
                            ? `${quote.distanceKm.toFixed(1)} km × ${formatTzs(
                                quote.fareBreakdown.perKm,
                                language,
                              )}`
                            : `${t.distance} · ${quote.distanceKm.toFixed(1)} km`
                        }
                        value={formatTzs(quote.fareBreakdown.distanceFare, language)}
                      />
                      {quote.fareBreakdown.timeFare > 0 && (
                        <Row
                          label={t.time}
                          value={formatTzs(quote.fareBreakdown.timeFare, language)}
                        />
                      )}
                      {quote.fareBreakdown.minimumApplied && (
                        <p className="text-[11px] text-graphite-400">{t.minimumApplied}</p>
                      )}
                      <div className="flex items-center justify-between border-t border-sage-100 pt-2 text-sm font-extrabold text-ink">
                        <span>{t.total}</span>
                        <span>{formatTzs(quote.fareBreakdown.total, language)}</span>
                      </div>
                    </dl>
                    {quote.fareBreakdown.perKm ? (
                      <p className="mt-2 text-[11px] text-graphite-400">
                        {language === "sw" ? "Kiwango" : "Rate"}:{" "}
                        {formatTzs(quote.fareBreakdown.perKm, language)} / km
                        {quote.fareBreakdown.minimumFare
                          ? ` · ${language === "sw" ? "kiwango cha chini" : "minimum"} ${formatTzs(
                              quote.fareBreakdown.minimumFare,
                              language,
                            )}`
                          : ""}
                      </p>
                    ) : null}
                    <p className="mt-3 text-[11px] leading-4 text-graphite-400">{t.fareNote}</p>
                  </>
                ) : quoteState === "error" ? (
                  <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] leading-5 text-amber-900">
                    <p>{quoteError ?? t.quoteFailed}</p>
                    <button
                      type="button"
                      onClick={() => setQuoteAttempt((attempt) => attempt + 1)}
                      className="mt-2 inline-flex h-9 items-center gap-2 rounded-full border border-amber-300 bg-white px-4 text-[11px] font-extrabold text-amber-900 hover:border-amber-500"
                    >
                      <RefreshCw size={12} />
                      {t.retryQuote}
                    </button>
                  </div>
                ) : (
                  <div className="mt-4 rounded-2xl border border-dashed border-sage-300 bg-sage-50/60 px-4 py-6 text-center text-[12px] leading-5 text-graphite-500">
                    {pickup && dropoff ? t.quoteWaiting : t.quotePrompt}
                  </div>
                )}

                {actionError && (
                  <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] leading-5 text-red-700">
                    {actionError}
                  </p>
                )}

                {preferredDriver && (
                  <p className="mt-3 rounded-xl border border-leaf/50 bg-leaf/10 px-3 py-2 text-[11px] font-semibold text-deep">
                    {t.selectedDriver}: {preferredDriver.display_name} ·{" "}
                    {CATEGORY_NAME[preferredDriver.category][language]} ·{" "}
                    {preferredDriver.plate_number}
                  </p>
                )}

                {!userId ? (
                  <Link
                    href="/auth/login?next=/ride"
                    className="mt-5 inline-flex h-13 w-full items-center justify-center gap-2 rounded-full bg-ink text-sm font-bold text-white hover:bg-forest-800"
                  >
                    {t.signInToBook}
                    <ArrowRight size={16} />
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={requestRide}
                    disabled={
                      submitting ||
                      !quote ||
                      !pickup ||
                      !dropoff ||
                      !pickupAddress.trim() ||
                      !dropoffAddress.trim() ||
                      servicesState !== "ready"
                    }
                    className="mt-5 inline-flex h-13 w-full items-center justify-center gap-2 rounded-full bg-leaf text-sm font-bold text-ink transition-all hover:bg-deep hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submitting ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        {t.requesting}
                      </>
                    ) : (
                      <>
                        {t.confirm}
                        <ArrowRight size={16} />
                      </>
                    )}
                  </button>
                )}
                <p className="mt-3 flex items-start gap-1.5 text-[10px] leading-4 text-graphite-400">
                  <ShieldCheck size={12} className="mt-0.5 shrink-0" />
                  {t.confirmNote}
                </p>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function RideStatusPanel({
  ride,
  language,
  onRefresh,
  refreshing,
  onCancel,
  onConfirmCash,
  onReset,
  busy,
  error,
}: {
  ride: RideDetail;
  language: Language;
  onRefresh: () => void;
  refreshing: boolean;
  onCancel: () => void;
  onConfirmCash: () => void;
  onReset: () => void;
  busy: boolean;
  error: string | null;
}) {
  const t = language === "sw" ? SW : EN;
  const status = STATUS_COPY[ride.status];
  const terminal = ["completed", "cancelled", "no_driver_found"].includes(ride.status);
  const active = !terminal;
  const fare = ride.finalFare ?? ride.estimatedFare;
  const paymentStatusLabel =
    ride.paymentStatus === "paid"
      ? t.paymentPaid
      : ride.paymentStatus === "pending"
        ? t.paymentPending
        : ride.paymentStatus ?? t.cash;
  const approachKm = ride.driverLocation
    ? distanceKmBetween(ride.driverLocation, ride.pickup)
    : null;
  const approachMinutes =
    approachKm === null
      ? null
      : Math.max(
          1,
          Math.ceil((approachKm * APPROACH_ROAD_FACTOR) / APPROACH_SPEED_KMH * 60),
        );
  const driverComing = ride.status === "accepted" || ride.status === "driver_arriving";
  const driverCategory = ride.counterpart?.vehicle?.category ?? null;

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1fr]">
      <section className="rounded-3xl border border-sage-200 bg-white p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span
              className={cn(
                "inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.16em]",
                ride.status === "completed"
                  ? "bg-leaf/10 text-deep"
                  : ride.status === "cancelled" || ride.status === "no_driver_found"
                    ? "bg-red-50 text-red-600"
                    : "bg-ink text-lime",
              )}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-current" />
              {language === "sw" ? status.sw : status.en}
            </span>
            <h2 className="mt-4 text-2xl font-extrabold tracking-[-0.02em] text-ink">
              {language === "sw" ? status.note.sw : status.note.en}
            </h2>
            <p className="mt-2 text-[12px] text-graphite-400">
              {t.rideId}: {ride.id.slice(0, 8).toUpperCase()}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label={t.refresh}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-sage-300 px-3 text-[11px] font-bold text-graphite-500 hover:border-ink hover:text-deep disabled:opacity-60"
          >
            {refreshing ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <RefreshCw size={15} />
            )}
            {t.refresh}
          </button>
        </div>

        <div className="mt-6 space-y-4">
          <Leg
            tone="leaf"
            label={t.pickupLabel}
            address={ride.pickup.address}
          />
          <Leg
            tone="ink"
            label={t.dropoffLabel}
            address={ride.dropoff.address}
          />
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <Stat label={t.fareLabel} value={fare ? formatTzs(fare, language) : "—"} />
          <Stat label={t.paymentLabel} value={`${t.cash} · ${paymentStatusLabel}`} />
        </div>

        {ride.status === "completed" && ride.paymentMethod === "cash" && (
          <div className="mt-4">
            {ride.paymentStatus === "paid" ? (
              <p className="flex items-center gap-2 rounded-xl bg-leaf/10 px-3 py-2.5 text-[12px] font-semibold text-deep">
                <Check size={14} />
                {t.paymentConfirmed}{" "}
                {formatTzs(Number(ride.paymentAmount ?? fare ?? 0), language)}
              </p>
            ) : (
              <button
                type="button"
                onClick={onConfirmCash}
                disabled={busy}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-leaf text-[13px] font-bold text-ink hover:bg-deep hover:text-white disabled:opacity-60"
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Banknote size={14} />}
                {t.confirmPaidDriver}
              </button>
            )}
          </div>
        )}

        {ride.counterpart && (
          <div className="mt-6 rounded-2xl border border-sage-200 bg-sage-50/60 p-4">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-graphite-400">
              {t.yourDriver}
            </p>
            <div className="mt-2 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-extrabold text-ink">
                  {ride.counterpart.fullName ?? t.driverFallback}
                </p>
                <p className="mt-0.5 text-[11px] text-graphite-500">
                  {[
                    ride.counterpart.vehicle?.make,
                    ride.counterpart.vehicle?.model,
                    ride.counterpart.vehicle?.color,
                  ]
                    .filter(Boolean)
                    .join(" · ") || t.vehiclePending}
                </p>
                {ride.counterpart.vehicle?.plateNumber && (
                  <p className="mt-1 inline-flex rounded bg-ink px-2 py-0.5 text-[11px] font-bold tracking-wider text-lime">
                    {ride.counterpart.vehicle.plateNumber}
                  </p>
                )}
              </div>
              <div className="text-right">
                {typeof ride.counterpart.rating === "number" && (
                  <p className="inline-flex items-center gap-1 text-sm font-bold text-ink">
                    <Star size={13} className="fill-amber-400 text-amber-400" />
                    {ride.counterpart.rating.toFixed(1)}
                  </p>
                )}
                {ride.counterpart.phone && (
                  <a
                    href={`tel:${ride.counterpart.phone}`}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-2 text-[11px] font-bold text-white"
                  >
                    <Phone size={12} />
                    {t.call}
                  </a>
                )}
              </div>
            </div>
          </div>
        )}

        {error && (
          <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] leading-5 text-red-700">
            {error}
          </p>
        )}

        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          {active && ["requested", "searching", "accepted", "driver_arriving", "driver_arrived"].includes(ride.status) && (
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-red-200 px-5 text-[13px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <X size={14} />}
              {t.cancelRide}
            </button>
          )}
          {terminal && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[13px] font-bold text-white hover:bg-forest-800"
            >
              {t.bookAnother}
              <ArrowRight size={14} />
            </button>
          )}
          {ride.status === "in_progress" && (
            <p className="rounded-xl bg-sage-50 px-4 py-3 text-[11px] leading-5 text-graphite-500">
              {t.inProgressNote}
            </p>
          )}
        </div>
      </section>

      <section className="space-y-5">
        {driverComing && (
          <div className="rounded-2xl border border-leaf/60 bg-leaf/10 px-4 py-3.5">
            <p className="text-sm font-extrabold text-deep">{t.driverComing}</p>
            {approachKm !== null && approachMinutes !== null ? (
              <p className="mt-1 text-[12px] font-semibold text-ink">
                {t.driverAway}: {formatNearbyDistance(approachKm)} · {t.approx}{" "}
                {approachMinutes} {t.minutes}
              </p>
            ) : (
              <p className="mt-1 text-[12px] leading-5 text-graphite-500">
                {t.locationPending}
              </p>
            )}
          </div>
        )}
        {ride.status === "driver_arrived" && (
          <div className="rounded-2xl border border-ink bg-ink px-4 py-3.5 text-white">
            <p className="text-sm font-extrabold text-lime">{t.driverHere}</p>
            <p className="mt-1 text-[12px] leading-5 text-white/70">
              {t.driverHereNote}
            </p>
          </div>
        )}

        <ChunyaMap
          pickup={{ lat: ride.pickup.lat, lng: ride.pickup.lng }}
          dropoff={{ lat: ride.dropoff.lat, lng: ride.dropoff.lng }}
          driverLocation={ride.driverLocation}
          driverHeading={ride.driverLocation?.heading ?? null}
          driverCategory={driverCategory}
          language={language}
          className="h-[340px]"
        />
        {ride.driverLocation && (
          <p className="px-1 text-[10px] leading-4 text-graphite-400">
            {t.driverPositionNote}
          </p>
        )}
        <div className="rounded-3xl border border-sage-200 bg-white p-5">
          <h3 className="text-sm font-extrabold text-ink">{t.timeline}</h3>
          <ol className="mt-4 space-y-3">
            {ride.events.map((event) => (
              <li key={`${event.eventType}-${event.createdAt}`} className="flex gap-3">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-leaf" />
                <div>
                  <p className="text-[12px] font-semibold text-ink">
                    {event.toStatus
                      ? (language === "sw"
                          ? STATUS_COPY[event.toStatus as RideStatus]?.sw
                          : STATUS_COPY[event.toStatus as RideStatus]?.en) ??
                        event.eventType
                      : event.eventType}
                  </p>
                  <p className="text-[10px] text-graphite-400">
                    {new Date(event.createdAt).toLocaleString(
                      language === "sw" ? "sw-TZ" : "en-TZ",
                    )}
                  </p>
                </div>
              </li>
            ))}
            {ride.events.length === 0 && (
              <li className="text-[12px] text-graphite-400">{t.noEvents}</li>
            )}
          </ol>
        </div>
      </section>
    </div>
  );
}

function StepHeader({ index, title }: { index: string; title: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="font-display text-lg italic text-deep">{index}</span>
      <h2 className="text-sm font-extrabold tracking-[-0.01em] text-ink">{title}</h2>
      <span className="h-px flex-1 bg-sage-100" />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-graphite-500">
      <dt>{label}</dt>
      <dd className="font-semibold text-ink">{value}</dd>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-sage-200 px-3 py-3">
      <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-graphite-400">
        {label}
      </p>
      <p className="mt-1 text-[13px] font-bold text-ink">{value}</p>
    </div>
  );
}

function Leg({ tone, label, address }: { tone: "leaf" | "ink"; label: string; address: string }) {
  return (
    <div className="flex items-start gap-3">
      <span
        className={cn(
          "mt-1 h-2.5 w-2.5 shrink-0 rounded-full",
          tone === "leaf" ? "bg-leaf ring-4 ring-leaf/15" : "bg-ink ring-4 ring-ink/10",
        )}
      />
      <div>
        <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-graphite-400">
          {label}
        </p>
        <p className="mt-0.5 text-[13px] font-semibold leading-5 text-ink">{address || "—"}</p>
      </div>
    </div>
  );
}

function Notice({
  tone,
  title,
  children,
}: {
  tone: "amber" | "red";
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "mt-6 flex items-start gap-3 rounded-2xl border px-4 py-3.5",
        tone === "amber"
          ? "border-amber-200 bg-amber-50 text-amber-900"
          : "border-red-200 bg-red-50 text-red-800",
      )}
    >
      <CircleAlert size={16} className="mt-0.5 shrink-0" />
      <div>
        <p className="text-[13px] font-bold">{title}</p>
        <p className="mt-0.5 text-[12px] leading-5 opacity-80">{children}</p>
      </div>
    </div>
  );
}

const SW = {
  eyebrow: "Chunya · Safari ya moja kwa moja",
  title: "Sema unakwenda wapi. Bei inakuja kwanza.",
  subtitle:
    "Chagua mahali pa kuanzia na unakokwenda. Mfumo huhesabu na kuthibitisha bei kabla ya ombi kutumwa kwa dereva.",
  notConfiguredTitle: "Supabase haijawekwa",
  notConfiguredBody:
    "Weka NEXT_PUBLIC_SUPABASE_URL na NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY kwenye apps/web/.env.local ili kuwezesha maombi halisi.",
  catalogueUnavailableTitle: "Orodha ya huduma haijasomwa",
  catalogueUnavailableBody:
    "Hifadhidata haijawa tayari au muunganisho umeshindikana. Hakikisha migrations zimewekwa kwenye mradi wa Supabase.",
  routeTitle: "Safari yako",
  pickupLabel: "Mahali ulipo",
  dropoffLabel: "Unakwenda wapi",
  pickupPlaceholder: "Mfano: Chunya mjini",
  dropoffPlaceholder: "Chagua kwenye ramani au andika mahali",
  noPickup: "Bado hakuna mahali pa kuanzia",
  noDropoff: "Bado hakuna mahali pa mwisho",
  locate: "Nitumie eneo langu",
  gpsAddress: "Eneo langu la sasa (GPS)",
  pinnedAddress: "Mahali nilichagua kwenye ramani",
  geoUnsupported: "Kifaa hiki hakitumii huduma ya eneo.",
  geoDenied: "Ruhusa ya eneo imekataliwa. Weka mahali kwa mkono au chagua kwenye ramani.",
  routeUnavailable:
    "Umbali wa barabara haupatikani kwa sasa. Bei haiwezi kuhesabiwa; jaribu tena baada ya muda mfupi.",
  chooseTitle: "Chagua aina ya safari",
  paymentTitle: "Njia ya malipo",
  cash: "Pesa taslimu",
  cashNote: "Unalipa dereva baada ya safari kukamilika.",
  mobileMoney: "Pesa za simu",
  mobileNote: "Inahitaji mtoa huduma wa malipo aliyeidhinishwa. Bado haijawashwa.",
  promo: "Nambari ya ofa (si lazima)",
  promoPlaceholder: "MFANO: LENZI10",
  summaryTitle: "Muhtasari wa bei",
  calculating: "Tunahesabu…",
  estimate: "makadirio ya mfumo",
  base: "Bei ya kuanzia",
  distance: "Umbali",
  time: "Muda",
  total: "Jumla",
  minimumApplied: "Bei ya chini zaidi ya safari imetumika.",
  fareNote: "Bei hii inatoka kwa kanuni za eneo lililoidhinishwa. Malipo ya kusubiri yanaweza kuongezwa.",
  quotePrompt: "Weka mahali pa kuanzia na mwisho ili kuona bei.",
  quoteWaiting: "Tunatafuta kanuni ya bei kwa eneo hili…",
  quoteFailed: "Bei haikuweza kuhesabiwa kwa eneo hili.",
  retryQuote: "Jaribu tena",
  signInToBook: "Ingia ili kuomba safari",
  confirm: "Thibitisha safari",
  requesting: "Tunatuma ombi…",
  confirmNote:
    "Ombi litaenda kwa dereva uliyemchagua; kama hakuna aliyechaguliwa, kwa madereva waliothibitishwa waliokaribu. Hakuna malipo yanayotozwa sasa.",
  mapHint: "Gusa ramani kuweka kuanzia (A) na unakokwenda (B). Mfumo huhesabu umbali na bei kwa kila kilomita.",
  nearbyTitle: "Madereva waliokaribu",
  nearbyNote:
    "Waliothibitishwa, mtandaoni, karibu na mahali ulipo. Chagua mmoja au tumia chaguo la kawaida.",
  nearbyAny: "Yeyote aliye karibu",
  nearbyAnyNote: "Ombi linaenda kwa dereva aliye karibu zaidi kwanza.",
  nearbyLoading: "Tunatafuta madereva waliokaribu…",
  nearbyError: "Orodha ya madereva waliokaribu haikuweza kupatikana.",
  nearbyEmpty:
    "Hakuna dereva aliye mtandaoni karibu sasa. Ombi lako linaweza kusubiri dereva afikiepo.",
  selectedDriver: "Dereva uliyemchagua",
  minutes: "dk",
  driverGone:
    "Dereva uliyemchagua hapatikani sasa. Chagua mwingine au tumia chaguo la kawaida.",
  activeRideExists:
    "Una safari inayoendelea. Kamilisha au ghairi kabla ya kuomba nyingine.",
  driverComing: "Dereva anakuja",
  driverHere: "Dereva amefika mahali ulipo",
  driverHereNote: "Thibitisha namba ya chombo kabla ya kuanza safari.",
  driverAway: "Dereva yuko karibu na mahali ulipo",
  approx: "takriban",
  locationPending: "Dereva hajatuma eneo lake bado. Utaona anapokaribia.",
  rideId: "Namba ya safari",
  refresh: "Sasisha",
  fareLabel: "Bei",
  paymentLabel: "Malipo",
  paymentPaid: "imelipwa",
  paymentPending: "inasubiri",
  paymentConfirmed: "Malipo yamethibitishwa:",
  confirmPaidDriver: "Thibitisha nimemlipa dereva",
  yourDriver: "Dereva wako",
  driverFallback: "Dereva wa LENZI",
  vehiclePending: "Taarifa za chombo zitathibitishwa",
  call: "Piga simu",
  cancelRide: "Ghairi safari",
  bookAnother: "Omba safari nyingine",
  inProgressNote: "Safari inaendelea. Kwa usaidizi wa dharura, wasiliana na msaada wa LENZI.",
  driverPosition: "Eneo la dereva",
  driverPositionNote: "Eneo linasasishwa na dereva wakati wa safari.",
  timeline: "Matukio ya safari",
  noEvents: "Hakuna matukio bado.",
};

const EN: typeof SW = {
  eyebrow: "Chunya · Direct booking",
  title: "Say where you're going. See the price first.",
  subtitle:
    "Set your pickup and destination. The platform calculates and validates the fare before your request reaches a driver.",
  notConfiguredTitle: "Supabase is not configured",
  notConfiguredBody:
    "Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in apps/web/.env.local to enable live requests.",
  catalogueUnavailableTitle: "Service catalogue unavailable",
  catalogueUnavailableBody:
    "The database is not ready or the connection failed. Confirm the migrations have been applied to the Supabase project.",
  routeTitle: "Your ride",
  pickupLabel: "Pickup",
  dropoffLabel: "Destination",
  pickupPlaceholder: "e.g. Chunya town",
  dropoffPlaceholder: "Pick a point on the map or type a place",
  noPickup: "No pickup point yet",
  noDropoff: "No destination yet",
  locate: "Use my location",
  gpsAddress: "My current location (GPS)",
  pinnedAddress: "Pinned on map",
  geoUnsupported: "This device does not support location services.",
  geoDenied: "Location permission was denied. Enter a place manually or pick it on the map.",
  routeUnavailable:
    "Road distance is unavailable right now, so the fare cannot be calculated. Try again shortly.",
  chooseTitle: "Choose your ride",
  paymentTitle: "Payment method",
  cash: "Cash",
  cashNote: "Pay the driver when the ride is complete.",
  mobileMoney: "Mobile money",
  mobileNote: "Requires an approved payment provider. Not enabled yet.",
  promo: "Promo code (optional)",
  promoPlaceholder: "E.G. LENZI10",
  summaryTitle: "Fare summary",
  calculating: "Calculating…",
  estimate: "platform estimate",
  base: "Base fare",
  distance: "Distance",
  time: "Time",
  total: "Total",
  minimumApplied: "The minimum fare for this service applies.",
  fareNote: "This fare comes from the approved area's fare rule. Waiting time may be added.",
  quotePrompt: "Set a pickup and destination to see the fare.",
  quoteWaiting: "Looking up the fare rule for this area…",
  quoteFailed: "A fare could not be calculated for this area.",
  retryQuote: "Try again",
  signInToBook: "Sign in to request a ride",
  confirm: "Confirm ride",
  requesting: "Sending request…",
  confirmNote:
    "Your request goes to the driver you chose, or to nearby verified drivers if you did not pick one. No payment is taken now.",
  mapHint: "Tap the map to set the start (A) and destination (B). The platform calculates distance and fare per kilometre.",
  nearbyTitle: "Nearby drivers",
  nearbyNote:
    "Verified, online drivers near your pickup. Pick one or let LENZI choose the closest.",
  nearbyAny: "Any nearby driver",
  nearbyAnyNote: "The request goes to the closest available driver first.",
  nearbyLoading: "Looking for nearby drivers…",
  nearbyError: "The nearby driver list could not be loaded.",
  nearbyEmpty:
    "No driver is online nearby right now. Your request can still wait for a driver.",
  selectedDriver: "Chosen driver",
  minutes: "min",
  driverGone:
    "The driver you chose is no longer available. Pick another or use the default.",
  activeRideExists:
    "You already have an active ride. Complete or cancel it before booking another.",
  driverComing: "Driver on the way",
  driverHere: "Driver has arrived at your pickup",
  driverHereNote: "Confirm the plate number before the ride starts.",
  driverAway: "Driver is near your pickup",
  approx: "approx.",
  locationPending:
    "The driver has not shared a location yet. You will see them as they approach.",
  rideId: "Ride number",
  refresh: "Refresh",
  fareLabel: "Fare",
  paymentLabel: "Payment",
  paymentPaid: "paid",
  paymentPending: "pending",
  paymentConfirmed: "Payment confirmed:",
  confirmPaidDriver: "Confirm I paid the driver",
  yourDriver: "Your driver",
  driverFallback: "LENZI driver",
  vehiclePending: "Vehicle details will be confirmed",
  call: "Call",
  cancelRide: "Cancel ride",
  bookAnother: "Book another ride",
  inProgressNote: "Ride in progress. For urgent help, contact LENZI support.",
  driverPosition: "Driver position",
  driverPositionNote: "The driver updates this position during the ride.",
  timeline: "Ride timeline",
  noEvents: "No events yet.",
};
