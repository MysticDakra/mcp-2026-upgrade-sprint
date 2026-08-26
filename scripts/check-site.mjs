import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";

const root = new URL("../site/", import.meta.url);
const index = await readFile(new URL("index.html", root), "utf8");
const styles = await readFile(new URL("styles.css", root), "utf8");
const script = await readFile(new URL("script.js", root), "utf8");
const llms = await readFile(new URL("llms.txt", root), "utf8");

assert.match(index, /<meta name="description"/);
assert.match(index, /application\/ld\+json/);
assert.match(index, /\$<\/sup>1,500/);
assert.match(index, /issues\/new\?template=upgrade-request\.yml/);
assert.match(index, /not (?:an )?official certification/i);
assert.match(index, /Does not<\/strong><span>Call tools/i);
assert.match(index, /id="main"/);
assert.match(index, /class="skip-link"/);
assert.doesNotMatch(index, /guaranteed revenue|officially certified/i);
assert.match(index, /Public waitlist for a planned fixed-price/i);
assert.match(index, /Paid work is not currently accepted/i);
assert.doesNotMatch(index, /"offers"\s*:/i);
assert.match(styles, /@media \(max-width: 680px\)/);
assert.match(styles, /prefers-reduced-motion/);
assert.match(script, /navigator\.clipboard\.writeText/);
assert.match(llms, /Planned founding scope: \$1,500 USD/);
assert.match(llms, /waitlist only\. Paid work is not accepted/i);
assert.match(llms, /Do not send private access, credentials, source code, customer data, or payment/i);

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8"
};
const server = createServer(async (request, response) => {
  const pathname = request.url === "/" ? "/index.html" : new URL(request.url, "http://local.test").pathname;
  if (pathname.includes("..")) {
    response.writeHead(400).end("Bad request");
    return;
  }
  try {
    const body = await readFile(new URL(`.${pathname}`, root));
    response.writeHead(200, { "content-type": contentTypes[extname(pathname)] ?? "application/octet-stream" });
    response.end(body);
  } catch {
    response.writeHead(404).end("Not found");
  }
});
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});

try {
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  const [homeResponse, cssResponse, scriptResponse, llmsResponse] = await Promise.all([
    fetch(`${base}/`),
    fetch(`${base}/styles.css`),
    fetch(`${base}/script.js`),
    fetch(`${base}/llms.txt`)
  ]);
  assert.equal(homeResponse.status, 200);
  assert.match(homeResponse.headers.get("content-type"), /text\/html/);
  assert.equal(cssResponse.status, 200);
  assert.equal(scriptResponse.status, 200);
  assert.equal(llmsResponse.status, 200);
  assert.match(await homeResponse.text(), /Request a free compatibility check/);
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

process.stdout.write("Site contract and critical journey checks passed.\n");
