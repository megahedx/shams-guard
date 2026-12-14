#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")"
out=${1:-certs}
mkdir -p "$out"
cd "$out"
if [ -f ca.key ] || [ -f server.key ]; then
  echo 'Existing key material. Choose an empty output directory.' >&2
  exit 1
fi
openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -subj '/CN=SHAMS Local CA' -keyout ca.key -out ca.crt
openssl req -newkey rsa:2048 -nodes -subj '/CN=mosquitto' -keyout server.key -out server.csr
printf '%s\n' 'subjectAltName=DNS:localhost,DNS:mosquitto,IP:127.0.0.1' 'extendedKeyUsage=serverAuth' 'basicConstraints=CA:FALSE' > server.ext
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out server.crt -days 365 -extfile server.ext
chmod 644 ca.crt server.crt
openssl verify -CAfile ca.crt server.crt
