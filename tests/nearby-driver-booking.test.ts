import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(repoRoot, "supabase", "migrations");

const normalize = (sql: string) =>
  sql.replace(/--[^\n]*/g, "").replace(/\s+/g, " ");

const sql = normalize(
  readFileSync(
    join(
      migrationsDir,
      "20261214130000_nearby_drivers_and_preferred_booking.sql",
    ),
    "utf8",
  ),
);

describe("nearby drivers and preferred-driver booking", () => {
  it("exposes a sanitised nearby-driver list to signed-in users only", () => {
    expect(sql).toMatch(
      /create or replace function public\.get_nearby_drivers\( p_lat double precision, p_lng double precision, p_service_type_id uuid \)/i,
    );
    expect(sql).toMatch(/if v_uid is null then raise exception 'Authentication required'/i);
    expect(sql).toMatch(
      /revoke all on function public\.get_nearby_drivers\([^)]*\) from public, anon/i,
    );
    expect(sql).toMatch(
      /grant execute on function public\.get_nearby_drivers\([^)]*\) to authenticated, service_role/i,
    );
  });

  it("rounds driver coordinates and never selects phone numbers", () => {
    expect(sql).toMatch(/round\( extensions\.ST_Y\(dp\.current_location::extensions\.geometry\)::numeric, 3 \)/i);
    expect(sql).toMatch(/round\( extensions\.ST_X\(dp\.current_location::extensions\.geometry\)::numeric, 3 \)/i);
    const nearby = sql.slice(
      sql.indexOf("create or replace function public.get_nearby_drivers"),
      sql.indexOf("create or replace function public.get_nearby_driver_counts"),
    );
    expect(nearby).not.toMatch(/\.phone/);
  });

  it("only lists approved, online, fresh, idle drivers with an approved vehicle", () => {
    const nearby = sql.slice(
      sql.indexOf("create or replace function public.get_nearby_drivers"),
      sql.indexOf("create or replace function public.get_nearby_driver_counts"),
    );
    expect(nearby).toMatch(/dp\.approval_status = 'approved'/);
    expect(nearby).toMatch(/dp\.availability = 'online'/);
    expect(nearby).toMatch(/dp\.location_updated_at > now\(\) - make_interval/i);
    expect(nearby).toMatch(/v\.verification_status = 'approved'/);
    expect(nearby).toMatch(/r\.status in \('accepted', 'driver_arriving', 'driver_arrived', 'in_progress'\)/);
  });

  it("accepts an optional preferred driver in request_ride", () => {
    expect(sql).toMatch(
      /drop function if exists public\.request_ride\( uuid, double precision, double precision, text, double precision, double precision, text, public\.payment_method, uuid, text \)/i,
    );
    expect(sql).toMatch(/p_preferred_driver_id uuid default null/i);
    expect(sql).toMatch(/raise exception 'Selected driver is no longer available'/i);
    expect(sql).toMatch(/where dp\.user_id = p_preferred_driver_id on conflict \(ride_id, driver_id\) do nothing/i);
    expect(sql).toMatch(/if found then v_offer_count := 1;/i);
    expect(sql).toMatch(/else v_offer_count := private\.dispatch_ride\(v_ride\.id\);/i);
    expect(sql).toMatch(
      /grant execute on function public\.request_ride\( uuid, double precision, double precision, text, double precision, double precision, text, public\.payment_method, uuid, text, uuid \)/i,
    );
  });

  it("returns the vehicle category in ride detail for live tracking", () => {
    expect(sql).toMatch(/'id', v\.id, 'category', v\.category, 'make', v\.make/i);
    expect(sql).toMatch(/'heading', dl\.heading/i);
  });

  it("approves pending driver documents when the driver is approved", () => {
    expect(sql).toMatch(/create or replace function private\.approve_driver_documents_on_approval\(\)/i);
    expect(sql).toMatch(/if new\.approval_status = 'approved' and old\.approval_status is distinct from 'approved'/i);
    expect(sql).toMatch(/update public\.driver_documents set status = 'approved'/i);
    expect(sql).toMatch(/create trigger approve_driver_documents_on_approval after update of approval_status on public\.driver_profiles/i);
  });
});
