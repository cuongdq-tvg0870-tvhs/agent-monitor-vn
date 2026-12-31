#!/bin/bash
# Chay Agent Monitor trong hop cat (macOS): khong tu cai hook, khong internet, chi ghi vao data-thu/
cd "$(dirname "$0")/.." || exit 1
ROOT="$(pwd -P)"
loi() { echo "LOI: $*" >&2; exit 1; }

command -v node >/dev/null || loi "chua co Node (can >=22.22)"
command -v sandbox-exec >/dev/null || loi "che do an toan chi chay tren macOS (thieu sandbox-exec). Dung: npm start"
[ -d node_modules/express ] && [ -d node_modules/better-sqlite3/build ] || loi "chua cai thu vien. Chay: npm run setup"
[ -f client/dist/index.html ] || loi "chua build giao dien. Chay: npm run setup (hoac npm run build)"

MIN="${DIA_TOI_THIEU_GB:-10}"
case "$MIN" in ''|*[!0-9]*) loi "DIA_TOI_THIEU_GB phai la so nguyen, dang la '$MIN'";; esac

D="$ROOT/data-thu"
mkdir -p "$D/tmp" local/home/projects || loi "khong tao duoc thu muc du lieu"
con_trong() { df -g "$D" | awk 'NR==2{print $4}'; }
[ "$(con_trong)" -lt "$MIN" ] && loi "o dia chi con $(con_trong)GB, can it nhat ${MIN}GB (chinh bang DIA_TOI_THIEU_GB)"

export CCAM_NO_AUTO_HOOKS=1 CCAM_AUTO_HOOKS=0 DASHBOARD_UPDATE_CHECK=0 DASHBOARD_DISABLE_CODEX_PLUGIN_CLI=1
export DASHBOARD_HOST=127.0.0.1 DASHBOARD_PORT="${DASHBOARD_PORT:-4820}" DASHBOARD_DATA_DIR="$D" TMPDIR="$D/tmp" NODE_ENV=production
export CLAUDE_HOME="$ROOT/local/home"
if [ "${DIEN_THOAI:-}" = 1 ]; then
  export DASHBOARD_PHONE_PORT="${DASHBOARD_PHONE_PORT:-4821}"
  [ -n "${DASHBOARD_PHONE_URL:-}" ] || DASHBOARD_PHONE_URL="$(bash local/dien-thoai.sh dia-chi)" ||
    echo "CHU Y: khong lay duoc dia chi Tailscale, chua tao duoc ma ghep" >&2
  export DASHBOARD_PHONE_URL
fi
node local/lien-ket.mjs || exit 1
node local/lien-ket.mjs $$ >/dev/null &
( while kill -0 $$ 2>/dev/null; do
    F=$(con_trong)
    [ "$F" -lt "$MIN" ] && { echo "DUNG: o dia chi con ${F}GB"; kill $$; break; }; sleep 5; done ) &
exec nice -n 15 sandbox-exec -D DATA="$D" -D SSH="$HOME/.ssh" -D GH="$HOME/.config/gh" \
  -D CJSON="$HOME/.claude.json" -D STASH="$HOME/.claude/mcp-stash.json" -f local/hop-cat.sb \
  node --experimental-sqlite server/index.js
