#!/usr/bin/env bash
# Starts Maddy in development mode (hot reload).
cd "$(dirname "$0")" || exit 1
npm run tauri dev || { echo; echo "Maddy dev ended with an error: see the messages above."; exit 1; }
