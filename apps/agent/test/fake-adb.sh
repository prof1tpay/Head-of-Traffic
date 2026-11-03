#!/usr/bin/env bash
# Фейковый adb для разработки и сквозных проверок без телефона и эмулятора.
# Список устройств — в файле $FAKE_ADB_DEVICES (строки "<serial>\t<state>"); пустой файл = кабель выдернут.
# Ответы dumpsys/df/getprop — из фикстур рядом. Только чтение, ничего не исполняет.
dir="$(cd "$(dirname "$0")" && pwd)/fixtures"
if [ "$1" = "devices" ]; then
  echo "List of devices attached"
  cat "${FAKE_ADB_DEVICES:?}" 2>/dev/null
  exit 0
fi
[ "$1" = "-s" ] && shift 2
[ "$1" = "shell" ] && shift
case "$*" in
  "dumpsys battery") cat "$dir/battery.txt" ;;
  "dumpsys thermalservice") cat "$dir/thermal.txt" ;;
  "dumpsys connectivity") cat "$dir/connectivity.txt" ;;
  "cat /proc/meminfo") cat "$dir/meminfo.txt" ;;
  "df -k /data") cat "$dir/df.txt" ;;
  "getprop") cat "$dir/getprop.txt" ;;
  *) echo "fake-adb: unsupported: $*" >&2; exit 1 ;;
esac
