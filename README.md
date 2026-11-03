# Phone Farm OS

Control Center для фермы Android-телефонов: реестр, телеметрия, экран и управление через ADB, агент-советник «Шеф».
Проект спроектирован в Product Blueprint v1 (согласован 03.11.2026). Готовы вехи **M0 (каркас)**, **M1 (вход, роли, аудит, Gate)** и **M2 (реестр устройств и телеметрия)**.

## Установка на macOS

```bash
git clone <repo> && cd phone-farm-os
./scripts/install-macos.sh
```

Скрипт ставит node, pnpm, postgresql@16 и android-platform-tools через Homebrew, создаёт базу и `.env` с секретами,
собирает проект, спрашивает логин и пароль владельца и печатает ссылку для Google Authenticator, затем регистрирует сервисы в launchd. Они стартуют при входе в систему и перезапускаются при падении.
Интерфейс: http://127.0.0.1:7301. Логи: `~/Library/Logs/PhoneFarmOS`. Удалить сервисы: `./scripts/uninstall-macos.sh` (данные остаются).

Держите Mac на питании. С закрытой крышкой он засыпает, если не подключён внешний монитор.

## Что внутри

| Путь | Что |
|---|---|
| `packages/shared` | Белый список действий (shell нет), правила Policy Gate, подписи действий Ed25519 |
| `apps/api` | Fastify API: реестр устройств, группы, теги, телеметрия, лента событий; вход (пароль + TOTP, блокировка после 5 ошибок), роли Owner/Operator, Gate (заявка → апрув → подписанный конверт агенту), аудит, миграции |
| `apps/agent` | Device Agent: видит `adb devices`, собирает телеметрию (батарея, температура, сеть — 30 с; память, диск — 5 мин), шлёт heartbeat раз в 15 с, принимает только подписанные Gate действия |
| `apps/web` | Оболочка интерфейса с дизайн-токенами (тёмная и светлая темы) |
| `db/migrations` | SQL-миграции. Журнал событий только на добавление; удалять может лишь ретенция (30 дней, аудит — 1 год) |
| `deploy/macos`, `scripts` | launchd, установка, секреты |

## Разработка

```bash
pnpm install
pnpm --filter @pfo/shared build
pnpm typecheck
TEST_DATABASE_URL=postgres://pfo:pfo@127.0.0.1:5432/pfo_test pnpm test
pnpm dev
```

Без телефона разработка идёт на Android Emulator: он виден в `adb devices` как обычное устройство.

## Реестр устройств (M2)

Жизненный цикл: новый телефон появляется как `unauthorized` (подтвердите отладку по USB) или `pending_enroll` («ожидает добавления»).
Добавляет человек: имя, хотя бы одна группа, теги. Дальше состояние ведёт код, без AI:
`online` ↔ `degraded` (перегрев ≥ 45 °C, память < 200 МБ, диск < 500 МБ, нет сети; выход с запасом), `offline` (пропал из adb, adb не отвечает
или агент хоста молчит > 45 с). `maintenance`, `incident` и `retired` меняет только человек; вывод из эксплуатации и удаление групп — только Owner.

Старые цифры не выдаются за текущие: значение старше 90 с (быстрые метрики) или 15 мин (память, диск) возвращается как `null`,
у отключённого устройства «текущих» цифр нет. Неудачный опрос — `ok: false`, а не ноль и не прошлое значение.

| Запрос | Что |
|---|---|
| `GET /v1/devices?state=&tag=&group=&retired=1` | список с текущей телеметрией |
| `GET /v1/devices/:id`, `GET /v1/devices/:id/telemetry?hours=24` | карточка, история для графиков (≤ 500 точек) |
| `POST /v1/devices/:id/enroll` `{name, groupIds, tags}` | добавить в реестр |
| `POST /v1/devices/:id` `{name?, tags?, groupIds?}` | изменить |
| `POST /v1/devices/:id/transition` `{to: maintenance\|in_service\|resolve\|retire}` | ручной перевод состояния |
| `GET/POST /v1/groups`, `POST /v1/groups/:id`, `POST /v1/groups/:id/delete` | группы |
| `GET /v1/hosts`, `GET /v1/events?type=device.&device=<id>` | хосты, лента событий |

Телеметрия хранится по дням (партиции), через 30 дней сворачивается в часовые агрегаты.

Без телефона и эмулятора агент можно запустить с фейковым adb:
`ADB_PATH=apps/agent/test/fake-adb.sh FAKE_ADB_DEVICES=/tmp/devices.txt` (строки `serial<TAB>device`; пустой файл = кабель выдернут).
