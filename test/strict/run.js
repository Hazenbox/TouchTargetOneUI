// Runs every scenario file against the built plugin and fails if any check does not hold.
// Usage: npm run smoke
const { spawnSync } = require('child_process')
const path = require('path')
const files = ['scenarios-panel.js', 'scenarios-live.js', 'scenarios-races.js', 'scenarios-containers.js', 'scenarios-semantics.js', 'scenarios-misc.js', 'scenarios-audit.js', 'scenarios-variables.js', 'scenarios-screens.js', 'scenarios-notes.js', 'scenarios-picker.js', 'scenarios-persist.js', 'together/pagechange-during-adopt.js', 'together/show-lost-to-inflight-pass.js', 'together/show-lost-to-stale-adopt.js', 'together/hide-lost.js', 'together/odd-ids.js', 'together/design-inside-overlay.js', 'together/undo-redo-hide.js', 'together/notes-pagechange-during-tokens.js', 'together/notes-legacy-cleared.js', 'together/notes-nearest-copy.js', 'together/notes-review8.js', 'together/notes-old-race.js', 'together/speed.js', 'together/speed-stale.js', 'together/hide-then-press.js', 'scenarios-scale.js']
let held = 0, issues = 0
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: 'utf8', timeout: 600000 })
  const out = (r.stdout || '') + (r.stderr || '')
  const bad = out.split('\n').filter((l) => /^ISSUE /.test(l))
  const ok = out.split('\n').filter((l) => /^ok /.test(l)).length
  held += ok
  issues += bad.length
  const crashed = r.status !== 0 || !/held, \d+ issues/.test(out)
  if (crashed) issues++
  console.log(`${bad.length || crashed ? 'FAIL' : 'ok  '} ${f}: ${ok} held, ${bad.length} issues${crashed ? ' (did not finish cleanly)' : ''}`)
  bad.forEach((l) => console.log('     ' + l.slice(0, 300)))
  if (crashed) console.log(out.split('\n').slice(-6).join('\n'))
}
console.log(`\n${held} checks held, ${issues} issues`)
process.exit(issues ? 1 : 0)
