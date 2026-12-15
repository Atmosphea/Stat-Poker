// Worker tests (OWNER: lane A2): vitest in the Workers runtime with Durable Objects.
import { defineConfig } from 'vitest/config';
import { cloudflareTest } from '@cloudflare/vitest-pool-workers';

export default defineConfig({
  plugins: [cloudflareTest({
    wrangler: { configPath: './worker/wrangler.toml' },
    // the limits are on in tests (worker/.dev.vars turns them off for `wrangler dev`)
    miniflare: { bindings: { DEV: '0', GATE_SALT: 'test-salt' } },
  })],
  test: { include: ['worker-tests/**/*.test.js'], maxWorkers: 2, testTimeout: 30000, hookTimeout: 30000, teardownTimeout: 5000 },
});
