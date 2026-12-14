'use strict';

/** The one stylesheet for the guest page and the inbox, served at /assets/app.css. */
const CSS = `
:root {
  --bg: #0F1612; --panel: #1A1E1C; --line: rgba(255,255,255,0.10); --text: #E3DDD3; --muted: #A3ADAB;
  --accent: #B87D4B; --teal: #6FC1AE; --warn: #E0B35A; --bad: #E07A6A; --good: #7FC48A;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }
a { color: var(--teal); }
a:focus-visible, button:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.wrap { max-width: 860px; margin: 0 auto; padding: 20px 16px 48px; }
header.top { border-bottom: 1px solid var(--line); background: #0B110E; }
header.top .wrap { display: flex; flex-wrap: wrap; gap: 8px 20px; align-items: center; padding-top: 14px; padding-bottom: 14px; }
.brand { color: var(--accent); font-weight: 700; letter-spacing: .16em; text-transform: uppercase; font-size: 13px; text-decoration: none; }
nav.main { display: flex; flex-wrap: wrap; gap: 4px 16px; align-items: center; font-size: 15px; }
nav.main a { color: var(--text); text-decoration: none; padding: 4px 0; border-bottom: 2px solid transparent; }
nav.main a[aria-current="page"] { border-bottom-color: var(--accent); }
nav.main form { margin: 0; }
h1 { font-size: 26px; line-height: 1.25; margin: 8px 0 16px; }
h2 { font-size: 19px; margin: 32px 0 10px; }
h3 { font-size: 16px; margin: 20px 0 8px; }
p { margin: 0 0 12px; }
.muted { color: var(--muted); }
.small { font-size: 14px; }
.panel { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 16px 18px; margin: 12px 0; }
.panel > h1:first-child, .panel > h2:first-child { margin-top: 0; }
.panel > :last-child { margin-bottom: 0; }
.notice { border-left: 4px solid var(--teal); }
.notice.warn { border-left-color: var(--warn); }
.notice.bad { border-left-color: var(--bad); }
.notice.good { border-left-color: var(--good); }
dl.fields { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 0; }
dl.fields dt { color: var(--muted); }
dl.fields dd { margin: 0; overflow-wrap: anywhere; }
.pre { white-space: pre-wrap; overflow-wrap: anywhere; }
.badge { display: inline-block; padding: 2px 10px; border-radius: 100px; font-size: 13px; border: 1px solid var(--line); white-space: nowrap; }
.badge.received { border-color: var(--warn); color: var(--warn); }
.badge.offered { border-color: var(--teal); color: var(--teal); }
.badge.confirmed { border-color: var(--good); color: var(--good); }
.badge.declined, .badge.cancelled, .badge.failed { border-color: var(--bad); color: var(--bad); }
table { width: 100%; border-collapse: collapse; font-size: 15px; }
th, td { text-align: left; padding: 8px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
th { color: var(--muted); font-weight: 600; font-size: 13px; }
.table-scroll { overflow-x: auto; }
ol.history { list-style: none; padding: 0; margin: 0; }
ol.history li { padding: 10px 0; border-bottom: 1px solid var(--line); }
ol.history time { color: var(--muted); font-size: 14px; display: block; }
form.stack { display: grid; gap: 12px; }
label { display: grid; gap: 4px; font-size: 15px; }
label.check { display: flex; gap: 10px; align-items: flex-start; }
input[type="text"], input[type="email"], input[type="date"], input[type="number"], select, textarea {
  width: 100%; padding: 10px 12px; font: inherit; color: var(--text); background: #0B110E; border: 1px solid var(--line); border-radius: 4px;
}
input[type="checkbox"] { width: 20px; height: 20px; margin-top: 2px; accent-color: var(--accent); }
textarea { min-height: 96px; resize: vertical; }
.row { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
button, .button { display: inline-block; font: inherit; font-weight: 600; padding: 10px 20px; border-radius: 100px; border: 1px solid var(--accent); background: var(--accent); color: #0F1612; cursor: pointer; text-decoration: none; }
button.secondary, .button.secondary { background: transparent; color: var(--text); border-color: var(--line); }
button.danger { background: transparent; color: var(--bad); border-color: var(--bad); }
button.link { background: none; border: none; color: var(--teal); padding: 0; font-weight: 400; text-decoration: underline; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
details.action { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; margin: 10px 0; }
details.action > summary { cursor: pointer; padding: 12px 16px; font-weight: 600; }
details.action > div { padding: 0 16px 16px; }
.code-input { font-size: 28px !important; letter-spacing: .3em; text-align: center; max-width: 260px; }
.cal { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; font-size: 13px; }
.cal .head { color: var(--muted); text-align: center; padding: 4px 0; }
.cal .day { min-height: 64px; background: var(--panel); border-radius: 3px; padding: 4px; overflow: hidden; }
.cal .day.out { opacity: .35; }
.cal .day.today { outline: 1px solid var(--accent); }
.cal .num { color: var(--muted); }
.cal .occ { display: block; margin-top: 2px; padding: 1px 4px; border-radius: 3px; color: #0F1612; text-decoration: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cal .occ.stay { background: var(--good); }
.cal .occ.hold { background: var(--teal); }
.cal .occ.block { background: var(--muted); }
.legend { display: flex; gap: 14px; flex-wrap: wrap; font-size: 14px; margin: 8px 0; }
.legend span::before { content: ""; display: inline-block; width: 12px; height: 12px; border-radius: 2px; margin-right: 6px; vertical-align: -1px; background: var(--muted); }
.legend .stay::before { background: var(--good); }
.legend .hold::before { background: var(--teal); }
footer.bottom { color: var(--muted); font-size: 14px; border-top: 1px solid var(--line); margin-top: 40px; padding-top: 16px; }
.visually-hidden { position: absolute !important; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (max-width: 560px) {
  h1 { font-size: 22px; }
  dl.fields { grid-template-columns: 1fr; gap: 0 0; }
  dl.fields dd { margin-bottom: 8px; }
  .cal .day { min-height: 48px; font-size: 11px; }
}
`;

module.exports = { CSS };
