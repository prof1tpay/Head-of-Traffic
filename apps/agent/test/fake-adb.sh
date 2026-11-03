#!/usr/bin/env bash
# Фейковый adb для разработки и сквозных проверок без телефона и эмулятора.
# Список устройств — в файле $FAKE_ADB_DEVICES (строки "<serial>\t<state>"); пустой файл = кабель выдернут.
# Ответы dumpsys/df/getprop — из фикстур рядом; scrcpy-server заменяет fake-scrcpy.mjs.
# Все вызовы пишутся в $FAKE_ADB_LOG (если задан). Ничего не исполняет на настоящем устройстве.
here="$(cd "$(dirname "$0")" && pwd)"
dir="$here/fixtures"
state="${FAKE_ADB_STATE:-${TMPDIR:-/tmp}/fake-adb-state}"
mkdir -p "$state"
[ -n "${FAKE_ADB_LOG:-}" ] && echo "$*" >> "$FAKE_ADB_LOG"
if [ "$1" = "devices" ]; then
  echo "List of devices attached"
  cat "${FAKE_ADB_DEVICES:?}" 2>/dev/null
  exit 0
fi
[ "$1" = "-s" ] && shift 2
case "$1" in
  push) echo "1 file pushed"; exit 0 ;;
  forward)
    if [ "$2" = "--remove" ]; then exit 0; fi
    port="${2#tcp:}"; name="${3#localabstract:}"
    echo "$port" > "$state/$name.port"; exit 0 ;;
  reconnect|reboot) exit 0 ;;
  install)
    shift; [ "$1" = "-r" ] && shift
    [ -f "$1" ] && echo "Performing Streamed Install" && echo "Success" && exit 0
    echo "adb: failed to stat $1"; exit 1 ;;
  shell) shift ;;
esac
cmd="$*"
case "$cmd" in
  "dumpsys battery") cat "$dir/battery.txt" ;;
  "dumpsys thermalservice") cat "$dir/thermal.txt" ;;
  "dumpsys connectivity") cat "$dir/connectivity.txt" ;;
  "cat /proc/meminfo") cat "$dir/meminfo.txt" ;;
  "df -k /data") cat "$dir/df.txt" ;;
  "getprop") cat "$dir/getprop.txt" ;;
  "wm size") echo "Physical size: ${FAKE_ADB_WM_SIZE:-1080x1920}" ;;
  CLASSPATH=*app_process*)
    scid="$(echo "$cmd" | sed -n 's/.*scid=\([0-9a-f]*\).*/\1/p')"
    exec node "$here/fake-scrcpy.mjs" "$(cat "$state/scrcpy_$scid.port")" ;;
  "input "*) exit 0 ;;
  "am force-stop "*) exit 0 ;;
  "monkey "*) echo "Events injected: 1" ;;
  "am start "*) echo "Starting: Intent { act=android.intent.action.VIEW }" ;;
  "pm clear "*) echo "Success" ;;
  *) echo "fake-adb: unsupported: $cmd" >&2; exit 1 ;;
esac
