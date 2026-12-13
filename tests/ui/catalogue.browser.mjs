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

async function check(width, height, theme, panel = false) {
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
  await page.evaluate(
    async ({ pair_id, panel }) => {
      await import(panel ? "/sboom_panel/sboom-panel.js" : "/card.js");
      const devices = [
        { entry_id: "L", name: "Гостиная", serial: "test" },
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
        duration_sec: 160,
        position_sec: 42,
        artists: ["Исполнитель"],
      };
      const stereo = {
        members,
        source_entry_id: "R",
        stereo_pair_status: "confirmed",
        stereo_playback_blocked: true,
        stereo_playback_block_reason: "Пара воспроизводит музыку",
        shared_volume: true,
        control_track_id: "42",
        replace_track_id: "42",
      };
      const state = {
        version: "0.42.0-beta.9",
        pair_id,
        connected: true,
        stereo,
        track,
        state: { volume_percent: 21 },
      };
      window.calls = [];
      window.eqCalls = [];
      window.card = document.createElement(
        panel ? "sboom-panel" : "sboom-card",
      );
      if (!panel) card.setConfig({ pair_id });
      else card.panel = { config: { version: "0" } };
      card.hass = {
        user: { id: "local" },
        entities: {
          "select.eq": { device_id: "speaker", platform: "sberhome" },
          "select.stereo": { device_id: "pair", platform: "sberhome" },
          "select.other": { device_id: "other", platform: "sberhome" },
        },
        devices: {
          speaker: { identifiers: [["sber_speaker", "test"]] },
          pair: { identifiers: [["sber_stereo_pair", pair_id]] },
          other: { identifiers: [["sber_stereo_pair", "another"]] },
        },
        callService: async (domain, service, data) => {
          window.eqCalls.push({ domain, service, data });
        },
        states: {
          "select.stereo": {
            state: "Ровный",
            attributes: {
              eq_group: "equalizer",
              eq_role: "preset",
              options: ["Ровный", "Басы"],
            },
          },
          "select.other": {
            state: "Голос",
            attributes: {
              eq_group: "equalizer",
              eq_role: "preset",
              options: ["Голос"],
            },
          },
          "select.eq": {
            state: "Рок",
            attributes: {
              eq_group: "audio",
              eq_role: "preset",
              options: ["Рок", "Джаз", "Классика"],
            },
          },
        },
        connection: {
          subscribeMessage: async (cb, msg) => {
            cb(
              msg.entry_id
                ? {
                    entry_id: msg.entry_id,
                    connected: true,
                    state: state.state,
                    track,
                  }
                : state,
            );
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
              return message.entry_id
                ? {
                    entry_id: message.entry_id,
                    connected: true,
                    state: state.state,
                    track,
                  }
                : state;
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
    },
    { pair_id: pairId, panel },
  );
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
    panel ? "0" : "1",
  );
  if (panel) {
    assert.equal(await page.locator(".version").innerText(), "v0.42.0-beta.9");
    await page.locator(".player").hover();
    await page.clock.fastForward(300);
    assert.equal(
      await page
        .locator("sboom-controls")
        .evaluate((el) => getComputedStyle(el).opacity),
      "1",
    );
  }
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.equal(
    await page.getByRole("slider", { name: /Громкость/ }).count(),
    1,
  );
  if (process.env.SBOOM_SCREENSHOTS)
    await page.screenshot({
      path: resolve(
        process.env.SBOOM_SCREENSHOTS,
        (panel ? "panel-" : "card-") + width + ".png",
      ),
      fullPage: true,
    });
  await page
    .getByRole("slider", { name: "Громкость стереопары" })
    .press("ArrowRight");
  await button("Следующий трек").click();
  await button("Предыдущий трек").click();
  assert.deepEqual(
    await page.evaluate(() => calls.filter((m) => m.type === "sboom/command")),
    [
      { type: "sboom/command", action: "volume", value: 22, pair_id: pairId },
      { type: "sboom/command", action: "next", pair_id: pairId },
      { type: "sboom/command", action: "prev", pair_id: pairId },
    ],
  );
  for (const label of [
    "Перемешать",
    "Повтор выключен",
    "Лайк",
    "Дизлайк",
    "Скорость воспроизведения 1×",
    "Выключить звук",
    "Найти пульт",
  ]) {
    await button(label).click();
  }
  await page
    .getByRole("slider", { name: "Позиция воспроизведения" })
    .press("Home");
  const extra = await page.evaluate(() =>
    calls.filter((m) => m.type === "sboom/command").slice(3),
  );
  assert.deepEqual(
    extra.map((m) => m.action),
    [
      "shuffle",
      "repeat",
      "like",
      "dislike",
      "playback_speed",
      "mute",
      "find_remote",
      "seek",
    ],
  );
  assert.deepEqual(
    extra.map((m) => m.value),
    [true, "all", undefined, undefined, 1.25, undefined, undefined, 0],
  );
  assert.ok(
    extra
      .filter((m) => !["mute", "find_remote"].includes(m.action))
      .every((m) => m.track_id === "42"),
  );
  const pairSound = button("Звук стереопары");
  assert.equal(await pairSound.count(), 1);
  await pairSound.click();
  assert.equal(await button("Голос").count(), 0);
  await button("Басы").click();
  assert.deepEqual(await page.evaluate(() => window.eqCalls), [
    {
      domain: "select",
      service: "select_option",
      data: { entity_id: "select.stereo", option: "Басы" },
    },
  ]);
  await pairSound.click();
  const leftChannel = page
    .locator("sboom-stereo")
    .getByRole("button", { name: /Левый канал/ });
  await leftChannel.click();
  await button("Звук колонки").waitFor();
  await page.locator("sboom-stereo sboom-bluetooth summary").click();
  assert.equal(
    await page
      .locator("sboom-stereo sboom-bluetooth")
      .evaluate((el) => el.entryId),
    "L",
  );
  await page
    .locator("sboom-stereo")
    .getByRole("button", { name: /Правый канал/ })
    .click();
  assert.equal(
    await page
      .locator("sboom-stereo sboom-bluetooth")
      .evaluate((el) => el.entryId),
    "R",
  );
  await page
    .locator("sboom-stereo")
    .getByRole("button", { name: /Правый канал/ })
    .click();
  assert.equal(await page.locator("sboom-stereo sboom-bluetooth").count(), 0);
  if (!panel) {
    await button("Свернуть каталог").click();
    assert.equal(await search.count(), 0);
    await page.locator(".music .browse-btn").click();
    await search.waitFor();
    const box = await search.boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= height);
  }
  await button("История").click();
  await page.getByText("Из истории", { exact: true }).click();
  await button("Очередь").click();
  await button("В очереди").click();
  await search.fill("Поиск");
  await button("Найденный трек").click();
  const calls = await page.evaluate(() => window.calls);
  const launches = calls.filter((m) => m.type === "sboom/play");
  assert.deepEqual(
    launches.map((m) => m.content_id),
    ["52", "51", "53"],
  );
  assert.ok(launches.every((m) => m.replace_track_id === "42"));
  assert.ok(calls.every((m) => m.action !== "pause"));
  for (const request of calls.filter((m) =>
    ["sboom/queue", "sboom/history", "sboom/play", "sboom/command"].includes(
      m.type,
    ),
  )) {
    assert.equal(request.pair_id, pairId);
    assert.equal("entry_id" in request, false);
  }
  const picker = page.locator(".brand.switch");
  const heightOf = (el) => el.evaluate((e) => e.getBoundingClientRect().height);
  assert.equal(await heightOf(picker), 44);
  if (!panel)
    assert.equal(await heightOf(page.locator(".music .browse-btn")), 44);
  await picker.press("ArrowDown");
  await page.getByRole("menu").waitFor();
  assert.equal(
    await page.getByRole("menuitemradio", { checked: true }).count(),
    1,
  );
  assert.ok(
    await page
      .getByRole("menuitemradio")
      .first()
      .evaluate((e) => e.matches(":focus")),
  );
  if (process.env.SBOOM_SCREENSHOTS)
    await page.screenshot({
      path: resolve(
        process.env.SBOOM_SCREENSHOTS,
        (panel ? "panel" : "card") + "-picker-" + width + ".png",
      ),
      fullPage: true,
    });
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("menu").count(), 0);
  assert.ok(await picker.evaluate((e) => e.matches(":focus")));
  await picker.click();
  await page.getByRole("menuitemradio").nth(1).click();
  await page.getByRole("slider", { name: "Громкость", exact: true }).waitFor();
  await page.clock.fastForward(3500);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const top = await page.locator(".head").boundingBox();
  const glass = await page.locator(".glass").boundingBox();
  assert.ok(top.y + top.height - 14 <= glass.y, "header overlaps player");
  if (panel) {
    const eq = button("Звук колонки");
    await eq.waitFor();
    await eq.press("Enter");
    await button("Рок").waitFor();
    const bluetooth = page.locator("sboom-bluetooth summary");
    assert.equal(await heightOf(eq), await heightOf(bluetooth));
    assert.equal(
      await heightOf(button("Рок")),
      await heightOf(button("История")),
    );
    await bluetooth.press("Space");
    await button("Начать сопряжение").waitFor();
    assert.equal(
      await heightOf(button("Найти устройства")),
      await heightOf(button("История")),
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (process.env.SBOOM_SCREENSHOTS)
      await page.screenshot({
        path: resolve(
          process.env.SBOOM_SCREENSHOTS,
          "settings-" + width + ".png",
        ),
        fullPage: true,
      });
  } else if (process.env.SBOOM_SCREENSHOTS)
    await page.screenshot({
      path: resolve(process.env.SBOOM_SCREENSHOTS, "single-" + width + ".png"),
      fullPage: true,
    });
  assert.deepEqual(errors, []);
  console.log("OK", width, height, theme);
  await page.close();
}

try {
  await check(450, 840, "light");
  await check(320, 640, "dark");
  await check(1280, 900, "dark", true);
  await check(360, 800, "light", true);
} finally {
  await browser.close();
}
