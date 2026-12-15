import type { RegionAdapter } from './adapters/types.js';
import type { RegionConfig } from './config/config.js';
import type { FeatureAvailability, FeatureId } from './domain/types.js';

/**
 * Availability = what the adapter can really supply, narrowed (never widened) by server config.
 * Per-line / per-service data presence is applied later, per response.
 */
export function resolveFeatures(adapter: RegionAdapter, cfg: RegionConfig): FeatureAvailability[] {
  const cap = (c: Parameters<typeof adapter.capabilities.has>[0]) => adapter.capabilities.has(c);
  const mock = adapter.region.provenance === 'mock';
  const rt = cap('realtimeTripUpdates');
  const f = (id: FeatureId, status: FeatureAvailability['status'], basis: FeatureAvailability['basis'], reason: string): FeatureAvailability => ({ id, status, basis, reason });

  const all: FeatureAvailability[] = [
    !rt ? f('reliability', 'unavailable', 'feed', 'No realtime feed, so no delay history can be measured.')
      : mock ? f('reliability', 'available', 'derived', 'Demo data: history is synthetic.')
      : f('reliability', 'partial', 'derived', 'History is collected from first run; each line shows a score only after enough measured runs.'),
    !rt ? f('connectionRisk', 'unavailable', 'feed', 'No realtime feed.')
      : cap('minTransferTimes') ? f('connectionRisk', 'partial', 'derived', 'Gap and margin always; a probability only once enough history exists.')
      : f('connectionRisk', 'partial', 'derived', 'Source supplies no transfer times: shows the gap between trains, never a walking-time claim or percentage.'),
    f('passport', 'available', 'derived', 'Stored on device.'),
    cap('formation') ? f('standHere', 'available', 'feed', 'Source supplies train formation with platform sectors.')
      : f('standHere', 'unavailable', 'feed', 'No verified formation/sector data for this region.'),
    cap('delayReason') ? f('delayReason', 'partial', 'feed', 'Shown only on services where the feed gives a reason.')
      : f('delayReason', 'unavailable', 'feed', 'This feed provides no delay reasons.'),
    cap('vehiclePositions') ? f('journeyComplete', 'available', 'feed', 'Live position available.')
      : rt ? f('journeyComplete', 'partial', 'derived', 'No live vehicle position: completion is based on the timetable and realtime stop times.')
      : f('journeyComplete', 'partial', 'derived', 'Based on the timetable.'),
    f('crossBorder', 'available', 'derived', 'Shown for countries with reviewed content.'),
    cap('vehiclePositions') ? f('vehiclePosition', 'available', 'feed', 'Reported by the operator.')
      : rt ? f('vehiclePosition', 'partial', 'derived', 'Estimated from stop times; labelled as an estimate.')
      : f('vehiclePosition', 'unavailable', 'feed', 'No realtime data.'),
    cap('journeys') ? f('journeys', 'available', 'feed', 'Source supports journey planning.') : f('journeys', 'unavailable', 'feed', 'No journey planner for this region yet.'),
  ];
  return all.map(a => cfg.disabledFeatures.includes(a.id) ? f(a.id, 'unavailable', 'config', 'Switched off for this region.') : a);
}
