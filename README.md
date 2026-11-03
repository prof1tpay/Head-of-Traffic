# Phone Farm OS

Control Center для фермы Android-телефонов: реестр, телеметрия, экран и управление через ADB, агент-советник «Шеф».
Проект спроектирован в Product Blueprint v1 (согласован 03.11.2026). Готовы вехи **M0 (каркас)** и **M1 (вход, роли, аудит, Gate)**.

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
| `apps/api` | Fastify API: вход (пароль + TOTP, блокировка после 5 ошибок), роли Owner/Operator, Gate (заявка → апрув → подписанный конверт агенту), аудит, миграции |
| `apps/agent` | Device Agent: видит `adb devices`, шлёт heartbeat, принимает только подписанные Gate действия, сам считает лимиты |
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
