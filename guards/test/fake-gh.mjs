// Minimal fake of the gh CLI for tests. State lives in the JSON file named by HK_FAKE_GH_STATE.
import fs from 'node:fs';
const f = process.env.HK_FAKE_GH_STATE;
const s = JSON.parse(fs.readFileSync(f, 'utf8'));
const a = process.argv.slice(2);
const opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
const out = x => { process.stdout.write(JSON.stringify(x)); process.exit(0); };
const [g, c] = a;
if (g === 'auth' && c === 'status') { process.exit(s.authOk === false ? 1 : 0); }
if (g === 'issue' && c === 'list') {
  let l = s.issues.filter(i => i.state === (opt('--state') || 'open').toUpperCase());
  if (opt('--label')) l = l.filter(i => i.labels.includes(opt('--label')));
  out(l.map(i => ({ ...i, labels: i.labels.map(name => ({ name })) })));
}
if (g === 'issue' && c === 'view') { const i = s.issues.find(x => x.number === +a[2]); out({ ...i, labels: i.labels.map(name => ({ name })) }); }
if (g === 'issue' && c === 'edit') { const i = s.issues.find(x => x.number === +a[2]); const l = opt('--add-label'); if (l && !i.labels.includes(l)) i.labels.push(l); fs.writeFileSync(f, JSON.stringify(s)); process.exit(0); }
if (g === 'issue' && c === 'comment') { (s.comments ||= []).push({ issue: +a[2], body: opt('--body') }); fs.writeFileSync(f, JSON.stringify(s)); process.exit(0); }
if (g === 'pr' && c === 'list') out(s.prs.filter(p => p.state === opt('--state').toUpperCase()));
process.stderr.write('fake gh: unsupported ' + a.join(' ')); process.exit(1);
