# S12: Windows launcher → local server

`start-windows.bat` (CRLF line endings), double-clicked from the repo folder:

1. If `node` is not found: print `Node.js is not installed. Opening the download page...`, open https://nodejs.org, wait for a key, exit.
2. If Node is older than 18: print `Node.js 18 or newer is needed (you have vX). Install the newer version from https://nodejs.org.` and wait for a key.
3. Otherwise start the server (S1) in this window and open http://localhost:5177 in the default browser once `/api/ping` answers (checking for up to 10 seconds). If the server says it is already running, just open the browser.
4. The window stays open while the app runs; closing it stops the app. Any server error is printed in plain words and the window waits for a key instead of vanishing.

The app needs nothing installed besides Node.js: no `npm install` (failure 7).
