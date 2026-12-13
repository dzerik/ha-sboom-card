# SBoom Card

[![Validate](https://github.com/dzerik/ha-sboom-card/actions/workflows/validate.yml/badge.svg)](https://github.com/dzerik/ha-sboom-card/actions/workflows/validate.yml)
[![HACS Custom](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://hacs.xyz)
[![GitHub Release](https://img.shields.io/github/v/release/dzerik/ha-sboom-card)](https://github.com/dzerik/ha-sboom-card/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Компактная **Lovelace-карточка** плеера [SberBoom](https://github.com/dzerik/sboom_ha)
для дашбордов Home Assistant: now-playing (обложка, метаданные, скраббер),
транспорт и раскрываемый drill-down каталог Звука (поиск → артист → альбом →
трек). No-build, на Lit.

> **Требуется интеграция [`sboom_ha`](https://github.com/dzerik/sboom_ha).**
> Карточка не дублирует код — она **переиспользует** её WebSocket-API и Lit-
> компоненты (наследует общий `SboomFeedBase`, импортирует модули из статики,
> которую раздаёт сама интеграция по `/sboom_panel/…`). Без установленной
> `sboom_ha` карточка работать не будет.
>
> Для отдельных колонок достаточно SBoom 0.41.0.
> Для полного управления стереопарой нужен [SBoom 0.42.0](https://github.com/dzerik/sboom_ha/releases/tag/v0.42.0)
> или новее.

## Установка

### HACS (рекомендуется)
1. HACS → Frontend → ⋮ → Custom repositories → добавить
   `https://github.com/dzerik/ha-sboom-card`, категория **Lovelace**.
2. Установить «SBoom Card». Ресурс зарегистрируется автоматически.

### Вручную
1. Скопировать `sboom-card.js` (один файл — GUI-редактор инлайн) в
   `config/www/sboom-card/`.
2. Settings → Dashboards → ⋮ → Resources → Add:
   URL `/local/sboom-card/sboom-card.js`, тип **JavaScript Module**.

## Использование

«+ Добавить карточку» → **SBoom Card** (есть превью и GUI-редактор), либо YAML:

```yaml
type: custom:sboom-card
entry_id: <config_entry колонки>   # опционально для физической колонки
mode: compact                       # compact | full (full = сразу с каталогом)
show_browse: false                  # начать со свёрнутым каталогом
```

| Опция | Тип | По умолчанию | Описание |
|---|---|---|---|
| `entry_id` | string | автовыбор | Физическая колонка. Выберите её в редакторе. |
| `pair_id` | string | автовыбор | Подтверждённая стереопара. Используйте только одно из полей `entry_id` и `pair_id`. |
| `mode` | `compact`/`full` | `compact` | `full` раскрывает каталог сразу. |
| `show_browse` | bool | Включено для пары или `full` | Открывать поиск, очередь и историю сразу. Явное значение важнее режима. |
| `show_equalizer` | bool | `true` | Блок эквалайзера/настроек колонки (нужна интеграция `sberhome`; сам скрывается, если эквалайзера нет). |

## Стереопара в Lovelace

Панель SBoom доступна в боковом меню Home Assistant. Карточку вы добавляете на
свой дашборд отдельно. Обе используют список устройств интеграции SBoom.
Для работы с парой сначала обновите интеграцию до версии с поддержкой
`pair_id` и перезагрузите страницу. Подключите обе колонки к SBoom.

1. В редакторе карточки откройте «Колонка или стереопара».
2. Выберите строку «Стереопара» и сверьте названия левого и правого каналов.
3. Сохраните карточку. Для копирования `pair_id` откройте редактор кода.
   Значение ниже приведено для примера.

```yaml
type: custom:sboom-card
pair_id: "504644658c6af35ed0548beb"
mode: compact
```

Без заданных идентификаторов карточка выберет пару, если обе доступные
колонки входят в одну пару. В остальных случаях она выберет первую колонку.
В меню плеера можно временно сменить выбор. Несколько карточек независимы.

### Выбор музыки на дашборде

У стереопары каталог открыт сразу. Нажмите **Музыка** вверху карточки,
чтобы перейти к поиску, очереди и истории. Стрелка рядом сворачивает и
раскрывает каталог. Чтобы начинать со свёрнутым каталогом, снимите флажок
«Сразу открывать поиск, очередь и историю» или задайте `show_browse: false`.

С **SBoom 0.42.0-beta.9** и новее громкость регулируется одним ползунком.
Если обе колонки играют один трек и определена ведущая, выберите другой
в поиске, очереди или истории. Он запустится без предварительной паузы.
В карточке пары доступны предыдущий и следующий треки, перемотка, повтор,
перемешивание, скорость, оценки, отключение звука и поиск пульта.
Для Bluetooth раскройте нужный канал под обложкой. Для общего эквалайзера
подключите пару в SberHome 6.7.1 или новее и установите SBoom 0.42.0
или новее. Откройте **Звук стереопары** прямо в карточке. Параметр
`show_equalizer: false` скрывает этот блок. «Прослушанные» берутся у колонки,
от которой получен текущий трек.

При блокировке запуска причина остаётся под обложкой
даже в режиме простоя. При исчезновении явно выбранной пары карточка ждёт
её возвращения. После замены одной из колонок выберите новую пару в редакторе.
Перед откатом на версию 0.2.0 сохраните в карточке физический `entry_id`.
На старом SBoom карточка обновляет состояние физической колонки раз в пять
секунд. Пока выбранная цель недоступна, управление отключено.

## Общие компоненты

```mermaid
flowchart LR
  Card["Карточка Lovelace и редактор"] --> Feed["SboomFeedBase"]
  Panel["Боковая панель SBoom"] --> Feed
  Card --> Controls["Общие Lit-компоненты"]
  Panel --> Controls
  Feed --> WS["WebSocket API SBoom"]
  Controls --> WS
```

## Разработка

Для навигации по общим компонентам в IDE подключите репозиторий интеграции как
симлинк `dev/` (в `.gitignore`), `jsconfig.json` резолвит `/sboom_panel/*` в него:

```bash
ln -s ../sboom_ha dev
npm ci
npm run check
npm run lint
npm test
```

Для совместного теста с реальными обработчиками новой панели укажите путь к
`www`. Тесты подставляют ответы WebSocket, подключение к колонкам не требуется.

```bash
SBOOM_WWW=dev/custom_components/sboom_ha/www npm test
```

Для проверки перехода с физической колонки на пару при старой версии SBoom
добавьте переменную `SBOOM_LEGACY_WWW` с путём к каталогу `www` этой версии.

Для дополнительной проверки на экранах 320 и 450 пикселей нужны Playwright
и Chromium. Тест использует локальные модули интеграции и имитирует HA.
Если Chromium уже установлен, задайте `CHROMIUM_PATH` вместо его установки.
Переменная `SBOOM_SCREENSHOTS` указывает каталог для снимков экрана.

```bash
npm install --no-save --package-lock=false playwright
npx playwright install chromium
SBOOM_WWW=dev/custom_components/sboom_ha/www npm run test:browser
```

## Лицензия

MIT

## Обсуждение и поддержка

Чат в Telegram: **[@ha_sber_chat](https://t.me/ha_sber_chat)** — общий чат по интеграциям
[ha-sberhome](https://github.com/dzerik/ha-sberhome),
[ha-sboom-card](https://github.com/dzerik/ha-sboom-card),
[holabrain-ha](https://github.com/dzerik/holabrain-ha) и
[sber-mqtt-bridge](https://github.com/dzerik/sber-mqtt-bridge).
Вопросы по установке и настройке, обсуждение новых устройств, ранние сборки.
Баг-репорты лучше заводить issue'ами в соответствующем репозитории.
