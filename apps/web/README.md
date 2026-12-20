# @oxturn/web

The Oxturn app: the lobby, the table room, your collection and the in-browser verifier.

```
HOUSE_URL=http://127.0.0.1:8787 npm run dev -w @oxturn/web
```

- `/lobby`: tables filling, nights in progress, nights just closed.
- `/table/<id>`: take a seat (a private payment from Solana into your private balance), then draft when you are on the clock.
- `/collection`: what you hold in the private rollup, valued at live oracle prices, and the way out to Solana.
- `/verify/<id>`: re-derives a closed night from its published seed, in your browser.

The app talks to two places only: the House API (proxied at `/api/house/*` to `HOUSE_URL`) for the lobby, the event feed and onboarding, and the chain itself (Solana devnet and MagicBlock's private rollup) for everything that matters. Your player key is generated in the browser and kept in `localStorage`.
