#!/usr/bin/env bash
# Builds the Maddy installers for this platform, then opens the folder that contains them.
cd "$(dirname "$0")" || exit 1
if ! npm run tauri build; then
  echo; echo "BUILD FAILED: see the messages above."; exit 1
fi
OUT="$PWD/src-tauri/target/release/bundle"
echo; echo "Done: src-tauri/target/release/bundle"
if [ "$(uname)" = "Darwin" ]; then open "$OUT"
elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$OUT" >/dev/null 2>&1 &
fi
