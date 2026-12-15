import type {
  Alert, Attribution, BoardEntry, LatLon, Mode, Provenance, Stop, Trip, Vehicle,
} from '../domain/types.js';

/** What a region's source really provides. The feature resolver derives availability from this, never from wishes. */
export type Capability =
  | 'vehiclePositions' | 'journeys' | 'alerts' | 'platformChanges'
  | 'delayReason' | 'formation' | 'minTransferTimes' | 'realtimeTripUpdates';

export interface RegionInfo {
  id: string;
  name: string;
  countries: string[];
  modes: Mode[];
  provenance: Provenance;
  attribution: Attribution[];
}

export interface BoardQuery { stopId: string; kind: 'departures' | 'arrivals'; at: Date; limit: number }

export interface RegionAdapter {
  readonly region: RegionInfo;
  readonly capabilities: ReadonlySet<Capability>;
  /** When the upstream realtime data was last produced (not when we fetched it). Undefined = unknown. */
  feedAsOf(): Promise<Date | undefined>;
  searchStops(q: string, o?: { near?: LatLon; limit?: number }): Promise<Stop[]>;
  nearbyStops(p: LatLon, radiusM: number, limit?: number): Promise<Stop[]>;
  getStop(id: string): Promise<Stop | undefined>;
  board(q: BoardQuery): Promise<BoardEntry[]>;
  trip(tripId: string): Promise<Trip | undefined>;
  /** Trips currently running or about to run: input to the delay-history sampler. */
  activeTrips(at: Date): Promise<Trip[]>;
  /** Only implement if the source really supplies transfer times (e.g. GTFS transfers.txt). */
  minTransferSec?(stopId: string): Promise<number | undefined>;
  vehicle?(tripId: string): Promise<Vehicle | null>;
  alerts?(scope: { stopId?: string; routeId?: string }): Promise<Alert[]>;
}

export class NotConfiguredError extends Error {
  constructor(what: string) { super(`${what} is not configured`); this.name = 'NotConfiguredError'; }
}
