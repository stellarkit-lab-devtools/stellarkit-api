# Browser demo: calling StellarKit without shipping an API key

This is a Vite and vanilla-JS app. Enter an account ID and it shows the account's balances, its recent payments, and a live payment feed.

The browser never holds an API key. Every request goes to `/api/*`. The Vite dev server forwards that path to `proxy.js`, a small Node server that does the following:

- forwards **GET** requests only; any other method gets `405`
- forwards only paths under the allow-listed prefixes `/account/` and `/stream/payments/`, and refuses everything else, including `..` traversal, with `403`
- strips cookies: it never forwards `Cookie` (or `Authorization`) upstream, and never returns `Set-Cookie` to the browser
- adds `X-API-Key` on the server side, from its own `STELLARKIT_API_KEY` environment variable

```
browser ──/api/account/G…──▶ Vite dev server ──▶ proxy.js (+X-API-Key) ──▶ StellarKit API
```

## Run it

Start the StellarKit API first (`npm run dev` in the repository root, port 3000 by default). Then:

```bash
cd examples/browser-demo
npm install
STELLARKIT_URL=http://localhost:3000 STELLARKIT_API_KEY=your-key npm run demo
```

`npm run demo` starts both `proxy.js` (port 8787, or `PROXY_PORT`) and Vite (port 5173). Open http://localhost:5173.

| Variable | Read by | Default |
|----------|---------|---------|
| `STELLARKIT_URL` | proxy.js | `http://localhost:3000` |
| `STELLARKIT_API_KEY` | proxy.js only | unset (no header is sent) |
| `PROXY_PORT` | proxy.js and vite.config.mjs | `8787` |

In production, serve the built `dist/` folder and route `/api/*` to `proxy.js`, or to an equivalent server-side function, with the `/api` prefix removed.

## Confirm the built bundle contains no key

Vite only copies environment variables prefixed with `VITE_` into client code. The key variable has no such prefix, and no file in the bundle reads it. To check this yourself, build with the key set in the environment, then search the output for the key:

```bash
STELLARKIT_API_KEY=demo-secret-123 npm run build
grep -r "demo-secret-123" dist/ && echo "KEY LEAKED" || echo "OK: key not in bundle"
grep -ri "x-api-key" dist/ && echo "header name found in bundle" || echo "OK: no X-API-Key in bundle"
```

PowerShell:

```powershell
$env:STELLARKIT_API_KEY = "demo-secret-123"; npm run build
if (Select-String -Path dist\* -Pattern "demo-secret-123" -SimpleMatch -List) { "KEY LEAKED" } else { "OK: key not in bundle" }
```

Both checks should print `OK`. You can also open the browser's DevTools Network tab: requests to `/api/...` carry no `X-API-Key` header.

## Tests

The proxy tests live in `tests/browser-demo-proxy.test.js` and run with the root test suite (`npm test` in the repository root). They cover allowed GETs, rejected methods and paths, cookie stripping, and the added key header.
