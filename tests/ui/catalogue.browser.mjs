// Optional integration check. Real Lit components, simulated HA, no network requests.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";

const www = process.env.SBOOM_WWW;
assert.ok(
  www,
  "Set SBOOM_WWW to the integration's custom_components/sboom_ha/www directory",
);
const pairId = "504644658c6af35ed0548beb";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});

async function check(width, height, theme) {
  const page = await browser.newPage({
    viewport: { width, height },
    colorScheme: theme,
    reducedMotion: "reduce",
  });
  const errors = [];
  page.setDefaultTimeout(4000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.install();
  await page.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== "https://sboom.test") return route.abort();
    if (pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: `
      <meta charset="utf-8"><style>
      body{margin:0;font:14px sans-serif;background:#111418}
      @media(prefers-color-scheme:light){body{--primary-text-color:#222;--secondary-text-color:#555;--card-background-color:#fff;--primary-background-color:#fafafa;--secondary-background-color:#eee;background:#fafafa}}
      </style>`,
      });
    if (pathname === "/card.js")
      return route.fulfill({
        contentType: "application/javascript",
        body: readFileSync(new URL("../../sboom-card.js", import.meta.url)),
      });
    if (
      !/^\/sboom_panel\/(?:components\/|vendor\/)?[\w.-]+\.js$/.test(pathname)
    )
      return route.abort();
    return route.fulfill({
      contentType: "application/javascript",
      body: readFileSync(resolve(www, pathname.slice("/sboom_panel/".length))),
    });
  });
  await page.goto("https://sboom.test/");
  await page.evaluate(async (pair_id) => {
    await import("/card.js");
    const devices = [
      { entry_id: "L", name: "Гостиная" },
      { entry_id: "R", name: "Гостиная" },
    ];
    const members = [
      { entry_id: "L", channel: "left" },
      { entry_id: "R", channel: "right" },
    ];
    const track = {
      track_id: "42",
      title: "Сейчас играет",
      playing: true,
      duration: 160,
    };
    const stereo = {
      members,
      source_entry_id: "R",
      stereo_pair_status: "confirmed",
      stereo_playback_blocked: true,
      stereo_playback_block_reason: "Пара воспроизводит музыку",
      channel_volumes: { left: 21, right: 23 },
      replace_track_id: "42",
    };
    const state = { pair_id, connected: true, stereo, track };
    window.calls = [];
    window.card = document.createElement("sboom-card");
    card.setConfig({ pair_id });
    card.hass = {
      user: { id: "local" },
      entities: {},
      devices: {},
      states: {},
      connection: {
        subscribeMessage: async (cb) => {
          cb(state);
          return () => {};
        },
      },
      callWS: async (message) => {
        calls.push(message);
        switch (message.type) {
          case "sboom/devices":
            return {
              devices,
              pairs: [{ pair_id, members, name: "Зал", can_start: false }],
            };
          case "sboom/state":
            return state;
          case "sboom/queue":
            return { queue: [{ track_id: "51", title: "В очереди" }] };
          case "sboom/history":
            return {
              items: [{ kind: "track", id: "52", title: "Из истории" }],
            };
          case "sboom/search":
            return { tracks: [{ id: "53", title: "Найденный трек" }] };
          default:
            return { success: true };
        }
      },
    };
    document.body.appendChild(card);
  }, pairId);
  const search = page.getByRole("searchbox");
  const button = (name) => page.getByRole("button", { name, exact: true });
  await search.waitFor();
  assert.equal(
    await page.evaluate(
      () => calls.filter((m) => m.type === "sboom/queue").length,
    ),
    1,
  );
  await page.clock.fastForward(11000);
  assert.equal(await page.evaluate(() => card._idle), true);
  assert.ok(await search.isVisible());
  assert.equal(
    await page
      .locator("sboom-controls")
      .evaluate((el) => getComputedStyle(el).opacity),
    "1",
  );
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.equal(
    await page.getByRole("slider", { name: /Громкость/ }).count(),
    2,
  );
  if (process.env.SBOOM_SCREENSHOTS)
    await page.screenshot({
      path: resolve(process.env.SBOOM_SCREENSHOTS, "card-" + width + ".png"),
      fullPage: true,
    });
  await page
    .getByRole("slider", { name: "Громкость левой колонки" })
    .press("ArrowRight");
  await page
    .getByRole("slider", { name: "Громкость правой колонки" })
    .press("ArrowLeft");
  const volume = await page.evaluate(() =>
    calls.filter((m) => m.action === "volume"),
  );
  assert.deepEqual(
    volume.map((m) => [m.channel, m.value, m.pair_id]),
    [
      ["left", 22, pairId],
      ["right", 22, pairId],
    ],
  );
  await button("Свернуть каталог").click();
  assert.equal(await search.count(), 0);
  await page.locator(".music .browse-btn").click();
  await search.waitFor();
  const box = await search.boundingBox();
  assert.ok(box.y >= 0 && box.y + box.height <= height);
  await button("История").click();
  await page.getByText("Из истории", { exact: true }).click();
  await button("Отмена").click();
  assert.equal(
    await page.evaluate(
      () => calls.filter((m) => m.type === "sboom/play").length,
    ),
    0,
  );
  await button("Очередь").click();
  await button("В очереди").click();
  await button("Отмена").click();
  assert.equal(
    await page.evaluate(
      () => calls.filter((m) => m.type === "sboom/play").length,
    ),
    0,
  );
  await search.fill("Поиск");
  await button("Найденный трек").click();
  await button("Пауза и запуск").click();
  const calls = await page.evaluate(() => window.calls);
  const launches = calls.filter((m) => m.type === "sboom/play");
  assert.equal(launches.length, 1);
  assert.equal(launches[0].content_id, "53");
  assert.equal(launches[0].replace_track_id, "42");
  for (const request of calls.filter((m) =>
    ["sboom/queue", "sboom/history", "sboom/play", "sboom/command"].includes(
      m.type,
    ),
  )) {
    assert.equal(request.pair_id, pairId);
    assert.equal("entry_id" in request, false);
  }
  assert.deepEqual(errors, []);
  console.log("OK", width, height, theme);
  await page.close();
}

try {
  await check(450, 840, "light");
  await check(320, 640, "dark");
} finally {
  await browser.close();
}
