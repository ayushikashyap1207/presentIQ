#!/bin/sh
set -e

API_URL="${VITE_API_URL:-http://localhost:8000}"
mkdir -p /app/dist/client
node -e '
const fs = require("fs");
const url = process.argv[1];
fs.writeFileSync("/app/dist/client/config.js", "window.__PRESENTIQ_CONFIG__ = " + JSON.stringify({ apiUrl: url }) + ";\n");
' "$API_URL"

exec "$@"
