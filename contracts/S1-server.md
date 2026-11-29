# S1: browser → local server

The server only serves the app. Model calls go straight from the browser to the providers (all four allow it, step 4 probe), so keys never pass through the server. This replaces the relay planned in step 3; reason in plan/LOG.md.

- Listens on `127.0.0.1` only, port `5177` (or `PORT` if set). Never on other network interfaces.
- `GET /` → `public/index.html`. `GET /<path>` → the file under `public/`, with content-type by extension (.html, .js as `text/javascript`, .css, .json, .svg, .png, .ico). `Cache-Control: no-store`.
- `GET /api/ping` → `200 {"ok": true, "app": "write-me-or-fight-me", "version": "<package.json version>"}`.
- Any path that leaves `public/` (`..`, encoded `%2e%2e`, absolute paths, backslashes) → `404`. Missing file → `404` with a short plain-text body. Any method other than GET/HEAD → `405`.
- Every response carries `Content-Security-Policy: default-src 'self'; connect-src 'self' https://api.anthropic.com https://api.openai.com https://generativelanguage.googleapis.com https://api.x.ai; img-src 'self' data:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`. This is what stops a key going anywhere but the four providers, even by mistake (failure 1).
- Always print and open `http://localhost:<port>` (never 127.0.0.1): the browser keeps saved work per address, so a different address would look like the work was lost.
- With `--open` it opens that address in the default browser once listening (or when already running): `cmd /c start "" <url>` on Windows, `open` on Mac, `xdg-open` elsewhere; a failure to open is ignored.
- On start it prints one line: `Write Me or Fight Me is running at http://localhost:5177  (keep this window open)`.
- If the port is taken: when `/api/ping` on that port answers with `app: "write-me-or-fight-me"`, print `Already running at http://localhost:5177` and exit 0; otherwise print `Something else on this computer is using port <port>, which Write Me or Fight Me needs. Restart the computer, then double-click start-windows.bat again.` and exit 1. (`PORT` exists only for tests; using another port changes the address, and the browser keeps saved work per address.)
