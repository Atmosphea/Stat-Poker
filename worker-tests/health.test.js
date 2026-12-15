// Lane F, stage 1: the Worker answers its health check.
import { SELF } from 'cloudflare:test';
import { it, expect } from 'vitest';

it('GET /api/health', async () => {
  const r = await SELF.fetch('https://example.com/api/health');
  expect(r.status).toBe(200);
  expect(await r.json()).toMatchObject({ ok: true });
});
