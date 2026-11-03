#!/usr/bin/env bash
# Создаёт .env с новыми секретами, если его ещё нет. Существующий .env не трогает.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f .env ]; then echo ".env уже есть — не трогаю"; exit 0; fi
cp .env.example .env
token=$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')
mk=$(node -e 'console.log(require("crypto").randomBytes(32).toString("base64"))')
keys=$(node -e 'const {generateKeyPairSync}=require("crypto");const k=generateKeyPairSync("ed25519");console.log(k.privateKey.export({format:"der",type:"pkcs8"}).toString("base64")+" "+k.publicKey.export({format:"der",type:"spki"}).toString("base64"))')
priv=${keys% *}; pub=${keys#* }
sed -i.bak -e "s|^AGENT_TOKEN=.*|AGENT_TOKEN=$token|" -e "s|^GATE_PRIVATE_KEY=.*|GATE_PRIVATE_KEY=$priv|" -e "s|^GATE_PUBLIC_KEY=.*|GATE_PUBLIC_KEY=$pub|" -e "s|^MASTER_KEY=.*|MASTER_KEY=$mk|" .env
rm -f .env.bak
chmod 600 .env
echo ".env создан (права 600)"
