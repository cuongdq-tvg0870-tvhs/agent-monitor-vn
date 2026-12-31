/**
 * @file The page an unpaired device gets on the phone port. Self-contained: the
 * real app stays behind the cookie, and nothing about this machine is shown.
 */

const crypto = require("node:crypto");

const TEXT = {
  vi: {
    title: "Ghép điện thoại",
    help: "Trên máy tính, mở Agent Monitor, bấm “Mở trên điện thoại” rồi nhập mã 8 ký tự.",
    label: "Mã ghép",
    submit: "Ghép máy này",
    wrong: "Mã sai hoặc đã hết hạn. Hãy tạo mã mới trên máy tính.",
    offline: "Không nối được tới máy tính. Kiểm tra mạng rồi thử lại.",
  },
  en: {
    title: "Pair this phone",
    help: "On your computer, open Agent Monitor, choose “Open on phone”, then enter the 8-character code.",
    label: "Pairing code",
    submit: "Pair this device",
    wrong: "That code is wrong or has expired. Create a new one on your computer.",
    offline: "Can’t reach your computer. Check the connection and try again.",
  },
  es: {
    title: "Vincular el teléfono",
    help: "En el ordenador, abre Agent Monitor, pulsa «Abrir en el teléfono» e introduce el código de 8 caracteres.",
    label: "Código",
    submit: "Vincular este dispositivo",
    wrong: "El código no es correcto o ha caducado. Crea otro en el ordenador.",
    offline: "No se puede conectar con el ordenador. Revisa la conexión e inténtalo de nuevo.",
  },
  ko: {
    title: "휴대폰 연결",
    help: "컴퓨터에서 Agent Monitor를 열고 ‘휴대폰에서 열기’를 누른 뒤 8자리 코드를 입력하세요.",
    label: "연결 코드",
    submit: "이 기기 연결",
    wrong: "코드가 틀렸거나 만료되었습니다. 컴퓨터에서 새 코드를 만드세요.",
    offline: "컴퓨터에 연결할 수 없습니다. 네트워크를 확인하고 다시 시도하세요.",
  },
  zh: {
    title: "配对手机",
    help: "在电脑上打开 Agent Monitor,点击“在手机上打开”,然后输入 8 位代码。",
    label: "配对码",
    submit: "配对此设备",
    wrong: "代码错误或已过期。请在电脑上生成新代码。",
    offline: "无法连接到电脑。请检查网络后重试。",
  },
};

const STYLE = `
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:flex;align-items:center;justify-content:center;
padding:calc(24px + env(safe-area-inset-top)) 24px calc(24px + env(safe-area-inset-bottom));
background:#0f1117;color:#e5e7eb;font:16px/1.5 -apple-system,system-ui,sans-serif}
main{width:100%;max-width:360px}
h1{margin:0 0 8px;font-size:22px;line-height:1.3}
p{margin:0 0 24px;color:#a5adba}
label{display:block;margin-bottom:8px;font-size:14px;color:#a5adba}
input{width:100%;height:56px;border:1px solid #3a4152;border-radius:12px;background:#181b24;color:#fff;
font:600 24px/1 ui-monospace,Menlo,monospace;letter-spacing:.12em;text-align:center;text-transform:uppercase}
button{width:100%;height:52px;margin-top:16px;border:0;border-radius:12px;background:#4f46e5;color:#fff;font:600 17px/1 inherit;font-family:inherit}
button:disabled{opacity:.55}
input:focus-visible,button:focus-visible{outline:2px solid #a5b4fc;outline-offset:2px}
#error{min-height:48px;margin:16px 0 0;color:#fca5a5}`;

const SCRIPT = `
const TEXT=${JSON.stringify(TEXT).replace(/</g, "\\u003c")};
const lang=(navigator.languages||[navigator.language]).map(l=>l.slice(0,2)).find(l=>Object.hasOwn(TEXT,l))||"en";
const t=TEXT[lang],$=id=>document.getElementById(id);
document.documentElement.lang=lang;document.title=t.title;
for(const k of ["title","help","label","submit"])$(k).textContent=t[k];
const code=new URLSearchParams(location.hash.slice(1)).get("pair");
history.replaceState(null,"",location.pathname);
if(code)$("code").value=code.slice(0,4)+"-"+code.slice(4,8);
$("form").addEventListener("submit",async e=>{
  e.preventDefault();$("submit").disabled=true;$("error").textContent="";
  try{
    const r=await fetch("/api/phone/pair",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:$("code").value})});
    if(r.ok){location.replace("/projects");return}
    $("error").textContent=r.status===401?t.wrong:t.offline;
  }catch{$("error").textContent=t.offline}
  $("submit").disabled=false;
});`;

const sha = (text) => `'sha256-${crypto.createHash("sha256").update(text).digest("base64")}'`;

const HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#0f1117">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Monitor">
<link rel="manifest" href="/manifest.json"><link rel="apple-touch-icon" href="/icons/icon-180.png">
<title>Agent Monitor</title><style>${STYLE}</style></head>
<body><main><h1 id="title"></h1><p id="help"></p>
<form id="form"><label id="label" for="code"></label>
<input id="code" required maxlength="9" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false">
<button id="submit"></button><p id="error" role="alert"></p></form></main>
<script>${SCRIPT}</script></body></html>`;

const CSP =
  `default-src 'none'; script-src ${sha(SCRIPT)}; style-src ${sha(STYLE)}; connect-src 'self'; ` +
  "img-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const pairingPage = () => ({ html: HTML, csp: CSP });

module.exports = { pairingPage };
