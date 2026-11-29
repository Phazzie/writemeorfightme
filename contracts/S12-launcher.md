# S12: Windows launcher → local server

`start-windows.bat` (CRLF line endings), double-clicked from the repo folder:

1. If `node` is not found: print `Node.js is not installed. Opening the download page...`, open https://nodejs.org, wait for a key, exit.
2. If Node's major version is below 22: print `Node.js 22 or newer is needed (you have <output of node -v>). Install the newer version from https://nodejs.org.`, wait for a key, exit.
3. Otherwise run `node server.js --open` in this window. The server opens http://localhost:5177 in the default browser once it is listening, or straight away if it is already running (S1).
4. The window stays open while the app runs; closing it stops the app. If the server exits with an error, its plain-words message stays on screen and the window waits for a key instead of vanishing.

The app needs nothing installed besides Node.js: no `npm install` (failure 7).
