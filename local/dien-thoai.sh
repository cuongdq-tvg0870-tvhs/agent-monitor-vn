#!/bin/bash
# Mo cong dien thoai cua Agent Monitor cho cac may trong mang Tailscale cua ban: bat | tat | xem
# Chi dung "serve" (rieng trong mang). Khong bao gio "funnel" (cong khai ra internet).
CONG_NGOAI="${CONG_NGOAI:-8443}"
CONG_TRONG="${DASHBOARD_PHONE_PORT:-4821}"
DICH="http://127.0.0.1:$CONG_TRONG"
loi() { echo "LOI: $*" >&2; exit 1; }

TS="$(command -v tailscale || echo /Applications/Tailscale.app/Contents/MacOS/Tailscale)"
[ -x "$TS" ] || loi "chua cai Tailscale"
command -v node >/dev/null || loi "chua co Node"

# In mot dong: ten may, trang thai cong ngoai (trong|minh|cong-khai|khac <dich>)
doc() {
  "$TS" status --json 2>/dev/null > /dev/null || loi "Tailscale chua chay hoac chua dang nhap"
  { "$TS" status --json --peers=false; echo; echo "=====";  "$TS" serve status --json || echo loi; } | node -e '
    const [a, b] = require("fs").readFileSync(0, "utf8").split("=====");
    const name = (JSON.parse(a).Self?.DNSName || "").replace(/\.$/, "");
    const serve = JSON.parse(b.trim() || "{}") || {};
    const [port, target] = process.argv.slice(1);
    const at = `${name}:${port}`;
    const web = serve.Web?.[at]?.Handlers || {};
    const proxies = Object.entries(web).map(([p, h]) => `${p}=${h.Proxy || h.Path || "?"}`);
    const tcp = serve.TCP?.[port];
    const tam = Object.values(serve.Foreground || {}).find((f) => f.TCP?.[port]);
    const state = tam ? (tam.AllowFunnel?.[at] ? "cong-khai" : "khac lenh serve dang chay tien canh") : serve.AllowFunnel?.[at] ? "cong-khai"
      : !tcp && !proxies.length ? "trong"
      : proxies.length === 1 && proxies[0] === `/=${target}` ? "minh"
      : `khac ${proxies.join(",") || "tcp"}`;
    if (name) console.log(name, state);' "$CONG_NGOAI" "$DICH"
}

DONG="$(doc)"; [ -n "$DONG" ] || loi "khong doc duoc trang thai Tailscale"
TEN="${DONG%% *}"; TRANG_THAI="${DONG#* }"
DIA_CHI="https://$TEN:$CONG_NGOAI"

case "${1:-}" in
  dia-chi) echo "$DIA_CHI" ;;
  xem) echo "$DIA_CHI: $TRANG_THAI" ;;
  bat)
    MA="$(curl -s -o /dev/null -m 5 -w '%{http_code}' "$DICH/api/projects/tree")"
    [ "$MA" = 401 ] || loi "cong $CONG_TRONG khong tra 401 (nhan '$MA'). Chay truoc: DIEN_THOAI=1 npm run start:safe"
    case "$TRANG_THAI" in
      minh) echo "Da bat san." ;;
      trong) "$TS" serve --bg --https="$CONG_NGOAI" "$DICH" >/dev/null || loi "khong bat duoc" ;;
      cong-khai) loi "cong $CONG_NGOAI dang mo cong khai (funnel). Tat no truoc: tailscale funnel --https=$CONG_NGOAI off" ;;
      *) [ "${THAY:-}" = 1 ] || loi "cong $CONG_NGOAI dang dung cho: ${TRANG_THAI#khac }. Neu chac chan muon thay: THAY=1 bash local/dien-thoai.sh bat"
         "$TS" serve --https="$CONG_NGOAI" off >/dev/null; "$TS" serve --bg --https="$CONG_NGOAI" "$DICH" >/dev/null || loi "khong bat duoc" ;;
    esac
    echo "Dien thoai mo: $DIA_CHI" ;;
  tat)
    [ "$TRANG_THAI" = trong ] && { echo "Khong co gi de tat."; exit 0; }
    [ "$TRANG_THAI" = minh ] || loi "VAN DANG MO, khong phai do lenh nay bat ($TRANG_THAI). Xem: tailscale serve status"
    "$TS" serve --https="$CONG_NGOAI" off >/dev/null || loi "khong tat duoc"
    echo "Da tat." ;;
  *) echo "Dung: bash local/dien-thoai.sh bat|tat|xem"; exit 1 ;;
esac
