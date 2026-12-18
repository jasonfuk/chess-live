# Chess Live

Point your phone at a real chessboard. Chess Live watches for a move, waits until your hand is out of the way, reads the position with Claude, works out which move was played, and says the best reply out loud. The Stockfish engine runs inside your browser.

You can also drag pieces on the on-screen board, or use a single photo instead of the live camera.

## Two ways to run it

**A. Your own copy on GitHub Pages (simplest, free, no server).** The page is plain files. You paste your Claude API key into it once; the key is saved only in that browser on that device and goes straight to Claude. Fine for your own use. Anyone else opening your link would need their own key.

**B. With the included server (`server.js`).** The key lives on the server and visitors never see it, with an optional access code. Use this if you want to share the app with people without giving them a key.

The page detects which one it's on automatically.

### Files

- `docs/`: the web page, the Stockfish engine (`sf.js`), chess rules (`chess.js`), piece drawings (`pieces.js`) and the Claude SDK for the browser (`anthropic.js`, rebuilt with `npm run build:sdk`).
- `server.js`: the optional server for option B.

## What you need

**A Claude API key.** Sign in at <https://console.anthropic.com>, add credit under **Billing**, then create a key under **API keys**. It starts with `sk-ant-`. Keep it private.

## Option A: GitHub Pages

1. Put this folder in a GitHub repository.
2. In the repository, open **Settings → Pages**. Under **Build and deployment**, pick **Deploy from a branch**, branch **main**, folder **/docs**, and save.
3. After a minute your site is at `https://<your-username>.github.io/<repository-name>/`.
4. Open that link on your phone, paste your API key in the box and tap **Save key**. Then tap **Start live camera** and allow the camera.

## Option B: your own server (for example Render)

1. Put this folder in a GitHub repository.
2. On [Render](https://render.com), choose **New → Web Service** and connect the repository. Build command `npm install`, start command `npm start`. (Or use **Blueprint** with the included `render.yaml`.)
3. Under **Environment**, add `ANTHROPIC_API_KEY` (your key) and `ACCESS_CODE` (a word only you know).
4. Open the `https://….onrender.com` link on your phone and enter the access code once.

Free Render services sleep when unused, so the first visit after a while can take about 30 seconds.

### Running the server on your computer

```bash
npm install
ant auth login        # or: export ANTHROPIC_API_KEY=sk-ant-...
npm start
```

Then open <http://localhost:3000>. Phones need an https address, so use one of the hosted options for your phone.

## Using it

- Prop the phone above the board, roughly straight down, with all 64 squares in view and good light.
- Tap **Start live camera**. The app reads the board once to learn the position.
- Play normally. After each move, once the board has been still for about a second, it reads the board again. Then it says which move was played and the best reply. The turn switches by itself.
- Fix any misread square by dragging pieces on the screen board. Then tap **Find best move**.
- **Read now** forces a read. **Voice coach** turns speech on or off.

On iPhone, keep the page open and the screen on; Safari stops the camera when you switch apps. The app asks the phone to keep the screen awake while the camera is on.

## Cost

Each board read is one request to Claude Opus 5.5, with one image of up to about 1,600 tokens plus Claude's reasoning. Expect a few cents per read. It only reads after the board changes, so a 40-move game is about 80 reads. Check exact numbers in the Console's usage page after a game. With the server, `READ_EFFORT=low` spends less and is faster, but may misread more often.

The server also limits each visitor to 20 reads a minute. Whichever option you use, you can set a monthly spending limit in the Console under **Limits**.

## Settings

Server settings (option B only):

| Variable | What it does |
|---|---|
| `ANTHROPIC_API_KEY` | Your Claude API key (required) |
| `ACCESS_CODE` | If set, the page asks for this code before it will read boards |
| `READ_EFFORT` | `low`, `medium` (default) or `high`: how hard Claude thinks when reading the board |
| `PORT` | Port to listen on (hosts like Render set this for you) |

If Claude declines a request, the app automatically retries it on a fallback model (the API's `fallbacks: "default"` option).

## Credits and license

- Stockfish 10 chess engine (stockfish.js by Nathan Rugg): GPL
- Chess piece drawings: "cburnett" set by Colin M.L. Burnett: GPLv2+
- chess.js by Jeff Hlywa: BSD-2-Clause

Because it includes GPL parts, this project is licensed GPL-3.0-or-later.
