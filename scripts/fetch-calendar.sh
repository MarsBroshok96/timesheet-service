#!/usr/bin/env bash
# Загрузка производственного календаря РФ (данные-справочник для сида).
#
# Источник: isdayoff.ru — открытый API производственного календаря РФ.
# URL: https://isdayoff.ru/api/getdata?year=<ГОД>&pre=1
#   параметры: year — год; pre=1 — включить пометку сокращённых дней.
#   Ответ — строка цифр по одной на день года (с 1 января):
#     0 — рабочий день, 1 — выходной или праздничный, 2 — сокращённый (предпраздничный).
#   Запрос идёт через HTTP-прокси из переменных окружения https_proxy/HTTPS_PROXY.
# Дата загрузки: 14.12.2026. Годы: 2025–2027.
# Выход: prisma/data/calendar-ru-2025-2027.json (массив {"year", "days"}).
#
# Повторный запуск перезапишет файл данных; изменения фиксируются коммитом.

set -euo pipefail

cd "$(dirname "$0")/.."
OUT="prisma/data/calendar-ru-2025-2027.json"
mkdir -p prisma/data

echo "[" > "$OUT.tmp"
sep=""
for year in 2025 2026 2027; do
  data="$(curl -fsS --max-time 30 "https://isdayoff.ru/api/getdata?year=${year}&pre=1")"
  len="${#data}"
  if [ "$len" -ne 365 ] && [ "$len" -ne 366 ]; then
    echo "isdayoff.ru: неожиданная длина ответа за ${year}: ${len}" >&2
    exit 1
  fi
  printf '%s{"year": %s, "days": "%s"}\n' "$sep" "$year" "$data" >> "$OUT.tmp"
  sep=","
done
echo "]" >> "$OUT.tmp"
mv "$OUT.tmp" "$OUT"
echo "Сохранено: $OUT"