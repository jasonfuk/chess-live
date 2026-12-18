// Chess Live: serves the web app and reads board photos with Claude.
// The API key stays here on the server; the browser never sees it.
//
//   ANTHROPIC_API_KEY  your Claude API key (required when deployed)
//   ACCESS_CODE        optional: a code people must enter before the app will read boards
//   READ_EFFORT        optional: low | medium | high (default medium)
//   PORT               optional: defaults to 3000

import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, "docs");
const PORT = Number(process.env.PORT) || 3000;
const ACCESS_CODE = process.env.ACCESS_CODE || "";
const EFFORT = ["low", "medium", "high"].includes(process.env.READ_EFFORT) ? process.env.READ_EFFORT : "medium";
const MAX_BODY = 8 * 1024 * 1024; // 8 MB of base64 is plenty for one downscaled photo

const client = new Anthropic();

const PROMPT = `You are reading a photo of a physical chess position. Identify every piece on the 64 squares.
Work out the board's orientation: use printed coordinates (a-h, 1-8) if visible; otherwise remember that the square in each player's bottom-right corner (h1 for White, a8 for Black) is light, and that White usually starts on ranks 1-2. White/light pieces are White, black/dark pieces are Black. Ignore hands, clocks and pieces that are off the board.
"ranks" are 8 strings of exactly 8 characters, rank 8 first down to rank 1, each going from file a to file h. Use K Q R B N P for White, k q r b n p for Black, "." for an empty square.
"toMove" is "w" or "b" only if the photo clearly shows whose turn it is (for example a pressed clock), otherwise "unknown".
"boardVisible" is false if no chessboard is clearly visible, or a hand or object covers part of it.
"note" is one short sentence about anything you were unsure of, or "".`;

const SCHEMA = {
  type: "object",
  properties: {
    boardVisible: { type: "boolean" },
    ranks: { type: "array", items: { type: "string" } },
    toMove: { type: "string", enum: ["w", "b", "unknown"] },
    note: { type: "string" },
  },
  required: ["boardVisible", "ranks", "toMove", "note"],
  additionalProperties: false,
};

// a little protection for a public URL: at most 20 reads per minute per visitor
const hits = new Map();
function tooMany(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 20;
}

async function readBoard(imageBase64, mediaType) {
  const response = await client.beta.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: EFFORT, format: { type: "json_schema", schema: SCHEMA } },
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
          { type: "text", text: PROMPT },
        ],
      },
    ],
  });

  if (response.stop_reason === "refusal") return { error: "Claude could not read this photo. Try another one." };
  if (response.stop_reason === "max_tokens") return { error: "Reading the board took too long. Try again." };
  const text = response.content.find((b) => b.type === "text")?.text;
  if (!text) return { error: "No answer came back. Try again." };

  const out = JSON.parse(text);
  const ok = Array.isArray(out.ranks) && out.ranks.length === 8 && out.ranks.every((r) => /^[KQRBNPkqrbnp.]{8}$/.test(r));
  if (!out.boardVisible) return { error: "The board isn't fully visible. Clear the view and hold the camera above the board." };
  if (!ok) return { error: "The board couldn't be read clearly. Try better light or a straighter angle." };
  return { ranks: out.ranks, toMove: out.toMove === "unknown" ? null : out.toMove, note: out.note || "" };
}

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function handleRead(req, res) {
  const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  if (ACCESS_CODE && req.headers["x-access-code"] !== ACCESS_CODE) return send(res, 401, { error: "access_code" });
  if (tooMany(ip)) return send(res, 429, { error: "Too many reads in a minute. Wait a moment." });

  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) return send(res, 413, { error: "Photo too large." });
    chunks.push(c);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(res, 400, { error: "Bad request." }); }
  const mediaType = ["image/jpeg", "image/png", "image/webp"].includes(body.mediaType) ? body.mediaType : null;
  if (!mediaType || typeof body.image !== "string" || !body.image) return send(res, 400, { error: "Send a JPEG, PNG or WebP image." });

  try {
    const result = await readBoard(body.image, mediaType);
    send(res, result.error ? 422 : 200, result);
  } catch (err) {
    if (err instanceof Anthropic.CredentialsError || err instanceof Anthropic.AuthenticationError) {
      console.error("Claude API key missing or invalid");
      send(res, 500, { error: "The server's Claude API key is missing or invalid." });
    } else if (err instanceof Anthropic.RateLimitError) {
      send(res, 429, { error: "Claude is busy or the account hit its limit. Try again shortly." });
    } else if (err instanceof Anthropic.BadRequestError) {
      console.error("Bad request to Claude:", err.message);
      send(res, 400, { error: "Claude couldn't use that image. Try another." });
    } else if (err instanceof Anthropic.APIError) {
      console.error(`Claude API error ${err.status}:`, err.message);
      send(res, 502, { error: "Claude had a problem. Try again." });
    } else {
      console.error(err);
      send(res, 500, { error: "Something went wrong reading the board." });
    }
  }
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };

async function handleStatic(req, res) {
  const url = new URL(req.url, "http://x");
  let rel = decodeURIComponent(url.pathname);
  if (rel === "/") rel = "/index.html";
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, "Forbidden", "text/plain");
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": rel.endsWith(".html") ? "no-cache" : "public, max-age=86400" });
    res.end(data);
  } catch {
    send(res, 404, "Not found", "text/plain");
  }
}

http
  .createServer((req, res) => {
    if (req.method === "POST" && req.url === "/api/read-board") return handleRead(req, res);
    if (req.method === "GET" && req.url === "/api/config") return send(res, 200, { needsCode: !!ACCESS_CODE });
    if (req.method === "GET" || req.method === "HEAD") return handleStatic(req, res);
    send(res, 405, "Method not allowed", "text/plain");
  })
  .listen(PORT, () => {
    console.log(`Chess Live running at http://localhost:${PORT}`);
    if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) console.log("Note: ANTHROPIC_API_KEY is not set. Board reading needs it (or an `ant auth login` sign-in on this machine).");
  });
