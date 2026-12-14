/**
 * Driver document upload validation.
 *
 * The limits mirror the applied `driver-documents` storage bucket:
 *  - 10 MiB maximum object size;
 *  - JPEG, PNG, WebP or PDF only.
 *
 * The bucket remains the server-side enforcement point. These checks provide
 * immediate, consistent feedback in the browser and are unit-tested so the
 * rules cannot drift silently.
 */

export const DRIVER_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

export const DRIVER_DOCUMENT_ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

export type DriverDocumentMimeType =
  (typeof DRIVER_DOCUMENT_ALLOWED_MIME_TYPES)[number];

/**
 * Document types that describe a specific vehicle. They must carry a
 * `vehicle_id` so the reviewer can tell which vehicle they belong to.
 *
 * Source: `public.document_type` and the `vehicle_documents` compatibility view
 * in `20261203120100_platform_reconciliation.sql`.
 */
export const VEHICLE_SCOPED_DOCUMENT_TYPES = [
  "vehicle_registration",
  "vehicle_insurance",
  "vehicle_photo",
  "roadworthiness",
] as const;

export type VehicleScopedDocumentType =
  (typeof VEHICLE_SCOPED_DOCUMENT_TYPES)[number];

export function isVehicleScopedDocumentType(
  value: string,
): value is VehicleScopedDocumentType {
  return (VEHICLE_SCOPED_DOCUMENT_TYPES as readonly string[]).includes(value);
}

export function isAllowedDriverDocumentMimeType(
  value: string,
): value is DriverDocumentMimeType {
  return (DRIVER_DOCUMENT_ALLOWED_MIME_TYPES as readonly string[]).includes(
    value,
  );
}

export interface FileLike {
  name?: string;
  type: string;
  size: number;
}

export type DocumentValidationCode =
  | "empty"
  | "too_large"
  | "unsupported_type"
  | "missing_vehicle"
  | "invalid_vehicle";

export type DocumentValidationResult =
  | { ok: true }
  | { ok: false; code: DocumentValidationCode; message: string };

export interface DriverDocumentValidationInput {
  file: FileLike | null;
  documentType: string;
  vehicleId?: string | null;
  /** IDs of vehicles owned by the authenticated driver. */
  allowedVehicleIds?: readonly string[];
}

const MAX_LABEL = `${DRIVER_DOCUMENT_MAX_BYTES / (1024 * 1024)} MiB`;
const ALLOWED_LABEL = "JPEG, PNG, WebP or PDF";

export function validateDriverDocumentFile(
  input: DriverDocumentValidationInput,
): DocumentValidationResult {
  const { file, documentType, vehicleId, allowedVehicleIds } = input;

  if (!file || file.size <= 0) {
    return {
      ok: false,
      code: "empty",
      message: "Choose a non-empty file to upload.",
    };
  }

  if (file.size > DRIVER_DOCUMENT_MAX_BYTES) {
    return {
      ok: false,
      code: "too_large",
      message: `File is too large. The maximum is ${MAX_LABEL}.`,
    };
  }

  if (!isAllowedDriverDocumentMimeType(file.type)) {
    return {
      ok: false,
      code: "unsupported_type",
      message: `Unsupported file type. Use ${ALLOWED_LABEL}.`,
    };
  }

  if (isVehicleScopedDocumentType(documentType)) {
    if (!vehicleId) {
      return {
        ok: false,
        code: "missing_vehicle",
        message: "Select the vehicle this document belongs to.",
      };
    }

    if (allowedVehicleIds && !allowedVehicleIds.includes(vehicleId)) {
      return {
        ok: false,
        code: "invalid_vehicle",
        message: "The selected vehicle does not belong to your account.",
      };
    }
  }

  return { ok: true };
}
