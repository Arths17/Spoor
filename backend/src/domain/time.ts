// Timezone-correct helpers using only Intl (no tz database bundled). All inputs/outputs UTC-based.

export function tzOffsetMs(epochMs: number, tz: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p: Record<string, string> = {};
  for (const part of dtf.formatToParts(new Date(epochMs))) p[part.type] = part.value;
  const asUtc = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!);
  return asUtc - Math.floor(epochMs / 1000) * 1000;
}

/** Local wall-clock date+time in `tz` -> instant. Nonexistent times (spring-forward gap) resolve forward. */
export function zonedToInstant(date: string, hhmm: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = hhmm.split(':').map(Number) as [number, number];
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const off1 = tzOffsetMs(guess, tz);
  let t = guess - off1;
  const off2 = tzOffsetMs(t, tz);
  if (off2 !== off1) t = guess - off2;
  return new Date(t);
}

/**
 * GTFS time semantics: "HH:MM[:SS]" may exceed 24h (trip running past midnight) and is measured
 * from "noon minus 12h" of the service date, which stays correct across DST changes.
 */
export function gtfsTimeToInstant(serviceDate: string, time: string, tz: string): Date {
  const parts = time.split(':').map(Number);
  const secs = (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0);
  const noon = zonedToInstant(serviceDate, '12:00', tz).getTime();
  return new Date(noon - 12 * 3600_000 + secs * 1000);
}

/** YYYY-MM-DD of an instant as seen in `tz`. */
export function localDate(at: Date, tz: string): string {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(at)) p[part.type] = part.value;
  return `${p.year}-${p.month}-${p.day}`;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Lowercase, strip diacritics: "Zürich" matches "zurich". Unicode names are stored untouched. */
export function foldText(s: string): string {
  return s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ł/g, 'l');
}
