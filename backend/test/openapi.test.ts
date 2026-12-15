import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { makeDb } from './helpers.js';
import { buildServer } from '../src/api/server.js';
import { buildRegistry } from '../src/adapters/registry.js';
import { parseConfig } from '../src/config/config.js';

describe('OpenAPI spec', () => {
  it('documents exactly the routes the server serves (so the generated Swift client cannot drift)', async () => {
    const spec = parse(readFileSync('openapi/openapi.yaml', 'utf8')) as { paths: Record<string, Record<string, unknown>> };
    const documented = Object.entries(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map(m => `${m.toUpperCase()} ${p}`)).sort();
    const db = await makeDb();
    const app = await buildServer({ db, registry: buildRegistry(parseConfig(readFileSync('config/regions.yaml', 'utf8'))) });
    await app.ready();
    expect([...new Set(app.routeList)].sort()).toEqual(documented);
    await app.close(); await db.close();
  });
  it('every $ref resolves', () => {
    const text = readFileSync('openapi/openapi.yaml', 'utf8');
    const spec = parse(text) as { components: { schemas: Record<string, unknown>; responses: Record<string, unknown> } };
    for (const m of text.matchAll(/\$ref: '#\/components\/(schemas|responses)\/(\w+)'/g)) {
      expect((spec.components as never)[m[1]!][m[2]!], `${m[1]}/${m[2]}`).toBeDefined();
    }
  });
});
