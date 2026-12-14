import { describe, expect, it } from "vitest";
import {
  DRIVER_DOCUMENT_ALLOWED_MIME_TYPES,
  DRIVER_DOCUMENT_MAX_BYTES,
  isVehicleScopedDocumentType,
  validateDriverDocumentFile,
} from "../apps/web/lib/documents/validation";

const allowedFile = {
  name: "national-id.pdf",
  type: "application/pdf",
  size: 1024,
};

describe("driver document validation", () => {
  it("matches the applied storage bucket limits", () => {
    expect(DRIVER_DOCUMENT_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect([...DRIVER_DOCUMENT_ALLOWED_MIME_TYPES]).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
    ]);
  });

  it("classifies vehicle-scoped document types", () => {
    for (const type of [
      "vehicle_registration",
      "vehicle_insurance",
      "vehicle_photo",
      "roadworthiness",
    ]) {
      expect(isVehicleScopedDocumentType(type), type).toBe(true);
    }
    for (const type of ["national_id", "driving_licence", "profile_photo"]) {
      expect(isVehicleScopedDocumentType(type), type).toBe(false);
    }
  });

  it("accepts a valid PDF", () => {
    expect(
      validateDriverDocumentFile({
        file: allowedFile,
        documentType: "national_id",
      }),
    ).toEqual({ ok: true });
  });

  it("accepts each allowed MIME type", () => {
    for (const type of DRIVER_DOCUMENT_ALLOWED_MIME_TYPES) {
      expect(
        validateDriverDocumentFile({
          file: { name: "file", type, size: 1024 },
          documentType: "national_id",
        }),
        type,
      ).toEqual({ ok: true });
    }
  });

  it("rejects an empty file", () => {
    const result = validateDriverDocumentFile({
      file: { name: "empty.pdf", type: "application/pdf", size: 0 },
      documentType: "national_id",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("empty");
  });

  it("rejects an unsupported MIME type even if the extension looks valid", () => {
    const result = validateDriverDocumentFile({
      file: { name: "malware.pdf", type: "application/x-msdownload", size: 1024 },
      documentType: "national_id",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("unsupported_type");
  });

  it("rejects a file over 10 MiB", () => {
    const result = validateDriverDocumentFile({
      file: {
        name: "huge.pdf",
        type: "application/pdf",
        size: DRIVER_DOCUMENT_MAX_BYTES + 1,
      },
      documentType: "national_id",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("too_large");
  });

  it("accepts a file exactly at the 10 MiB limit", () => {
    expect(
      validateDriverDocumentFile({
        file: {
          name: "limit.pdf",
          type: "application/pdf",
          size: DRIVER_DOCUMENT_MAX_BYTES,
        },
        documentType: "national_id",
      }),
    ).toEqual({ ok: true });
  });

  it("requires a vehicle for vehicle-scoped documents", () => {
    const result = validateDriverDocumentFile({
      file: allowedFile,
      documentType: "vehicle_registration",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("missing_vehicle");
  });

  it("rejects a vehicle that does not belong to the driver", () => {
    const result = validateDriverDocumentFile({
      file: allowedFile,
      documentType: "vehicle_registration",
      vehicleId: "vehicle-other",
      allowedVehicleIds: ["vehicle-owned"],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("invalid_vehicle");
  });

  it("accepts a vehicle-scoped document with an owned vehicle", () => {
    expect(
      validateDriverDocumentFile({
        file: allowedFile,
        documentType: "vehicle_registration",
        vehicleId: "vehicle-owned",
        allowedVehicleIds: ["vehicle-owned"],
      }),
    ).toEqual({ ok: true });
  });

  it("does not require a vehicle for identity and licence documents", () => {
    for (const type of ["national_id", "driving_licence"]) {
      expect(
        validateDriverDocumentFile({
          file: allowedFile,
          documentType: type,
          vehicleId: null,
          allowedVehicleIds: [],
        }),
        type,
      ).toEqual({ ok: true });
    }
  });
});
