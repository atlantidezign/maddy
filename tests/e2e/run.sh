#!/usr/bin/env bash
# End-to-end test in the REAL Tauri app (WebKitGTK on Linux; run under xvfb-run when headless).
#   tests/e2e/run.sh            -> builds (debug, e2e feature) and runs the scenario
# Output: tests/e2e/out/report.json, exit code 1 if any check failed.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/tests/e2e/out"
rm -rf "$OUT"; mkdir -p "$OUT"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
cp -r "$ROOT/tests/fixture" "$WORK/fixture"
cd "$ROOT"
if [ -z "${SKIP_BUILD:-}" ]; then
  VITE_E2E=1 npm run build >/dev/null
  cargo build --manifest-path src-tauri/Cargo.toml --features e2e,custom-protocol
fi
BIN="$ROOT/src-tauri/target/debug/maddy"
# The scenario needs the absolute path of the never-referenced image.
sed "s#window.__E2E_SECRET__#'$WORK/fixture/secret.png'#g" "$ROOT/tests/e2e/scenario.js" > "$WORK/scenario.js"
export MADDY_E2E_SCRIPT="$WORK/scenario.js" MADDY_E2E_OUT="$OUT/report.json" MADDY_DATA_DIR="$WORK/data"
RUN=("$BIN" "$WORK/fixture/project/README.md" "$WORK/fixture/project/chapters/chapter.md")
if [ -z "${DISPLAY:-}" ]; then xvfb-run -a -s "-screen 0 1280x900x24" timeout 120 "${RUN[@]}" || true; else timeout 120 "${RUN[@]}" || true; fi
node -e '
const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));
let bad=0; for(const c of r.checks){ console.log((c.ok?"PASS":"FAIL")+"  "+c.name); if(!c.ok){bad++; console.log("      "+JSON.stringify(c.detail).slice(0,400))} }
for(const e of r.errors){console.log("ERROR "+e); bad++}
if(bad) console.log("DOM: "+(r.dom||"").slice(0,600));
require("fs").writeFileSync(process.argv[1].replace("report.json","export.pdf"),Buffer.from(r.pdfBase64||"","base64"));
require("fs").writeFileSync(process.argv[1].replace("report.json","export.png"),Buffer.from(r.pngBase64||"","base64"));
console.log(`\n${r.checks.length-bad} / ${r.checks.length} checks passed`); process.exit(bad?1:0)' "$OUT/report.json"
