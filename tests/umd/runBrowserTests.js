/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Runs tests/umd/umd.test.html (the full UMD bundle) and tests/umd/lite.test.html (the lite UMD bundle, on a page
 * with a strict Content Security Policy) in headless Chromium and Firefox and fails if a check fails. The lite page
 * must also make no request beyond the page and the bundle. The page cannot run
 * in Node.js (it loads the bundle with a script tag and starts web workers), so this serves the repository root
 * and drives real browsers with Playwright. Chromium gets its software GPU (SwiftShader), so the WebGPU check
 * runs instead of reporting SKIP. The file name does not end in .test.js, so npm test does not pick it up.
 *
 * Run: npm run test:browser (builds first), or node tests/umd/runBrowserTests.js after npm run build
 */

// External imports
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox } from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const pages = [
  { path: "/tests/umd/umd.test.html", bundle: "dist/feascript.umd.js" },
  { path: "/tests/umd/lite.test.html", bundle: "dist/feascript-lite.umd.min.js", onlyOwnFiles: true },
];
const pageTimeout = 120000; // Milliseconds. The WebGPU check on a software GPU takes a few seconds

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const browsers = [
  {
    name: "Chromium",
    type: chromium,
    options: {
      args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan", "--use-webgpu-adapter=swiftshader"],
    },
  },
  { name: "Firefox", type: firefox, options: {} },
];

/**
 * Function to serve the repository root, so the page reaches dist/ and src/ at the same paths as on a CDN
 * @returns {Promise<object>} The server and its base URL
 */
function startServer() {
  const server = createServer((request, response) => {
    const urlPath = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const filePath = normalize(join(root, urlPath));
    if (filePath !== root && !filePath.startsWith(root + sep)) {
      response.writeHead(403).end();
      return;
    }
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      "Content-Type": contentTypes[extname(filePath)] ?? "application/octet-stream",
    });
    response.end(readFileSync(filePath));
  });
  return new Promise((resolveServer) =>
    server.listen(0, "127.0.0.1", () =>
      resolveServer({ server, baseUrl: `http://127.0.0.1:${server.address().port}` }),
    ),
  );
}

/**
 * Function to run a page in one browser
 * @param {object} browserSpec - The browser name, its Playwright type and launch options
 * @param {string} baseUrl - The URL of the served repository root
 * @param {object} pageSpec - The page path, and onlyOwnFiles: whether a request for anything but the page and its
 *  bundle is a failure
 * @returns {Promise<boolean>} Whether every check passed
 */
async function runInBrowser({ name, type, options }, baseUrl, { path, bundle, onlyOwnFiles }) {
  console.log(`\n[${name}] ${path}`);
  let browser;
  try {
    browser = await type.launch(options);
  } catch (error) {
    console.log(`FAIL: ${name} did not start (${error.message.split("\n")[0]}). Run: npx playwright install`);
    return false;
  }
  try {
    const page = await browser.newPage();
    page.on("pageerror", (error) => console.log(`  page error: ${error.message}`));
    const consoleLines = [];
    page.on("console", (message) => consoleLines.push(message.text()));
    const otherRequests = [];
    const ownFiles = [baseUrl + path, `${baseUrl}/${bundle}`];
    page.on("request", (request) => {
      if (!ownFiles.includes(request.url())) otherRequests.push(request.url());
    });
    await page.goto(baseUrl + path);
    await page
      .waitForFunction(() => document.title === "PASS" || document.title === "FAIL", null, {
        timeout: pageTimeout,
      })
      .catch(() => {});
    const title = await page.title();
    const lines = await page.$$eval("#results li", (items) => items.map((item) => item.textContent));
    lines.forEach((line) => console.log(line));
    if (title !== "PASS" && title !== "FAIL") {
      console.log(`FAIL: the page did not finish within ${pageTimeout / 1000} s`);
    }
    // At the log level "none", workers print nothing between the markers of the page (see umd.test.html). The
    // license notice may come once, from FEAScriptWorker in the page, when no model of the page has shown it yet
    let quiet = true;
    const start = consoleLines.indexOf("[quiet-start]");
    const end = consoleLines.indexOf("[quiet-end]");
    if (start >= 0 && end > start) {
      const printed = consoleLines
        .slice(start + 1, end)
        .filter((line) => /\[(INFO|DEBUG|ERROR)\]|as is/.test(line));
      quiet = printed.length === 0;
      console.log(
        `${quiet ? "PASS" : "FAIL"}: Workers at the log level none print nothing${
          quiet ? "" : ` (${printed.length} lines, e.g. ${printed[0].slice(0, 80)})`
        }`,
      );
    }
    if (onlyOwnFiles) {
      const ok = otherRequests.length === 0;
      console.log(
        `${ok ? "PASS" : "FAIL"}: No request beyond the page and the bundle${
          ok ? "" : ` (${otherRequests.join(", ")})`
        }`,
      );
      return title === "PASS" && ok && quiet;
    }
    return title === "PASS" && quiet;
  } finally {
    await browser.close();
  }
}

for (const { bundle } of pages) {
  if (!existsSync(join(root, bundle))) {
    console.log(`${bundle} is missing. Run npm run build first.`);
    process.exit(1);
  }
}

const { server, baseUrl } = await startServer();
let allPassed = true;
try {
  for (const browserSpec of browsers) {
    for (const pageSpec of pages) {
      allPassed = (await runInBrowser(browserSpec, baseUrl, pageSpec)) && allPassed;
    }
  }
} finally {
  server.close();
}
console.log(`\n${allPassed ? "All browsers passed." : "At least one browser failed."}`);
process.exit(allPassed ? 0 : 1);
