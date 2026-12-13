/**
 * SBoom Card — компактная Lovelace-карточка плеера SberBoom.
 *
 * НЕ дублирует код: наследует data-feed из `SboomFeedBase` и переиспользует
 * Lit-компоненты панели, импортируя их по URL, который РАЗДАЁТ САМА интеграция
 * `sboom_ha` (`/sboom_panel/...`, cache_headers=False). Один общий `lit-base`
 * → консистентный Lit-runtime между панелью и карточкой. Требует установленной
 * интеграции sboom_ha (иначе нет ни WS-API, ни этих модулей).
 *
 * Визуально — мини-клон immersive-панели: обложка во весь фон карточки (.art),
 * верхняя вуаль, фрост-стекло снизу (.glass) с now-playing + транспортом,
 * ambient-glow из цвета обложки; browse — раскрываемый фрост-блок под картой.
 *
 * Конфиг карточки:
 *   type: custom:sboom-card
 *   entry_id: <config_entry колонки>   # либо pair_id подтверждённой пары
 *   mode: compact | full               # full = сразу с browse
 *   show_browse: true|false            # по умолчанию открыт у пары и в full
 *   show_equalizer: true|false         # блок эквалайзера/настроек колонки (sberhome)
 */

// Побочные импорты — регистрируют custom-элементы панели (те же файлы, что
// грузит сама панель). Абсолютный путь резолвится к статике интеграции.
import "/sboom_panel/components/sboom-toast.js";
import "/sboom_panel/components/sboom-nowplaying.js";
import "/sboom_panel/components/sboom-controls.js";
import "/sboom_panel/components/sboom-track-row.js";
import "/sboom_panel/components/sboom-tile.js";
import "/sboom_panel/components/sboom-browse.js";
import "/sboom_panel/components/sboom-equalizer.js";

import { LitElement, html, css, nothing } from "/sboom_panel/lit-base.js";
import { SboomFeedBase } from "/sboom_panel/components/sboom-feed-base.js";
import { tokens } from "/sboom_panel/components/sboom-tokens.css.js";

const DEFAULT_GLOW = "#7C5CFF";
const CARD_VERSION = "0.3.0-beta.4";
const pairSupport =
  typeof SboomFeedBase.prototype.targetFields === "function" &&
  typeof SboomFeedBase.targetOptions === "function" &&
  typeof SboomFeedBase.defaultTarget === "function";
if (pairSupport) {
  await import("/sboom_panel/components/sboom-stereo.js").catch(
    () => undefined,
  );
}

function configuredTarget(config) {
  if ("pair_id" in config) {
    if (
      "entry_id" in config ||
      typeof config.pair_id !== "string" ||
      !/^[0-9a-f]{24}$/.test(config.pair_id)
    ) {
      throw new Error("Укажите только pair_id из списка стереопар SBoom.");
    }
    return { pair_id: config.pair_id };
  }
  if ("entry_id" in config) {
    if (typeof config.entry_id !== "string" || !config.entry_id.trim()) {
      throw new Error("Выберите колонку или удалите поле entry_id.");
    }
    return { entry_id: config.entry_id };
  }
  return null;
}

function targetKey(target) {
  if (target.pair_id) return "pair:" + target.pair_id;
  if (target.entry_id) return "entry:" + target.entry_id;
  return "";
}

function targetOptions(devices, pairs) {
  if (pairSupport) return SboomFeedBase.targetOptions(devices, pairs);
  return devices.map((d) => ({ ...d, label: d.name }));
}

function browseByDefault(config, pairId) {
  return config.show_browse ?? (!!pairId || config.mode === "full");
}

/* ────────────────────────────────────────────────────────────────────────
 * GUI-редактор конфигурации карточки (инлайн в тот же модуль — HACS ставит
 * один файл `filename`, отдельный редактор-файл не доедет). Эмитит
 * стандартное `config-changed`.
 * ──────────────────────────────────────────────────────────────────────── */
class SboomCardEditor extends LitElement {
  static get properties() {
    return {
      hass: { type: Object },
      _config: { type: Object },
      _devices: { type: Array },
      _pairs: { type: Array },
    };
  }

  constructor() {
    super();
    this._config = {};
    this._devices = [];
    this._pairs = [];
    this._devicesLoaded = false;
  }

  setConfig(config) {
    this._config = { ...config };
  }

  updated(changed) {
    if (changed.has("hass") && this.hass && !this._devicesLoaded) {
      this._devicesLoaded = true;
      this.hass
        .callWS({ type: "sboom/devices" })
        .then((res) => {
          this._devices = res?.devices || [];
          this._pairs = res?.pairs || [];
        })
        .catch(() => {
          this._devices = [];
          this._pairs = [];
          this._devicesLoaded = false;
        });
    }
  }

  _selectTarget(key) {
    const { entry_id, pair_id, ...config } = this._config;
    this._config = config;
    this._emit(
      key.startsWith("pair:")
        ? { pair_id: key.slice(5) }
        : key.startsWith("entry:")
          ? { entry_id: key.slice(6) }
          : {},
    );
  }

  _emit(patch) {
    this._config = { ...this._config, ...patch };
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: this._config },
        bubbles: true,
        composed: true,
      }),
    );
  }

  render() {
    const c = this._config || {};
    const options = targetOptions(this._devices, this._pairs);
    const selected = targetKey(c);
    const pair =
      !selected && pairSupport
        ? SboomFeedBase.defaultTarget(this._devices, this._pairs)?.pair_id
        : c.pair_id;
    return html`
      <div class="form">
        <label class="field">
          <span class="lbl">Колонка или стереопара</span>
          <select @change=${(e) => this._selectTarget(e.target.value)}>
            <option value="" ?selected=${!selected}>Автовыбор</option>
            ${
              selected && !options.some((d) => targetKey(d) === selected)
                ? html`<option value=${selected} selected disabled>
                    ${c.pair_id ? "Стереопара недоступна" : "Колонка недоступна"}
                  </option>`
                : nothing
            }
            ${options.map(
              (d) =>
                html`<option
                  value=${targetKey(d)}
                  ?selected=${selected === targetKey(d)}
                >
                  ${d.label}
                </option>`,
            )}
          </select>
        </label>

        <label class="field">
          <span class="lbl">Режим</span>
          <select @change=${(e) => this._emit({ mode: e.target.value })}>
            <option
              value="compact"
              ?selected=${(c.mode || "compact") === "compact"}
            >
              Компактный
            </option>
            <option value="full" ?selected=${c.mode === "full"}>
              Полный (с каталогом)
            </option>
          </select>
        </label>

        <label class="field row">
          <input
            type="checkbox"
            .checked=${browseByDefault(c, pair)}
            @change=${(e) => this._emit({ show_browse: e.target.checked })}
          />
          <span class="lbl">Сразу открывать поиск, очередь и историю</span>
        </label>

        <label class="field row">
          <input
            type="checkbox"
            .checked=${c.show_equalizer !== false}
            @change=${(e) => this._emit({ show_equalizer: e.target.checked })}
          />
          <span class="lbl">Эквалайзер и настройки колонки</span>
        </label>

        <p class="hint">
          Карточке нужна установленная интеграция <b>sboom_ha</b> (WS-API +
          общие компоненты). Если колонок несколько — задайте нужную здесь.
        </p>
      </div>
    `;
  }

  static get styles() {
    return [
      tokens,
      css`
        .form {
          display: flex;
          flex-direction: column;
          gap: 14px;
          color: var(--sb-ink);
          font-family: system-ui, "Segoe UI", Roboto, sans-serif;
          padding: 4px 2px;
        }
        .field {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .field.row {
          flex-direction: row;
          align-items: center;
          gap: 10px;
        }
        .lbl {
          font-size: 13px;
          color: var(--sb-ink-dim);
        }
        select {
          min-height: var(--sb-button-height, 36px);
          min-width: 0;
          max-width: 100%;
          background: var(--sb-elev);
          color: var(--sb-ink);
          border: 1px solid var(--sb-line);
          border-radius: var(--sb-radius-sm);
          font: inherit;
          font-size: 14px;
          padding: 9px 12px;
          cursor: pointer;
        }
        input[type="checkbox"] {
          width: 18px;
          height: 18px;
          accent-color: var(--sb-accent);
        }
        .hint {
          margin: 4px 0 0;
          font-size: 12px;
          color: var(--sb-ink-faint);
          line-height: 1.5;
        }
      `,
    ];
  }
}

customElements.define("sboom-card-editor", SboomCardEditor);

class SboomCard extends SboomFeedBase {
  static get properties() {
    return {
      _glow: { type: String },
      _picker: { type: Boolean },
      _browseOverride: { state: true },
      _idle: { type: Boolean },
    };
  }

  constructor() {
    super();
    this._glow = DEFAULT_GLOW;
    this._lastCover = null;
    this._picker = false;
    this._supportsPairs = pairSupport;
    this._pairId = null;
    this._configured = false;
    this._browseConfig = {};
    this._browseOverride = null;
    this._idle = false; // после простоя транспорт+громкость сворачиваются
    this._idleTimer = null;
    this._wake = this._wake.bind(this);
  }

  connectedCallback() {
    super.connectedCallback(); // поднимает feed (SboomFeedBase)
    this._wake();
  }

  disconnectedCallback() {
    super.disconnectedCallback(); // гасит feed
    clearTimeout(this._idleTimer);
  }

  // как в панели: активность мыши/касания «будит», через 10с простоя —
  // сворачиваем контролы+громкость, оставляя метаданные+скраббер (обложка
  // видна лучше). Reflow-free: .stage держит высоту (aspect-ratio/min-height).
  _wake() {
    if (this._idle) this._idle = false;
    clearTimeout(this._idleTimer);
    this._idleTimer = setTimeout(() => {
      this._idle = true;
    }, 10000);
  }

  // Старый feed не отменяет незавершённую подписку после смены адресата.
  // На нём раз в 5 с проверяем состав и читаем только явный entry_id.
  async _ensureFeed() {
    if (!this._configured) return;
    if (pairSupport) return super._ensureFeed();
    if (this._pairId) {
      this._error =
        "Стереопара недоступна. Обновите SBoom и перезагрузите страницу.";
      return;
    }
    if (
      !this.hass ||
      this._legacyPending ||
      this._legacyRetry ||
      this.isConnected === false
    )
      return;
    const pending = (this._legacyPending = {});
    try {
      const result = await this.hass.callWS({ type: "sboom/devices" });
      if (this._legacyPending !== pending) return;
      this._devices = result?.devices || [];
      this._entryId ||= this._devices[0]?.entry_id;
      const entry = this._entryId;
      if (
        typeof entry !== "string" ||
        !entry.trim() ||
        !this._devices.some((d) => d.entry_id === entry)
      ) {
        throw new Error("Колонка недоступна");
      }
      const state = await this.hass.callWS({
        type: "sboom/state",
        entry_id: entry,
      });
      if (this._legacyPending !== pending) return;
      if (!state || state.pair_id || state.terminated)
        throw new Error("Колонка недоступна");
      this._state = state;
      this._error = "";
      this._onStateApplied(state);
    } catch (error) {
      if (this._legacyPending !== pending) return;
      this._state = null;
      this._error = error.message || String(error);
    } finally {
      if (this._legacyPending === pending) {
        this._legacyPending = null;
        this._legacyRetry = setTimeout(() => {
          this._legacyRetry = null;
          this._ensureFeed();
        }, 5000);
      }
    }
  }

  _teardownFeed() {
    if (pairSupport) return super._teardownFeed();
    clearTimeout(this._legacyRetry);
    this._legacyRetry = null;
    this._legacyPending = null;
    this._state = null;
  }

  get _readyTarget() {
    if (!this._state) return null;
    if (pairSupport) return this.targetFields();
    return !this._pairId &&
      this._entryId &&
      this._devices.some((d) => d.entry_id === this._entryId)
      ? { entry_id: this._entryId }
      : null;
  }

  _onSeek(event) {
    if (
      this.isConnected === false ||
      this._pairId ||
      !this._readyTarget?.entry_id
    )
      return;
    return super._onSeek(event);
  }

  _fetchState() {
    if (pairSupport) return super._fetchState();
    if (!this._readyTarget?.entry_id) return;
    clearTimeout(this._legacyRetry);
    this._legacyRetry = null;
    return this._ensureFeed();
  }

  // ── Lovelace card API ──────────────────────────────────────────────────
  setConfig(config) {
    if (!config || typeof config !== "object") {
      throw new Error("sboom-card: некорректная конфигурация");
    }
    const target = configuredTarget(config);
    const key = targetKey(config);
    // Автовыбор может разрешиться в пару только после ответа sboom/devices.
    // При повторном setConfig сохраняем сворачивание и ручной выбор в авторежиме.
    const changed =
      this._configTarget !== key ||
      (target &&
        key !== targetKey({ entry_id: this._entryId, pair_id: this._pairId }));
    if (
      changed ||
      config.show_browse !== this._browseConfig.show_browse ||
      config.mode !== this._browseConfig.mode
    )
      this._browseOverride = null;
    this._configTarget = key;
    this._browseConfig = { mode: config.mode, show_browse: config.show_browse };
    // Эквалайзер/настройки колонки (по умолчанию показываем — компонент сам
    // скрывается, если у колонки нет эквалайзера или sberhome не установлена).
    this._showEqualizer = config.show_equalizer !== false;
    if (changed) {
      this._teardownFeed();
      if (this._configured) this._onDeviceSelected();
      this._entryId = target?.entry_id || null;
      this._pairId = target?.pair_id || null;
      this._state = null;
      this._error = "";
    }
    this._configured = true;
    if (changed || !target) this._ensureFeed();
    this.requestUpdate();
  }

  getCardSize() {
    // immersive-карта ~min360/max560px ≈ 8 юнитов; browse-панель до 62vh ≈ +6
    return this._browseOpen ? 14 : 8;
  }

  static getConfigElement() {
    return document.createElement("sboom-card-editor");
  }

  static async getStubConfig(hass) {
    try {
      const res = await hass.callWS({ type: "sboom/devices" });
      const first = res?.devices?.[0]?.entry_id;
      const target = pairSupport
        ? SboomFeedBase.defaultTarget(res?.devices, res?.pairs)
        : first
          ? { entry_id: first }
          : null;
      return {
        type: "custom:sboom-card",
        ...target,
        mode: "compact",
      };
    } catch {
      return { type: "custom:sboom-card", mode: "compact" };
    }
  }

  // ── presentation-хуки базы ─────────────────────────────────────────────
  _onStateApplied(state) {
    this._syncGlow(state?.track?.cover_url || null);
  }

  _onDeviceSelected(_entryId) {
    this._glow = DEFAULT_GLOW;
    this._lastCover = null;
  }

  async _syncGlow(coverUrl) {
    if (coverUrl === this._lastCover) return;
    this._lastCover = coverUrl;
    if (!coverUrl) {
      this._glow = DEFAULT_GLOW;
      return;
    }
    const color = await this.fetchCoverColor(coverUrl);
    if (coverUrl === this._lastCover) this._glow = color || DEFAULT_GLOW;
  }

  _togglePicker(e) {
    if (super._togglePicker) return super._togglePicker(e);
    // Совместимость с версией SBoom до общего меню.
    e?.stopPropagation();
    this._picker = !this._picker;
    if (this._picker) {
      const close = () => {
        this._picker = false;
        window.removeEventListener("click", close);
      };
      setTimeout(() => window.addEventListener("click", close), 0);
    }
  }

  _selectDevice(entryId, pairId) {
    this._closePicker?.();
    this._picker = false;
    if (
      (entryId || null) !== this._entryId ||
      (pairId || null) !== this._pairId
    ) {
      this._browseOverride = null;
    }
    if (pairSupport) return super._selectDevice(entryId, pairId);
    if (!entryId || pairId || entryId === this._entryId) return;
    this._teardownFeed();
    this._pairId = null;
    this._entryId = entryId;
    this._error = "";
    this._onDeviceSelected(entryId);
    this._ensureFeed();
  }

  get _deviceName() {
    if (this._pairId) return this._selectedTarget?.name || "Стереопара";
    const d = this._devices.find((x) => x.entry_id === this._entryId);
    return this._selectedTarget?.name || d?.name || "SberBoom";
  }

  // serial активной колонки — мост к сущностям эквалайзера sberhome
  get _serial() {
    const d = this._devices.find((x) => x.entry_id === this._entryId);
    return d?.serial || null;
  }

  get _browseOpen() {
    return (
      this._browseOverride ?? browseByDefault(this._browseConfig, this._pairId)
    );
  }

  async _openMusic() {
    if (!this._readyTarget?.pair_id) return;
    if (!this._browseOpen) this._toggleBrowse();
    await this.updateComplete;
    const catalogue = this.shadowRoot?.querySelector(
      "#catalogue.open .browse-inner",
    );
    if (!catalogue) return;
    catalogue.scrollTop = 0;
    catalogue.focus({ preventScroll: true });
    catalogue.scrollIntoView({ block: "start", inline: "nearest" });
  }

  _toggleBrowse() {
    this._browseOverride = !this._browseOpen;
    // сообщить лейауту, что размер карточки изменился
    this.dispatchEvent(
      new CustomEvent("iron-resize", { bubbles: true, composed: true }),
    );
  }

  static get styles() {
    return [
      tokens,
      css`
        :host {
          display: block;
        }
        * {
          box-sizing: border-box;
        }

        /* ── .root: несёт ambient-glow (inline --sb-glow) + объединяет карту, browse, toast ── */
        .root {
          display: block;
          container-type: inline-size;
          transition: --sb-glow 0.6s ease;
        }

        /* ── .stage = .player панели: обложка-фон + вуаль + фрост-стекло снизу ── */
        .stage {
          position: relative;
          display: flex;
          flex-direction: column;
          border-radius: var(--sb-radius);
          overflow: hidden;
          isolation: isolate; /* свой stacking-context для z-index слоёв */
          /* компактная адаптивная высота: не жёсткий квадрат — обложка проступает над стеклом */
          aspect-ratio: 5 / 6;
          min-height: 360px;
          max-height: 560px;
          color: #fff;
          font-family: system-ui, "Segoe UI", Roboto, sans-serif;
          background:
            radial-gradient(
              120% 90% at 30% 12%,
              var(--sb-glow-soft),
              transparent 60%
            ),
            var(--sb-elev);
          box-shadow:
            0 12px 30px -18px rgba(0, 0, 0, 0.48),
            inset 0 0 0 1px rgba(255, 255, 255, 0.06);
        }

        .stage.pair {
          aspect-ratio: auto;
          padding-top: 72px;
          min-height: 340px;
          max-height: none;
        }
        .stage.pair sboom-controls {
          max-height: none;
          overflow: visible;
        }
        .stage.pair .glass {
          background: linear-gradient(
            to top,
            rgba(8, 8, 12, 0.8),
            rgba(8, 8, 12, 0.55)
          );
        }

        /* ── .art (z0): обложка cover / фолбэк-градиент glow-soft+elev ── */
        .art {
          position: absolute;
          inset: 0;
          z-index: 0;
          background:
            radial-gradient(
              120% 90% at 30% 12%,
              var(--sb-glow-soft),
              transparent 60%
            ),
            var(--sb-elev);
        }
        .art img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }

        /* ── .veil (z1): верхняя вуаль под .head, чтобы белый текст читался поверх любой обложки ── */
        .veil {
          position: absolute;
          inset: 0;
          z-index: 1;
          pointer-events: none;
          background: linear-gradient(
            to bottom,
            rgba(6, 6, 10, 0.5),
            transparent 24%
          );
        }

        /* ── .head (z3): picker/dot слева, каталог + version справа ── */
        .head {
          position: absolute;
          inset: 0 0 auto 0;
          z-index: 3;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 14px 16px;
        }
        .picker {
          position: relative;
          min-width: 0;
        }
        .brand {
          display: inline-flex;
          align-items: center;
          gap: 9px;
          max-width: 100%;
          border: none;
          min-height: var(--sb-head-height, 44px);
          background: var(--sb-frost, rgba(12, 15, 21, 0.62));
          box-shadow: var(--sb-frost-edge);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          color: #fff;
          font: inherit;
          font-weight: 600;
          font-size: 13px;
          padding: 7px 12px;
          border-radius: 999px;
          cursor: default;
        }
        .brand.switch {
          cursor: pointer;
          transition: background 0.15s ease;
        }
        .brand.switch:hover {
          background: rgba(12, 15, 21, 0.78);
        }
        .brand:focus-visible {
          outline: 2px solid #fff;
          outline-offset: 2px;
        }
        .brand .nm {
          min-width: 0;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .brand .chev {
          flex: none;
          width: 18px;
          height: 18px;
          opacity: 0.88;
        }
        .brand[aria-expanded="true"] .chev {
          transform: rotate(180deg);
        }
        .dot {
          width: 8px;
          height: 8px;
          flex: none;
          border-radius: 50%;
          background: var(--sb-glow);
          box-shadow: 0 0 10px var(--sb-glow);
        }
        .dot.off {
          background: rgba(255, 255, 255, 0.5);
          box-shadow: none;
        }
        .menu {
          position: absolute;
          top: calc(100% + 6px);
          left: 0;
          box-sizing: border-box;
          width: min(268px, 82vw);
          max-height: 220px;
          overflow-y: auto;
          overflow-wrap: anywhere;
          padding: 6px;
          background: rgba(20, 20, 26, 0.94);
          backdrop-filter: blur(22px);
          -webkit-backdrop-filter: blur(22px);
          border: 1px solid var(--sb-line);
          border-radius: 14px;
          box-shadow: 0 20px 44px -16px rgba(0, 0, 0, 0.72);
          z-index: 5;
        }
        .menu button {
          display: flex;
          align-items: center;
          gap: 9px;
          width: 100%;
          border: none;
          background: none;
          color: #f0f1f5;
          font: inherit;
          font-size: 13px;
          min-height: 40px;
          text-align: left;
          padding: 9px 10px;
          border-radius: 9px;
          cursor: pointer;
        }
        .menu button[aria-checked="false"] .dot {
          background: rgba(255, 255, 255, 0.32);
          box-shadow: none;
        }
        .menu button:focus-visible {
          outline: 2px solid #fff;
          outline-offset: -2px;
        }
        .menu button:hover {
          background: rgba(255, 255, 255, 0.1);
        }
        .menu button[aria-checked="true"] {
          background: rgba(255, 255, 255, 0.15);
          font-weight: 600;
        }

        /* правый кластер головы: каталог-пилюля + версия — тот же frost-рецепт */
        .head-right {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          flex: none;
        }
        .browse-btn {
          appearance: none;
          border: none;
          min-height: var(--sb-head-height, 44px);
          background: var(--sb-frost, rgba(12, 15, 21, 0.62));
          box-shadow: var(--sb-frost-edge);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          color: rgba(255, 255, 255, 0.82);
          font: inherit;
          font-size: 13px;
          font-weight: 600;
          padding: 6px 12px;
          border-radius: 999px;
          cursor: pointer;
          transition:
            background 0.15s ease,
            color 0.15s ease;
        }
        .browse-btn:hover {
          background: rgba(12, 15, 21, 0.78);
          color: #fff;
        }
        .browse-btn[aria-pressed="true"] {
          color: #fff;
          box-shadow: inset 0 0 0 1px var(--sb-glow);
        }
        .browse-btn:focus-visible {
          outline: 2px solid #fff;
          outline-offset: 2px;
        }
        .music {
          display: inline-flex;
          border-radius: 999px;
          background: var(--sb-frost, rgba(12, 15, 21, 0.62));
          box-shadow: var(--sb-frost-edge);
          backdrop-filter: blur(12px);
        }
        .music button {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          min-height: var(--sb-head-height, 44px);
          min-width: 44px;
          border: 0;
          border-radius: inherit;
          background: transparent;
          box-shadow: none;
          backdrop-filter: none;
          -webkit-backdrop-filter: none;
          color: white;
          cursor: pointer;
          font: inherit;
          font-size: 13px;
          font-weight: 600;
        }
        .music .browse-btn {
          border-radius: 999px 0 0 999px;
        }
        .music button:focus-visible {
          outline: 2px solid white;
          outline-offset: -3px;
        }
        .music button:hover,
        .music button:focus-visible {
          background: rgba(255, 255, 255, 0.16);
        }
        .music .collapse {
          border-left: 1px solid rgba(255, 255, 255, 0.28);
          border-radius: 0 999px 999px 0;
        }
        .music .collapse svg {
          width: 18px;
          height: 18px;
          stroke-linecap: round;
          stroke-linejoin: round;
        }
        .music .collapse[aria-expanded="true"] svg {
          transform: rotate(180deg);
        }
        @container (max-width: 460px) {
          .stage.pair .version {
            display: none;
          }
          .stage.pair .head {
            padding-inline: 10px;
            gap: 6px;
          }
        }
        @container (max-width: 360px) {
          .stage.pair .music .browse-btn {
            padding-inline: 8px;
          }
          .stage.pair .brand {
            padding-inline: 8px;
            gap: 5px;
            font-size: 13px;
          }
        }
        .version {
          font-family: var(--sb-mono);
          font-size: 11px;
          color: rgba(255, 255, 255, 0.72);
          padding: 4px 9px;
          border-radius: 999px;
          background: rgba(0, 0, 0, 0.3);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          flex: none;
        }

        /* ── .glass (z2): фрост-стекло снизу — контейнер nowplaying + controls ── */
        .glass {
          position: relative;
          z-index: 2;
          margin-top: auto; /* прижимает стекло к низу flex-колонки .stage */
          width: 100%;
          padding: 16px 22px;
          background: linear-gradient(
            to top,
            rgba(8, 8, 12, 0.78) 0%,
            rgba(8, 8, 12, 0.5) 60%,
            rgba(8, 8, 12, 0.48) 100%
          );
          backdrop-filter: blur(18px) saturate(1.6);
          -webkit-backdrop-filter: blur(18px) saturate(1.6);
          transition:
            padding 0.45s ease,
            opacity 0.45s ease;
        }
        sboom-nowplaying {
          display: block;
        }
        sboom-controls {
          display: block;
          margin-top: 16px;
          overflow: hidden;
          max-height: 260px;
          opacity: 1;
          transition:
            max-height 0.45s ease,
            opacity 0.35s ease,
            margin-top 0.45s ease;
        }
        /* idle: контролы+громкость сворачиваются, стекло приседает — обложка
           виднее (как в панели). .stage держит высоту → без reflow дашборда. */
        .stage.idle:not(:focus-within) sboom-controls {
          max-height: 0;
          opacity: 0;
          margin-top: 0;
          pointer-events: none;
        }
        .stage.idle:not(:focus-within) .glass {
          padding-bottom: 12px;
          opacity: 0.92;
        }

        /* ошибка — тонкий чип поверх стекла */
        .error {
          margin: 0 0 12px;
          padding: 9px 12px;
          border-radius: var(--sb-radius-sm);
          background: color-mix(in srgb, #ff4d4f 24%, rgba(8, 8, 12, 0.6));
          border: 1px solid color-mix(in srgb, #ff4d4f 50%, transparent);
          color: #fff;
          font-size: 12px;
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
        }

        /* ── browse: collapsible фрост-блок под immersive-картой (тот же язык стекла) ── */
        .browse-panel {
          overflow: hidden;
          max-height: 0;
          opacity: 0;
          margin-top: 0;
          transition:
            max-height 0.45s ease,
            opacity 0.35s ease,
            margin-top 0.35s ease;
        }
        .browse-panel.open {
          max-height: 62vh;
          opacity: 1;
          margin-top: 10px;
        }
        .browse-panel.pair {
          transition: none;
        }
        .browse-inner {
          scroll-margin-top: calc(var(--header-height, 56px) + 10px);
          border: 1px solid var(--sb-line);
          border-radius: var(--sb-radius);
          background:
            radial-gradient(
              120% 120% at 12% 0%,
              var(--sb-glow-soft),
              transparent 55%
            ),
            var(--sb-elev);
          backdrop-filter: blur(18px) saturate(1.4);
          -webkit-backdrop-filter: blur(18px) saturate(1.4);
          box-shadow: 0 18px 44px -26px rgba(0, 0, 0, 0.6);
          padding: 4px 6px 12px;
          max-height: 62vh;
          overflow: auto;
        }
        sboom-browse {
          display: block;
        }
        sboom-equalizer {
          display: block;
          margin-top: 12px;
        }

        /* ── адаптив ── */
        @media (max-width: 480px) {
          .stage {
            aspect-ratio: 4 / 5;
            min-height: 370px;
          }
          .glass {
            padding: 14px 16px;
          }
          .brand {
            max-width: min(52vw, 100%);
          }
          .version {
            display: none;
          }
        }

        /* ── reduced-motion: гасим glow-transition и коллапс-анимации ── */
        @media (prefers-reduced-motion: reduce) {
          .root,
          .glass,
          sboom-controls,
          .browse-panel,
          .brand.switch,
          .browse-btn {
            transition: none;
          }
        }
      `,
    ];
  }

  render() {
    const connected = this._state?.connected;
    const cover = this._state?.track?.cover_url || "";
    const targets = targetOptions(this._devices, this._pairs);
    const selected = targetKey({
      entry_id: this._entryId,
      pair_id: this._pairId,
    });
    const multi =
      targets.length > 1 ||
      (targets.length && !targets.some((d) => targetKey(d) === selected));
    const ready = this._readyTarget;
    const stereo = this._state?.stereo;
    return html`
      <div
        class="root"
        @toast=${this._onToast}
        style=${this._glow ? `--sb-glow:${this._glow}` : nothing}
      >
        <!-- immersive-карта: обложка-фон + вуаль + фрост-стекло снизу -->
        <div
          class="stage ${this._pairId ? "pair" : this._idle ? "idle" : ""}"
          @command-done=${this._fetchState}
          @pointermove=${this._wake}
          @pointerdown=${this._wake}
          @touchstart=${this._wake}
        >
          <!-- .art (z0): обложка = фон карточки / фолбэк-градиент -->
          <div class="art ${cover ? "" : "empty"}">
            ${cover ? html`<img src=${cover} alt="" />` : nothing}
          </div>

          <!-- .veil (z1): верхняя вуаль под .head -->
          <div class="veil"></div>

          <!-- .head (z3): picker/dot слева, каталог + version справа -->
          <div class="head">
            <div class="picker" @keydown=${this._onPickerKey}>
              <button
                class="brand ${multi ? "switch" : ""}"
                aria-haspopup=${multi ? "menu" : nothing}
                aria-expanded=${multi ? String(this._picker) : nothing}
                @click=${multi ? this._togglePicker : nothing}
              >
                <span class="dot ${connected ? "" : "off"}"></span>
                <span class="nm" title=${this._deviceName}
                  >${this._deviceName}</span
                >
                ${
                  multi
                    ? html`<svg
                        class="chev"
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.8"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path d="m6 9 6 6 6-6" />
                      </svg>`
                    : nothing
                }
              </button>
              ${
                this._picker && multi
                  ? html`<div
                      class="menu"
                      role="menu"
                      aria-label="Выбор устройства"
                    >
                      ${targets.map(
                        (d) =>
                          html`<button
                            role="menuitemradio"
                            aria-checked=${
                              targetKey(d) === selected ? "true" : "false"
                            }
                            @click=${() => this._selectDevice(d.entry_id, d.pair_id)}
                          >
                            <span class="dot"></span>${d.label}
                          </button>`,
                      )}
                    </div>`
                  : nothing
              }
            </div>

            <div class="head-right">
              ${
                this._pairId
                  ? html`<div class="music">
                      <button
                        class="browse-btn"
                        aria-controls="catalogue"
                        aria-label="Выбрать музыку, поиск, очередь и история"
                        title="Выбрать музыку"
                        ?disabled=${!ready}
                        @click=${this._openMusic}
                      >
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          aria-hidden="true"
                        >
                          <circle cx="10" cy="10" r="7"></circle>
                          <path d="M15 15l6 6"></path>
                        </svg>
                        Музыка
                      </button>
                      <button
                        class="collapse"
                        aria-controls="catalogue"
                        aria-label=${this._browseOpen ? "Свернуть каталог" : "Развернуть каталог"}
                        title=${this._browseOpen ? "Свернуть каталог" : "Развернуть каталог"}
                        aria-expanded=${String(!!ready && this._browseOpen)}
                        ?disabled=${!ready}
                        @click=${this._toggleBrowse}
                      >
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          aria-hidden="true"
                        >
                          <path d="m6 9 6 6 6-6"></path>
                        </svg>
                      </button>
                    </div>`
                  : html`<button
                      class="browse-btn"
                      ?disabled=${!ready}
                      aria-pressed=${String(this._browseOpen)}
                      @click=${this._toggleBrowse}
                    >
                      ${this._browseOpen ? "Свернуть" : "Каталог"}
                    </button>`
              }
              <span class="version">v${CARD_VERSION}</span>
            </div>
          </div>

          <!-- .glass (z2): фрост-стекло снизу → nowplaying + controls -->
          <div class="glass">
            ${
              this._error
                ? html`<div class="error">${this._error}</div>`
                : nothing
            }
            <sboom-nowplaying
              .state=${this._state}
              @seek=${this._onSeek}
            ></sboom-nowplaying>
            ${
              ready
                ? html`<sboom-controls
                    .pairId=${this._pairId}
                    .hass=${this.hass}
                    .state=${this._state}
                    .entryId=${this._entryId}
                  ></sboom-controls>`
                : nothing
            }
          </div>
        </div>

        ${
          ready && stereo && stereo.stereo_pair_status !== "unpaired"
            ? customElements.get("sboom-stereo")
              ? html`<sboom-stereo
                  .hass=${this.hass}
                  .stereo=${stereo}
                  .devices=${this._devices}
                ></sboom-stereo>`
              : html`<div class="error" role="status">
                  ${this._selectedTarget?.label || this._deviceName}
                  ${stereo.stereo_playback_block_reason || ""}
                </div>`
            : nothing
        }

        <!-- browse: collapsible фрост-панель под immersive-картой -->
        <div
          id="catalogue"
          class="browse-panel ${this._pairId ? "pair" : ""} ${this._browseOpen && ready ? "open" : ""}"
        >
          <div
            class="browse-inner"
            role="region"
            aria-label="Поиск, очередь и история"
            tabindex="-1"
          >
            ${
              this._browseOpen && ready
                ? html`<sboom-browse
                    .pairId=${this._pairId}
                    .stereo=${stereo}
                    .hass=${this.hass}
                    .entryId=${this._entryId}
                    .currentTrackId=${this._state?.track?.track_id}
                    .historyTrackKey=${
                      this._state?.track
                        ? JSON.stringify([
                            this._state.track.track_id,
                            this._state.track.media_source,
                            this._state.track.title,
                            this._state.track.artists,
                            this._state.track.playing,
                          ])
                        : ""
                    }
                  ></sboom-browse>`
                : nothing
            }
          </div>
        </div>

        <!-- эквалайзер/настройки колонки (сам скрывается, если их нет) -->
        ${
          ready && this._entryId && this._showEqualizer
            ? html`<sboom-equalizer
                .hass=${this.hass}
                .serial=${this._serial}
              ></sboom-equalizer>`
            : nothing
        }

        <sboom-toast></sboom-toast>
      </div>
    `;
  }
}

customElements.define("sboom-card", SboomCard);

// каталог карточек HA (кнопка «+ Добавить карточку»)
window.customCards = window.customCards || [];
window.customCards.push({
  type: "sboom-card",
  name: "SBoom Card",
  description:
    "Плеер SberBoom: now-playing, транспорт и drill-down каталог Звука. Требует интеграцию sboom_ha.",
  preview: true,
  documentationURL: "https://github.com/dzerik/ha-sboom-card",
});

// eslint-disable-next-line no-console
console.info(
  `%c SBOOM-CARD %c v${CARD_VERSION} `,
  "background:#7c5cff;color:#fff;border-radius:3px 0 0 3px;padding:2px 6px",
  "background:#1c1f26;color:#e8eaed;border-radius:0 3px 3px 0;padding:2px 6px",
);
