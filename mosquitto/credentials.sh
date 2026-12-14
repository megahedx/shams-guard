#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")"
set -C
for name in ZA_DEV_PASSWORD ZB_GW_PASSWORD ZC_LNS_PASSWORD EDGE_NODERED_PASSWORD DASH_RO_PASSWORD TWIN_PASSWORD ADMIN_PASSWORD REVOCATION_TOKEN LNS_TOKEN; do
  echo "$name=$(openssl rand -hex 32)"
done > .env
