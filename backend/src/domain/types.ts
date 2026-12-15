// Mode-agnostic domain model, shaped after GTFS. All instants are UTC ISO-8601 strings;
// display always uses the *stop's* IANA timezone (Stop.timezone), never the device's.

export type Mode = 'rail' | 'bus' | 'tram' | 'metro' | 'ferry';
export const ALL_MODES: readonly Mode[] = ['rail', 'bus', 'tram', 'metro', 'ferry'];

export type Provenance = 'live' | 'mock';

export interface LatLon { lat: number; lon: number }

export interface Operator { id: string; name: string; country: string }

export interface Stop {
  id: string;               // namespaced: "<region>:<local id>"
  name: string;             // full Unicode, as published
  lat: number;
  lon: number;
  timezone: string;         // IANA, per station
  country: string;          // ISO 3166-1 alpha-2
  parentId?: string;
  platformCode?: string;
  modes: Mode[];
}

export interface Route {
  id: string;
  mode: Mode;
  shortName: string;
  longName?: string;
  operatorId: string;
  color?: string;           // hex, from the feed when it has one
  textColor?: string;
  category?: string;        // IC, ICE, S, R ...
}

export type StopStatus = 'scheduled' | 'cancelled' | 'skipped' | 'added';

export interface StopTime {
  stopId: string;
  sequence: number;
  scheduledArrival?: string;
  scheduledDeparture?: string;
  predictedArrival?: string;     // present only if the feed supplied realtime for it
  predictedDeparture?: string;
  scheduledPlatform?: string;
  predictedPlatform?: string;
  status: StopStatus;
}

export interface Trip {
  id: string;
  routeId: string;
  route: Route;
  headsign: string;
  serviceDate: string;           // YYYY-MM-DD in the first stop's timezone
  cancelled: boolean;
  stopTimes: StopTime[];
  realtime: boolean;             // did the feed carry any realtime for this trip?
}

export type DelayClass = 'onTime' | 'minor' | 'major' | 'cancelled' | 'unknown';

export interface BoardEntry {
  tripId: string;
  serviceDate: string;
  route: Route;
  headsign: string;
  stopId: string;
  sequence: number;
  kind: 'departure' | 'arrival';
  scheduled: string;
  predicted?: string;
  delaySeconds?: number;         // undefined when no realtime: never 0-filled
  delayClass: DelayClass;
  status: StopStatus;
  scheduledPlatform?: string;
  platform?: string;             // predicted if known else scheduled; undefined if neither
  platformChanged: boolean;
}

export interface Vehicle {
  tripId: string;
  position?: LatLon;
  bearing?: number;
  source: 'reported' | 'interpolated';
  updatedAt: string;
}

export interface Alert {
  id: string;
  cause?: string;
  effect?: string;
  header: Record<string, string>;
  body?: Record<string, string>;
  affectedStops: string[];
  affectedRoutes: string[];
}

// ---- feature availability -------------------------------------------------
export type FeatureId =
  | 'reliability' | 'connectionRisk' | 'passport' | 'standHere'
  | 'delayReason' | 'journeyComplete' | 'crossBorder' | 'vehiclePosition' | 'journeys';
export type FeatureStatus = 'available' | 'partial' | 'unavailable';
export type FeatureBasis = 'feed' | 'derived' | 'config';
export interface FeatureAvailability {
  id: FeatureId; status: FeatureStatus; basis: FeatureBasis; reason: string;
}

export interface Attribution { text: string; url?: string }

export interface Meta {
  region: string;
  provenance: Provenance;
  attribution: Attribution[];
  feedAsOf?: string;
  stale: boolean;
  generatedAt: string;
}
