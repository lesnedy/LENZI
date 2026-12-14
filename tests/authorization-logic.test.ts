import { describe, expect, it } from "vitest";

/**
 * These tests model the SQL predicates with PostgreSQL three-valued logic.
 * They are not a substitute for executing the migration against a disposable
 * database, but they make the NULL-comparison defect and its fix explicit.
 *
 * In SQL, `value <> NULL` is NULL and an `IF NULL THEN ...` branch does not
 * execute. `IS DISTINCT FROM` is NULL-safe.
 */

type Uuid = string | null;
type SqlBool = boolean | null;

interface Ride {
  passengerId: Uuid;
  driverId: Uuid;
  status:
    | "searching"
    | "accepted"
    | "driver_arriving"
    | "driver_arrived"
    | "in_progress"
    | "completed"
    | "cancelled"
    | "no_driver_found";
}

const passengerA = "00000000-0000-0000-0000-00000000000a";
const passengerB = "00000000-0000-0000-0000-00000000000b";
const driverA = "00000000-0000-0000-0000-0000000000da";
const driverB = "00000000-0000-0000-0000-0000000000db";
const owner = "00000000-0000-0000-0000-0000000000f0";

function sqlNot(value: SqlBool): SqlBool {
  return value === null ? null : !value;
}

function sqlAnd(...values: SqlBool[]): SqlBool {
  if (values.some((value) => value === false)) return false;
  if (values.some((value) => value === null)) return null;
  return true;
}

/** SQL `a <> b`; any NULL operand yields NULL. */
function sqlNotEquals(left: Uuid, right: Uuid): SqlBool {
  if (left === null || right === null) return null;
  return left !== right;
}

/** SQL `a IS DISTINCT FROM b`; NULL is treated as a value. */
function sqlIsDistinctFrom(left: Uuid, right: Uuid): boolean {
  return left !== right;
}

/** An IF branch executes only when the condition is exactly TRUE. */
function sqlIf(condition: SqlBool): boolean {
  return condition === true;
}

/**
 * Old cancel_ride:
 *   IF NOT owner AND uid <> passenger AND uid <> driver THEN reject
 */
function oldCanCancel(uid: Uuid, ride: Ride, isOwner: boolean): boolean {
  if (uid === null) return false;
  const rejects = sqlAnd(
    sqlNot(isOwner),
    sqlNotEquals(uid, ride.passengerId),
    sqlNotEquals(uid, ride.driverId),
  );
  return !sqlIf(rejects);
}

/**
 * New cancel_ride:
 *   IF NOT owner AND uid IS DISTINCT FROM passenger
 *      AND uid IS DISTINCT FROM driver THEN reject
 */
function newCanCancel(uid: Uuid, ride: Ride, isOwner: boolean): boolean {
  if (uid === null) return false;
  const rejects = sqlAnd(
    sqlNot(isOwner),
    sqlIsDistinctFrom(uid, ride.passengerId),
    sqlIsDistinctFrom(uid, ride.driverId),
  );
  return !sqlIf(rejects);
}

function ride(overrides: Partial<Ride>): Ride {
  return {
    passengerId: passengerA,
    driverId: null,
    status: "searching",
    ...overrides,
  };
}

/** Old driver lifecycle check: IF driver_id <> uid THEN reject. */
function oldCanDrive(uid: Uuid, target: Ride): boolean {
  if (uid === null) return false;
  return !sqlIf(sqlNotEquals(target.driverId, uid));
}

/** New driver lifecycle check: explicit NULL guard + IS DISTINCT FROM. */
function newCanDrive(uid: Uuid, target: Ride): boolean {
  if (uid === null) return false;
  return !sqlIsDistinctFrom(target.driverId, uid);
}

describe("cancel_ride authorization model", () => {
  it("old predicate reproduces the searching-ride bypass", () => {
    const searching = ride({ passengerId: passengerA, driverId: null });
    // Passenger B is not a participant, but the NULL driver comparison means
    // the rejection branch is not taken.
    expect(oldCanCancel(passengerB, searching, false)).toBe(true);
  });

  it("passenger A cannot cancel passenger B's searching ride", () => {
    const searching = ride({ passengerId: passengerB, driverId: null });
    expect(newCanCancel(passengerA, searching, false)).toBe(false);
  });

  it("NULL driver_id does not bypass the passenger ownership check", () => {
    const searching = ride({ passengerId: passengerA, driverId: null });
    expect(newCanCancel(passengerB, searching, false)).toBe(false);
    expect(newCanCancel(passengerA, searching, false)).toBe(true);
  });

  it("the passenger and assigned driver keep legitimate cancellation access", () => {
    const searching = ride({ passengerId: passengerA, driverId: null });
    expect(newCanCancel(passengerA, searching, false)).toBe(true);

    const accepted = ride({
      passengerId: passengerA,
      driverId: driverA,
      status: "accepted",
    });
    expect(newCanCancel(passengerA, accepted, false)).toBe(true);
    expect(newCanCancel(driverA, accepted, false)).toBe(true);
    expect(newCanCancel(driverB, accepted, false)).toBe(false);
    expect(newCanCancel(passengerB, accepted, false)).toBe(false);
  });

  it("platform owners retain cancellation access", () => {
    const inProgress = ride({
      passengerId: passengerA,
      driverId: driverA,
      status: "in_progress",
    });
    expect(newCanCancel(owner, inProgress, true)).toBe(true);
  });

  it("anonymous callers are rejected by the explicit null guard", () => {
    expect(newCanCancel(null, ride({}), false)).toBe(false);
  });
});

describe("driver lifecycle authorization model", () => {
  it("old predicate can allow an unrelated caller when driver_id is NULL", () => {
    const unassigned = ride({ driverId: null, status: "accepted" });
    expect(oldCanDrive(passengerB, unassigned)).toBe(true);
  });

  it("the assigned driver can act and an unrelated driver cannot", () => {
    const accepted = ride({
      driverId: driverA,
      status: "accepted",
    });
    expect(newCanDrive(driverA, accepted)).toBe(true);
    expect(newCanDrive(driverB, accepted)).toBe(false);
    expect(newCanDrive(passengerA, accepted)).toBe(false);
  });

  it("a NULL driver_id never authorizes an unrelated caller", () => {
    const unassigned = ride({ driverId: null, status: "accepted" });
    expect(newCanDrive(driverB, unassigned)).toBe(false);
    expect(newCanDrive(passengerA, unassigned)).toBe(false);
  });

  it("anonymous callers are rejected before any ride comparison", () => {
    expect(newCanDrive(null, ride({ driverId: driverA, status: "accepted" }))).toBe(
      false,
    );
  });
});
