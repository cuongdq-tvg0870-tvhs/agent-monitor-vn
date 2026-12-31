// Lien ket cung cac file phien sua trong N ngay vao local/home/projects (khong chep du lieu, khong sua ban goc).
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const DAYS = Number(process.env.SO_NGAY || 3), PARENT = Number(process.argv[2] || 0);
const SRC = path.join(os.homedir(), '.claude/projects');
const DST = path.join(import.meta.dirname, 'home/projects');
function walk(dir, out = []) {
  let es = []; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of es) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f, out); else if (e.isFile() && /\.jsonl?$/.test(f)) out.push(f); }
  return out;
}
export function sync() {
  const cut = Date.now() - DAYS * 864e5, keep = new Set(); let n = 0, loi = 0;
  for (const f of walk(SRC)) {
    try {
      const s = fs.statSync(f); if (s.mtimeMs < cut) continue;
      const d = path.join(DST, path.relative(SRC, f)); keep.add(d);
      let o = null; try { o = fs.statSync(d); } catch {}
      if (o && o.ino === s.ino) continue;
      fs.mkdirSync(path.dirname(d), { recursive: true });
      if (o) fs.unlinkSync(d); fs.linkSync(f, d); n++;
    } catch { loi++; }
  }
  for (const d of walk(DST)) if (!keep.has(d)) { try { fs.unlinkSync(d); } catch {} } // chi go lien ket, ban goc con nguyen
  return { moi: n, tong: keep.size, loi };
}
const t = Date.now(); const kq = sync(); console.log('lien ket', kq, Date.now() - t, 'ms');
if (kq.loi) console.warn('CANH BAO: ' + kq.loi + ' file khong lien ket duoc (thu muc ma nguon phai cung o dia voi ~/.claude).');
if (PARENT) setInterval(() => { try { process.kill(PARENT, 0); } catch { process.exit(0); } sync(); }, 10000);
