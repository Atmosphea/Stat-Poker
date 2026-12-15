# Stat Poker

Bet on your own game stats around a star-shaped table. Play at <https://statpoker.com>.

Unofficial and fan-made. Coins are play money. Save files are read in your browser and never uploaded.

- `client/` the site (Vite, three.js)
- `worker/` the server that referees each table (Cloudflare Workers and Durable Objects)
- `shared/` rules, money and save readers used by both

Deploying: see [DEPLOY.md](DEPLOY.md).
