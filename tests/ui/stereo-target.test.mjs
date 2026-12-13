import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const id = "504644658c6af35ed0548beb";
const devices = [
  { entry_id: "L", name: "Зал", serial: "123" },
  { entry_id: "R", name: "Зал", serial: "456" },
];
const members = [
  { entry_id: "L", channel: "left" },
  { entry_id: "R", channel: "right" },
];
const pair = { pair_id: id, name: "Зал", members, can_start: true };
const stereo = {
  members,
  stereo_pair_status: "confirmed",
  stereo_playback_blocked: false,
};
const track = { track_id: "42", title: "Мелодия", playing: true };
const state = { pair_id: id, stereo, track, connected: true };
const tick = () => new Promise(setImmediate);

function flatten(value) {
  if (value == null || typeof value === "function") return "";
  if (Array.isArray(value)) return value.map(flatten).join("");
  if (value.strings)
    return value.strings
      .map((part, i) => part + flatten(value.values[i]))
      .join("");
  return String(value);
}

function fixture({ legacy = false, www } = {}) {
  const elements = new Map(),
    calls = [],
    timers = new Set(),
    subscriptions = [];
  class Element extends EventTarget {
    requestUpdate() {}
    connectedCallback() {}
    disconnectedCallback() {}
  }
  class LegacyFeed extends Element {
    _entryId = null;
    _devices = [];
    _state = null;
    connectedCallback() {
      this._ensureFeed();
    }
    disconnectedCallback() {
      this._teardownFeed();
    }
    _teardownFeed() {}
    async _ensureFeed() {
      if (!this.hass) return;
      this._unsub = await this.hass.connection.subscribeMessage(
        (state) => this._applyState(state),
        { type: "sboom/subscribe", entry_id: this._entryId },
      );
    }
    _applyState(state) {
      this._state = state;
      this._error = "";
    }
    async _onSeek(e) {
      await this.hass.callWS({
        type: "sboom/command",
        action: "seek",
        value: Math.round(e.detail.value),
        entry_id: this._entryId,
      });
    }
    _selectDevice(entry) {
      this._entryId = entry;
    }
  }
  class Feed extends LegacyFeed {
    static targetOptions(devices, pairs = []) {
      return [...pairs, ...devices].map((d) => ({ ...d, label: d.name }));
    }
    static defaultTarget(devices, pairs = []) {
      return pairs.length === 1 && devices.length === 2
        ? { pair_id: pairs[0].pair_id }
        : { entry_id: devices[0]?.entry_id };
    }
    targetFields() {
      return this._pairId
        ? { pair_id: this._pairId }
        : this._entryId
          ? { entry_id: this._entryId }
          : null;
    }
  }
  const template = (strings, ...values) => ({ strings, values });
  const context = vm.createContext({
    LitElement: Element,
    html: template,
    svg: template,
    css: template,
    nothing: null,
    CustomEvent,
    tokens: [],
    choiceStyles: "",
    customElements: {
      get: (name) => elements.get(name),
      define: (name, cls) => elements.set(name, cls),
    },
    window: { matchMedia: () => ({ matches: true }) },
    setTimeout: (fn) => timers.add(fn) && fn,
    clearTimeout: (fn) => timers.delete(fn),
  });
  const clean = (source) =>
    source
      .replace(/^import .*;\s*$/gm, "")
      .replace(/^export /gm, "")
      .replace(/^const _historyVersion = .*;\s*$/gm, "")
      .replace(/^await import\(.*;\s*$/gm, "");
  if (www) {
    for (const name of legacy
      ? ["feed-base"]
      : ["target", "feed-base", "controls", "browse", "history", "stereo"]) {
      const source = readFileSync(
        www + "/components/sboom-" + name + ".js",
        "utf8",
      );
      vm.runInContext(clean(source), context);
    }
  } else {
    context.SboomFeedBase = legacy ? LegacyFeed : Feed;
  }
  const code = clean(
    readFileSync(new URL("../../sboom-card.js", import.meta.url), "utf8"),
  ).replace(
    /await import\("[^"]*sboom-stereo\.js"\)\.catch\([^;]+;/g,
    "void 0;",
  );
  vm.runInContext(code, context);
  const api = {
    Card: elements.get("sboom-card"),
    Editor: elements.get("sboom-card-editor"),
    create: (name) => new (elements.get("sboom-" + name))(),
    configuredTarget: context.configuredTarget,
    calls,
    timers,
    subscriptions,
    devices: { devices, pairs: [pair] },
    hass: {
      user: { id: "alice" },
      callWS: async (msg) => {
        calls.push({ ...msg });
        if (msg.type === "sboom/devices") return api.devices;
        return { success: true };
      },
      connection: {
        subscribeMessage: async (cb, msg) => {
          const sub = { cb, msg: { ...msg }, active: true };
          subscriptions.push(sub);
          return () => {
            sub.active = false;
          };
        },
      },
    },
  };
  return api;
}

test("YAML accepts only a single explicit selector, with auto when both are absent", () => {
  const { configuredTarget, Card } = fixture();
  assert.deepEqual(
    { ...configuredTarget({ entry_id: "L" }) },
    { entry_id: "L" },
  );
  assert.deepEqual({ ...configuredTarget({ pair_id: id }) }, { pair_id: id });
  assert.equal(configuredTarget({}), null);
  for (const config of [
    { entry_id: "L", pair_id: id },
    { pair_id: "" },
    { pair_id: id.toUpperCase() },
    { pair_id: null },
    { pair_id: 123 },
    { entry_id: " " },
  ]) {
    assert.throws(() => new Card().setConfig(config));
  }
});

test("Editor writes either selector and removes both for auto without dropping options", async () => {
  const { Card, Editor, hass } = fixture();
  const view = new Editor();
  view.hass = hass;
  view.setConfig({ entry_id: "L", mode: "full" });
  view.updated(new Map([["hass", null]]));
  await tick();
  let config;
  view.addEventListener("config-changed", (e) => {
    config = { ...e.detail.config };
  });
  view._selectTarget("pair:" + id);
  assert.deepEqual(config, { pair_id: id, mode: "full" });
  view._selectTarget("entry:R");
  assert.deepEqual(config, { entry_id: "R", mode: "full" });
  view._selectTarget("");
  assert.deepEqual(config, { mode: "full" });
  assert.deepEqual(
    { ...(await Card.getStubConfig(hass)) },
    { type: "custom:sboom-card", pair_id: id, mode: "compact" },
  );
  view.setConfig({ pair_id: "000000000000000000000000" });
  assert.match(flatten(view.render()), /Стереопара недоступна/);
});

test("Legacy feed cannot silently subscribe to a physical speaker for a pair", async () => {
  const { Card, calls, hass } = fixture({ legacy: true });
  const card = new Card();
  card.setConfig({ pair_id: id, mode: "full" });
  card.hass = hass;
  card.connectedCallback();
  await tick();
  assert.equal(calls.length, 0);
  assert.match(flatten(card.render()), /Обновите SBoom/);
  assert.doesNotMatch(
    flatten(card.render()),
    /sboom-controls|sboom-browse|sboom-equalizer/,
  );
  card.setConfig({ entry_id: "R" });
  await tick();
  assert.equal(calls.at(-1).entry_id, "R");
  assert.equal((await Card.getStubConfig(hass)).entry_id, "L");
  card.disconnectedCallback();
});

const www = process.env.SBOOM_WWW;
test(
  "Live component contract: concurrent cards, commands, blocked start and restored pair",
  { skip: !www },
  async () => {
    const api = fixture({ www });
    const p = new api.Card(),
      l = new api.Card();
    for (const [card, config] of [
      [p, { pair_id: id }],
      [l, { entry_id: "L" }],
    ]) {
      card.setConfig(config);
      card.hass = api.hass;
      card.connectedCallback();
    }
    await tick();
    const [pairSub, leftSub] = api.subscriptions;
    assert.deepEqual(pairSub.msg, { type: "sboom/subscribe", pair_id: id });
    assert.deepEqual(leftSub.msg, { type: "sboom/subscribe", entry_id: "L" });
    pairSub.cb(state);
    leftSub.cb({ track: null });
    assert.equal(p._state.track.title, track.title);
    assert.equal(l._state.track, null);
    assert.equal(p._serial, null);
    assert.equal(l._serial, "123");
    assert.match(
      flatten(p.render()),
      new RegExp(`<sboom-equalizer[^>]*\\.pairId=${id}`),
    );
    p.setConfig({ pair_id: id, show_equalizer: false });
    assert.doesNotMatch(flatten(p.render()), /sboom-equalizer/);
    p.setConfig({ pair_id: id });
    assert.equal(p._browseOpen, true);
    const browse = Object.assign(api.create("browse"), {
      hass: api.hass,
      pairId: p._pairId,
      entryId: p._entryId,
      stereo: p._state.stereo,
    });
    const controls = Object.assign(api.create("controls"), {
      hass: api.hass,
      pairId: p._pairId,
      entryId: p._entryId,
      state: p._state,
    });
    api.calls.length = 0;
    await browse._play("42", "track", true);
    assert.equal(api.calls.length, 1);
    assert.equal(api.calls[0].pair_id, id);
    assert.equal("entry_id" in api.calls[0], false);
    api.calls.length = 0;
    const blocked = {
      ...stereo,
      stereo_playback_blocked: true,
      stereo_playback_block_reason: "Нет свежего состояния",
    };
    pairSub.cb({ ...state, stereo: blocked, track: null });
    p._idle = true;
    assert.match(flatten(p.render()), /sboom-stereo/);
    browse.stereo = p._state.stereo;
    controls.state = p._state;
    await browse._play("43", "track", true);
    await controls._togglePlay();
    assert.equal(api.calls.length, 0);
    controls.state = { ...controls.state, track };
    await controls._togglePlay();
    assert.deepEqual(api.calls, [
      { type: "sboom/command", action: "pause", pair_id: id },
    ]);
    api.devices = { devices, pairs: [] };
    pairSub.cb({ topology_changed: true });
    pairSub.cb(state);
    await tick();
    assert.equal(p._state, null);
    assert.match(flatten(p.render()), /Стереопара недоступна/);
    assert.doesNotMatch(flatten(p.render()), /sboom-browse|sboom-controls/);
    api.devices = { devices, pairs: [pair] };
    for (const timer of [...api.timers]) {
      api.timers.delete(timer);
      timer();
    }
    await tick();
    assert.deepEqual(api.subscriptions.at(-1).msg, pairSub.msg);
    p._selectDevice("R");
    await tick();
    assert.equal(p._browseOpen, false);
    assert.equal(api.subscriptions.at(-1).msg.entry_id, "R");
    p.disconnectedCallback();
    assert.equal(leftSub.active, true);
    l.disconnectedCallback();
    assert.equal(api.timers.size, 0);
  },
);

test(
  "New feed rejects a saved pair when the server only returns devices",
  { skip: !www },
  async () => {
    const api = fixture({ www });
    api.devices = { devices };
    const card = new api.Card();
    card.setConfig({ pair_id: id });
    card.hass = api.hass;
    card.connectedCallback();
    await tick();
    assert.match(flatten(card.render()), /Обновите SBoom/);
    assert.deepEqual(api.calls, [{ type: "sboom/devices" }]);
    assert.equal(api.subscriptions.length, 0);
    card.disconnectedCallback();
  },
);

test("Missing stereo module leaves the blocked reason visible in compact idle", () => {
  const { Card } = fixture();
  const card = new Card();
  card.setConfig({ pair_id: id });
  card._devices = devices;
  card._pairs = [pair];
  card._idle = true;
  card._state = {
    ...state,
    track: null,
    stereo: {
      ...stereo,
      stereo_playback_blocked: true,
      stereo_playback_block_reason: "Нет свежего состояния",
    },
  };
  assert.match(flatten(card.render()), /Нет свежего состояния/);
  assert.doesNotMatch(flatten(card.render()), /sboom-equalizer/);
  card._state = null;
  assert.equal(card._browseOpen, true);
  assert.doesNotMatch(flatten(card.render()), /sboom-controls|sboom-browse/);
});

test("An unavailable physical ID on the old module cannot select the first device", async () => {
  const { Card, hass, calls } = fixture({ legacy: true });
  const card = new Card();
  card.setConfig({ entry_id: "removed" });
  card.hass = hass;
  card.connectedCallback();
  await tick();
  assert.equal(card._entryId, "removed");
  assert.match(flatten(card.render()), /Колонка недоступна/);
  assert.deepEqual(calls, [{ type: "sboom/devices" }]);
  card.disconnectedCallback();
});

test("Legacy feed throttles unavailable-target retries and cancels them on disconnect", async () => {
  const { Card, hass, calls, timers } = fixture({ legacy: true });
  const card = new Card();
  card.setConfig({ entry_id: "missing" });
  card.hass = hass;
  card.connectedCallback();
  await tick();
  await card._ensureFeed();
  assert.equal(calls.length, 1);
  card.disconnectedCallback();
  assert.equal(timers.size, 0);
});

for (const [label, directory] of [
  ["legacy fixture", null],
  ["installed legacy feed", process.env.SBOOM_LEGACY_WWW],
]) {
  test(
    label +
      ": late R response cannot replace a saved pair or seek on another device",
    { skip: directory === undefined },
    async () => {
      const api = fixture({ legacy: true, www: directory });
      const card = new api.Card();
      let oldSubscription, releaseSubscription, releaseState;
      api.hass.connection.subscribeMessage = (cb, msg) =>
        new Promise((resolve) => {
          oldSubscription = { cb, msg };
          releaseSubscription = () => resolve(() => {});
        });
      const call = api.hass.callWS;
      api.hass.callWS = async (msg) => {
        if (msg.type === "sboom/state" && msg.entry_id === "R") {
          api.calls.push({ ...msg });
          return new Promise((resolve) => {
            releaseState = resolve;
          });
        }
        return call(msg);
      };
      card.setConfig({ entry_id: "R" });
      card.hass = api.hass;
      card.connectedCallback();
      await tick();
      assert.ok(oldSubscription || releaseState);
      const seek = { detail: { value: 13 } };
      await card._onSeek(seek);
      card.setConfig({ pair_id: id });
      const stale = { connected: true, track };
      oldSubscription?.cb(stale);
      releaseSubscription?.();
      releaseState?.(stale);
      await tick();
      await card._onSeek(seek);
      await card._fetchState();
      assert.equal(card._state, null);
      assert.match(flatten(card.render()), /Обновите SBoom/);
      assert.doesNotMatch(
        flatten(card.render()),
        /sboom-controls|sboom-browse/,
      );
      assert.deepEqual(api.calls, [
        { type: "sboom/devices" },
        { type: "sboom/state", entry_id: "R" },
      ]);
      assert.equal(oldSubscription, undefined);
      card._selectDevice("L");
      await tick();
      assert.equal(card._pairId, null);
      assert.equal(card._entryId, "L");
      assert.equal(card._error, "");
      await card._onSeek(seek);
      assert.deepEqual(api.calls.at(-1), {
        type: "sboom/command",
        action: "seek",
        value: 13,
        entry_id: "L",
      });
      card.disconnectedCallback();
      assert.equal(api.timers.size, 0);
    },
  );
}

test("Legacy polling revalidates the same entry before each read and stops on disconnect", async () => {
  const api = fixture({ legacy: true });
  const card = new api.Card();
  card.setConfig({ entry_id: "R" });
  card.hass = api.hass;
  card.connectedCallback();
  await tick();
  const advance = async () => {
    for (const timer of [...api.timers]) {
      api.timers.delete(timer);
      timer();
    }
    await tick();
  };
  assert.equal(card._state.success, true);
  api.calls.length = 0;
  api.devices = { devices: [devices[0]] };
  await advance();
  assert.equal(card._state, null);
  assert.match(card._error, /Колонка недоступна/);
  assert.deepEqual(api.calls, [{ type: "sboom/devices" }]);
  api.devices = { devices };
  await advance();
  assert.deepEqual(api.calls.at(-1), { type: "sboom/state", entry_id: "R" });
  let release;
  api.hass.callWS = async (msg) =>
    msg.type === "sboom/devices"
      ? api.devices
      : new Promise((resolve) => {
          release = resolve;
        });
  await advance();
  card.disconnectedCallback();
  release({ track });
  await tick();
  assert.equal(card._state, null);
  assert.equal(api.timers.size, 0);
});

test("Pair catalogue defaults to open, including idle, and manual collapse survives state updates", async () => {
  const { Card } = fixture();
  const card = new Card();
  card.setConfig({ pair_id: id, mode: "compact" });
  card._state = state;
  card._idle = true;
  assert.equal(card._browseOpen, true);
  assert.match(flatten(card.render()), /Музыка/);
  assert.match(flatten(card.render()), /sboom-browse/);
  assert.doesNotMatch(flatten(card.render()), /class="stage idle/);
  card._toggleBrowse();
  card._onStateApplied(state);
  card.setConfig({ pair_id: id, mode: "compact" });
  assert.equal(card._browseOpen, false);
  assert.doesNotMatch(flatten(card.render()), /sboom-browse/);
  await card._openMusic();
  await card._openMusic();
  assert.equal(card._browseOpen, true);
  assert.match(flatten(card.render()), /sboom-browse/);
  assert.equal(card._pairId, id);
});

test("Explicit show_browse wins over pair default and mode in YAML and editor", () => {
  const { Card, Editor } = fixture();
  const card = new Card();
  const editor = new Editor();
  const configs = [
    [{ pair_id: id }, true],
    [{ pair_id: id, mode: "full", show_browse: false }, false],
    [{ pair_id: id, show_browse: true }, true],
    [{ entry_id: "L", mode: "compact" }, false],
    [{ entry_id: "L", mode: "full" }, true],
    [{ entry_id: "L", show_browse: false }, false],
  ];
  for (const [config, open] of configs) {
    card.setConfig(config);
    assert.equal(card._browseOpen, open);
    editor.setConfig(config);
    const template = editor.render();
    const index = template.strings.findIndex((str) =>
      str.endsWith(".checked="),
    );
    assert.equal(template.values[index], open);
  }
});

test(
  "Automatic selection and picker switch the catalogue to the active pair",
  { skip: !www },
  async () => {
    const api = fixture({ www });
    const card = new api.Card();
    card.hass = api.hass;
    card.setConfig({});
    card.connectedCallback();
    await tick();
    api.subscriptions.at(-1).cb(state);
    assert.equal(card._browseOpen, true);
    card._selectDevice("L");
    await tick();
    api.subscriptions.at(-1).cb({ track: null });
    assert.equal(card._browseOpen, false);
    card._selectDevice(null, id);
    await tick();
    api.subscriptions.at(-1).cb(state);
    assert.equal(card._browseOpen, true);
    card._toggleBrowse();
    api.subscriptions.at(-1).cb({ topology_changed: true });
    await tick();
    api.subscriptions.at(-1).cb(state);
    assert.equal(card._browseOpen, false);
    card.setConfig({ show_browse: false });
    assert.equal(card._pairId, id);
    await card._openMusic();
    assert.equal(card._browseOpen, true);
    card._selectDevice("R");
    await tick();
    card._selectDevice(null, id);
    await tick();
    assert.equal(card._browseOpen, false);
    card.disconnectedCallback();
  },
);
