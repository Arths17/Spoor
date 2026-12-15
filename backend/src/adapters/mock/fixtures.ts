import type { Mode, Operator, Route, Stop } from '../../domain/types.js';

// DEMO DATA ONLY. Names are real places so the UI looks right, but coordinates are rounded
// approximations and every timetable, delay and platform below is synthetic.
const R = 'demo';
const s = (local: string, name: string, lat: number, lon: number, timezone: string, country: string, modes: Mode[] = ['rail']): Stop =>
  ({ id: `${R}:${local}`, name, lat, lon, timezone, country, modes });

export const STOPS: Stop[] = [
  s('nl-asd', 'Amsterdam Centraal', 52.379, 4.900, 'Europe/Amsterdam', 'NL'),
  s('nl-ut', 'Utrecht Centraal', 52.089, 5.110, 'Europe/Amsterdam', 'NL'),
  s('nl-ht', "'s-Hertogenbosch", 51.690, 5.293, 'Europe/Amsterdam', 'NL'),
  s('nl-ehv', 'Eindhoven Centraal', 51.443, 5.481, 'Europe/Amsterdam', 'NL'),
  s('ch-zue', 'Zürich HB', 47.378, 8.540, 'Europe/Zurich', 'CH', ['rail', 'tram']),
  s('ch-ol', 'Olten', 47.352, 7.908, 'Europe/Zurich', 'CH'),
  s('ch-be', 'Bern', 46.949, 7.439, 'Europe/Zurich', 'CH'),
  s('ch-bs', 'Basel SBB', 47.548, 7.590, 'Europe/Zurich', 'CH'),
  s('ch-bel', 'Zürich, Bellevue', 47.367, 8.545, 'Europe/Zurich', 'CH', ['tram']),
  s('ch-cen', 'Zürich, Central', 47.377, 8.543, 'Europe/Zurich', 'CH', ['tram']),
];

export const OPERATORS: Operator[] = [
  { id: 'demo-nl', name: 'Demo Rail NL', country: 'NL' },
  { id: 'demo-ch', name: 'Demo Rail CH', country: 'CH' },
  { id: 'demo-tram', name: 'Demo Tram', country: 'CH' },
];

export interface LineDef {
  key: string;
  route: Route;
  headsign: string;
  stops: { id: string; offsetMin: number; platform?: string }[]; // offset from trip start; dwell ignored
  first: string; last: string; everyMin: number;   // "HH:MM" local; last may exceed 24:00 (GTFS-style)
  extra?: string[];                               // additional departures, may exceed 24:00
}

const route = (id: string, mode: Mode, shortName: string, longName: string, operatorId: string, color: string, category?: string): Route =>
  ({ id: `${R}:${id}`, mode, shortName, longName, operatorId, color, textColor: '#FFFFFF', category });

const IC1 = route('ic1', 'rail', 'IC 1', 'Amsterdam – Eindhoven', 'demo-nl', '#1F4E9C', 'IC');
const IC1R = route('ic1r', 'rail', 'IC 1', 'Eindhoven – Amsterdam', 'demo-nl', '#1F4E9C', 'IC');
const IC6 = route('ic6', 'rail', 'IC 6', 'Zürich – Bern', 'demo-ch', '#C8102E', 'IC');
const IC8 = route('ic8', 'rail', 'IC 8', 'Basel – Bern', 'demo-ch', '#C8102E', 'IC');
const T5 = route('t5', 'tram', '5', 'Bellevue – Hauptbahnhof', 'demo-tram', '#00855A');

export const LINES: LineDef[] = [
  { key: 'ic1', route: IC1, headsign: 'Eindhoven Centraal', first: '05:30', last: '23:30', everyMin: 30, extra: ['24:10'],
    stops: [{ id: 'nl-asd', offsetMin: 0, platform: '5' }, { id: 'nl-ut', offsetMin: 26, platform: '18' }, { id: 'nl-ht', offsetMin: 50, platform: '4' }, { id: 'nl-ehv', offsetMin: 75, platform: '2' }] },
  { key: 'ic1r', route: IC1R, headsign: 'Amsterdam Centraal', first: '05:45', last: '23:15', everyMin: 30,
    stops: [{ id: 'nl-ehv', offsetMin: 0, platform: '3' }, { id: 'nl-ht', offsetMin: 25, platform: '5' }, { id: 'nl-ut', offsetMin: 49, platform: '19' }, { id: 'nl-asd', offsetMin: 75, platform: '7' }] },
  { key: 'ic6', route: IC6, headsign: 'Bern', first: '05:02', last: '23:02', everyMin: 30,
    stops: [{ id: 'ch-zue', offsetMin: 0, platform: '31' }, { id: 'ch-ol', offsetMin: 27, platform: '8' }, { id: 'ch-be', offsetMin: 56 }] }, // Bern: no platform on purpose (missing data case)
  { key: 'ic8', route: IC8, headsign: 'Bern', first: '05:10', last: '22:10', everyMin: 60,
    stops: [{ id: 'ch-bs', offsetMin: 0, platform: '9' }, { id: 'ch-ol', offsetMin: 22, platform: '7' }, { id: 'ch-be', offsetMin: 53, platform: '12' }] },
  { key: 't5', route: T5, headsign: 'Zürich HB', first: '05:30', last: '24:00', everyMin: 10,
    stops: [{ id: 'ch-bel', offsetMin: 0 }, { id: 'ch-cen', offsetMin: 8 }, { id: 'ch-zue', offsetMin: 12 }] },
];
