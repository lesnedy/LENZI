-- ===========================================================================
-- LENZI - require vehicle_id for vehicle-scoped driver documents
--
-- STATUS: PREPARED, NOT APPLIED.
--
-- Background:
--   20261203120100_platform_reconciliation.sql added the nullable
--   public.driver_documents.vehicle_id column, the ownership trigger
--   private.validate_document_vehicle(), and the vehicle_documents view.
--   That trigger validates a supplied vehicle_id but does not require one.
--
-- This migration closes that gap for new writes:
--   * vehicle_registration, vehicle_insurance, vehicle_photo and
--     roadworthiness documents must carry a vehicle_id;
--   * identity and licence documents remain vehicle-independent;
--   * existing rows are not rewritten or validated, so legacy documents are
--     left intact;
--   * admin review updates (status changes) do not touch document_type or
--     vehicle_id and therefore do not fire this trigger.
--
-- No table, column, row or policy is dropped. No data is modified.
-- ===========================================================================

create or replace function private.require_vehicle_for_vehicle_document()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.document_type in (
    'vehicle_registration',
    'vehicle_insurance',
    'vehicle_photo',
    'roadworthiness'
  ) and new.vehicle_id is null then
    raise exception 'vehicle_id is required for % documents', new.document_type
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists require_vehicle_for_vehicle_document on public.driver_documents;
create trigger require_vehicle_for_vehicle_document
  before insert or update of document_type, vehicle_id on public.driver_documents
  for each row execute function private.require_vehicle_for_vehicle_document();

revoke all on function private.require_vehicle_for_vehicle_document() from public, anon, authenticated;
grant execute on function private.require_vehicle_for_vehicle_document() to service_role;

comment on function private.require_vehicle_for_vehicle_document() is
  'Rejects new vehicle-scoped driver documents that do not reference a vehicle.';
