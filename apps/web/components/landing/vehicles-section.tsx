"use client";

import Link from "next/link";
import Image from "next/image";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { formatTzs } from "@lenzi/shared";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { useLanguage } from "@/providers/language-provider";

const photos = [
  {
    src: "/vehicles/boda.jpg",
    alt: "Boda boda riders waiting for passengers beside shops in a Tanzanian town",
  },
  {
    src: "/vehicles/bajaji.jpg",
    alt: "Two blue bajaji three-wheelers driving through a Tanzanian town",
  },
  {
    src: "/vehicles/car.jpg",
    alt: "Silver Toyota IST taxi parked on a gravel road in Tanzania",
  },
] as const;

const SERVICE_CODES = ["boda_boda", "bajaji", "car"] as const;

export function VehiclesSection() {
  const { copy, language } = useLanguage();
  const [rates, setRates] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    let active = true;
    supabase
      .rpc("fare_catalogue")
      .then(({ data, error }) => {
        if (!active || error || !Array.isArray(data)) return;
        const next: Record<string, number> = {};
        for (const row of data as { service_code: string; per_km: number }[]) {
          if (next[row.service_code] === undefined) {
            next[row.service_code] = row.per_km;
          }
        }
        setRates(next);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section id="vehicles" className="scroll-mt-24 bg-mist py-20 md:py-28">
      <div className="container-lenzi">
        <div className="grid gap-8 lg:grid-cols-[0.95fr_0.55fr] lg:items-end">
          <div>
            <Eyebrow>{copy.vehicles.eyebrow}</Eyebrow>
            <h2 className="mt-5 max-w-3xl text-balance text-[clamp(2.5rem,4.6vw,4rem)] font-extrabold leading-[1.02] tracking-[-0.055em]">
              {copy.vehicles.title}
            </h2>
          </div>
          <div className="max-w-sm lg:justify-self-end">
            <p className="text-[14px] leading-7 text-graphite-500">
              {copy.vehicles.body}
            </p>
            <Link
              href="/ride"
              className="mt-5 inline-flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.1em] text-deep transition-colors hover:text-ink"
            >
              {copy.vehicles.cta}
              <ArrowRight size={14} />
            </Link>
          </div>
        </div>

        <div className="mt-12 grid gap-4 md:grid-cols-3 md:gap-5">
          {copy.vehicles.items.map((vehicle, index) => (
            <article
              key={vehicle.name}
              className="group overflow-hidden rounded-[28px] border border-sage-200/80 bg-white transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_30px_70px_-40px_rgba(16,27,45,0.32)]"
            >
              <div className="relative h-[220px] overflow-hidden bg-[#EDF2F6]">
                <Image
                  src={photos[index]?.src ?? photos[0].src}
                  alt={photos[index]?.alt ?? photos[0].alt}
                  fill
                  sizes="(min-width: 768px) 33vw, 100vw"
                  className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-ink/35 via-ink/5 to-transparent" />
                <span className="absolute left-5 top-4 font-display text-[15px] italic text-white/85 drop-shadow">
                  {vehicle.number}
                </span>
                <span className="absolute right-4 top-4 rounded-full border border-white/25 bg-ink/45 px-3 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] text-white backdrop-blur">
                  {vehicle.tag}
                </span>
                {(() => {
                  const code = SERVICE_CODES[index];
                  const rate = code ? rates[code] : undefined;
                  if (rate === undefined) return null;
                  return (
                    <span className="absolute bottom-4 left-5 inline-flex items-baseline gap-1 rounded-full bg-white/95 px-3 py-1.5 shadow-sm backdrop-blur">
                      <span className="text-[13px] font-extrabold tracking-tight text-ink">
                        {formatTzs(rate, language)}
                      </span>
                      <span className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-graphite-400">
                        / km
                      </span>
                    </span>
                  );
                })()}
              </div>
              <div className="flex items-end justify-between gap-4 p-6 pt-5">
                <div>
                  <h3 className="text-[22px] font-extrabold tracking-[-0.035em]">
                    {vehicle.name}
                  </h3>
                  <p className="mt-2 max-w-[16rem] text-[12px] leading-5 text-graphite-500">
                    {vehicle.detail}
                  </p>
                </div>
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-sage-200 text-deep transition-all duration-300 group-hover:border-ink group-hover:bg-ink group-hover:text-lime">
                  <ArrowUpRight size={17} />
                </span>
              </div>
            </article>
          ))}
        </div>

        <p className="mt-5 flex items-center gap-2 text-[11px] text-graphite-400">
          <span className="h-1 w-1 rounded-full bg-leaf" />
          Each service has its own per-kilometre rate, set by the platform
          administrator for the Chunya operating area.
        </p>
        <p className="mt-2 text-[10px] text-graphite-400">
          Photos:{" "}
          <a
            href="https://commons.wikimedia.org/wiki/Category:Transport_in_Tanzania"
            target="_blank"
            rel="noreferrer noopener"
            className="underline decoration-sage-300 underline-offset-2 hover:text-deep"
          >
            Wikimedia Commons contributors
          </a>{" "}
          · CC BY-SA 4.0
        </p>
      </div>
    </section>
  );
}

export function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-3 text-[10px] font-extrabold uppercase tracking-[0.2em] text-deep">
      <span className="h-px w-7 bg-leaf" />
      {children}
    </span>
  );
}
