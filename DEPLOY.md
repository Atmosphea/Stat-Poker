# Deploying

**Push to `main` and it goes live.** Cloudflare builds in its own cloud; nothing has to run on your computer.

1. Cloudflare installs the packages.
2. It runs the tests, then builds the site: `npm run test:unit && npm run test:workers && npm run build`
3. If those pass, it deploys: `npx wrangler deploy --config worker/wrangler.toml`

If a test or the build fails, the live site stays as it was.

## Where to look

Cloudflare dashboard, then Workers & Pages, then `stat-poker`:

- **Deployments**: every build and its log. To undo a bad release, roll back to an earlier deployment here.
- **Logs**: errors from the live server.

## Check it is healthy

Open <https://statpoker.com/api/health>. It should show `"ok":true`.

## Costs

The free Workers plan has a daily request limit. If the game gets busy, move to Workers Paid ($5 a month).

## Settings

Everything is in `worker/wrangler.toml`. Both `statpoker.com` and `www.statpoker.com` are set up there.
No secrets need to be added by hand.
