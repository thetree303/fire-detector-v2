#!/usr/bin/env bash
set -euo pipefail

# Generates Mosquitto password_file for backend + default ESP32 controller (dk-01).
# Usage: ./infra/mosquitto/init-passwords.sh [backend_pass] [dk01_pass]
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PW_FILE="${SCRIPT_DIR}/config/password_file"

BACKEND_PASS="${1:-backend_mqtt_pass}"
DK01_PASS="${2:-dk01_mqtt_pass}"

if command -v mosquitto_passwd >/dev/null 2>&1; then
  mosquitto_passwd -c -b "${PW_FILE}" backend "${BACKEND_PASS}"
  mosquitto_passwd -b "${PW_FILE}" dk-01 "${DK01_PASS}"
else
  docker run --rm -v "${SCRIPT_DIR}/config:/mosquitto/config" eclipse-mosquitto:2 \
    sh -c "mosquitto_passwd -c -b /mosquitto/config/password_file backend '${BACKEND_PASS}' && mosquitto_passwd -b /mosquitto/config/password_file dk-01 '${DK01_PASS}'"
fi

chmod 600 "${PW_FILE}" || true
echo "[OK] Generated ${PW_FILE} for users: backend, dk-01"
