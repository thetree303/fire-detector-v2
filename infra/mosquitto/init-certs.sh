#!/usr/bin/env bash
set -euo pipefail

# Sinh CA noi bo, chung thu broker (co SAN IP + DNS) va chung thu rieng cho tung thiet bi ESP32 (mTLS)
# Cach dung: ./infra/mosquitto/init-certs.sh [LAN_IP] [DEVICE_ID]
# Vi du:     ./infra/mosquitto/init-certs.sh 192.168.1.15 dk-01

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CERT_DIR="${SCRIPT_DIR}/certs"
SERVER_IP="${1:-192.168.1.100}"
DEVICE_ID="${2:-dk-01}"

mkdir -p "${CERT_DIR}"

# 1. Tao CA noi bo (neu chua co)
if [ ! -f "${CERT_DIR}/ca.key" ] || [ ! -f "${CERT_DIR}/ca.crt" ]; then
  openssl genrsa -out "${CERT_DIR}/ca.key" 4096
  openssl req -new -x509 -days 3650 -key "${CERT_DIR}/ca.key" -out "${CERT_DIR}/ca.crt" \
    -subj "/C=VN/O=FireDetector-IoT/CN=FireDetector Internal CA"
  echo "[OK] Created internal CA: ${CERT_DIR}/ca.crt"
fi

# 2. Tao chung thu cho Mosquitto broker (bat buoc khai bao SAN gom IP LAN va DNS)
openssl genrsa -out "${CERT_DIR}/server.key" 2048
openssl req -new -key "${CERT_DIR}/server.key" -out "${CERT_DIR}/server.csr" \
  -subj "/C=VN/O=FireDetector-IoT/CN=${SERVER_IP}"

cat > "${CERT_DIR}/server.ext" <<EOF
subjectAltName   = DNS:localhost, DNS:fire-mosquitto, DNS:${SERVER_IP}, IP:127.0.0.1, IP:${SERVER_IP}
extendedKeyUsage = serverAuth
EOF

openssl x509 -req -in "${CERT_DIR}/server.csr" \
  -CA "${CERT_DIR}/ca.crt" -CAkey "${CERT_DIR}/ca.key" -CAcreateserial \
  -out "${CERT_DIR}/server.crt" -days 825 -sha256 -extfile "${CERT_DIR}/server.ext"

# 3. Tao chung thu rieng cho thiet bi ESP32 (CN = DEVICE_ID de khop voi Mosquitto ACL fire/%u/...)
openssl genrsa -out "${CERT_DIR}/${DEVICE_ID}.key" 2048
openssl req -new -key "${CERT_DIR}/${DEVICE_ID}.key" -out "${CERT_DIR}/${DEVICE_ID}.csr" \
  -subj "/C=VN/O=FireDetector-IoT/CN=${DEVICE_ID}"

echo "extendedKeyUsage = clientAuth" > "${CERT_DIR}/device.ext"

openssl x509 -req -in "${CERT_DIR}/${DEVICE_ID}.csr" \
  -CA "${CERT_DIR}/ca.crt" -CAkey "${CERT_DIR}/ca.key" -CAcreateserial \
  -out "${CERT_DIR}/${DEVICE_ID}.crt" -days 825 -sha256 -extfile "${CERT_DIR}/device.ext"

# Don file tam & dat quyen doc cho container Mosquitto
rm -f "${CERT_DIR}/server.csr" "${CERT_DIR}/server.ext" \
      "${CERT_DIR}/${DEVICE_ID}.csr" "${CERT_DIR}/device.ext"
chmod 644 "${CERT_DIR}/ca.crt" "${CERT_DIR}/server.crt" "${CERT_DIR}/${DEVICE_ID}.crt"
chmod 644 "${CERT_DIR}/server.key" "${CERT_DIR}/${DEVICE_ID}.key"
chmod 600 "${CERT_DIR}/ca.key"

openssl verify -CAfile "${CERT_DIR}/ca.crt" "${CERT_DIR}/server.crt" "${CERT_DIR}/${DEVICE_ID}.crt"
echo "[OK] Generated mTLS certificates in ${CERT_DIR} (Broker IP=${SERVER_IP}, Device CN=${DEVICE_ID})"
