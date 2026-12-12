import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import project from '../package.json' with { type: 'json' }

const root = fileURLToPath(new URL('..', import.meta.url))
const staging = mkdtempSync(join(tmpdir(), 'fmsp-dead-code-'))

// jscpd 5.4.3 misses these live Svelte bindings and template handlers.
const svelteFalsePositives = new Map([
  ['src/lib/components/PlayerDialog.svelte', new Set(['open'])], // bind:open
  ['src/lib/components/RadioChoiceField.svelte', new Set(['value'])], // bind:value
  ['src/lib/depth-chart/PositionPanel.svelte', new Set(['act', 'then'])], // template actions
  ['src/lib/players/EditPlayerDialog.svelte', new Set(['draft'])], // bind:draft
])

function runScan(mode, reporters) {
  const result = spawnSync(
    'jscpd',
    [mode, '--reporters', reporters, '--no-colors', '--output', staging],
    { cwd: staging, encoding: 'utf8' },
  )
  if (result.error) {
    throw new Error('Could not run jscpd. Ensure it is on PATH.', { cause: result.error })
  }
  if (result.status !== 0) {
    throw new Error(
      result.stderr.trim() || `jscpd ${mode} failed (${result.status ?? result.signal})`,
    )
  }
  return result.stdout
}

function beforeSection(report, heading) {
  const start = report.indexOf(heading)
  if (start === -1) {
    throw new Error(`Could not find the jscpd dashboard section ${heading}`)
  }
  return report.slice(0, start)
}

const htmlText = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

try {
  cpSync(join(root, 'src'), join(staging, 'src'), { recursive: true })
  cpSync(join(root, 'package.json'), join(staging, 'package.json'))

  // jscpd resolves TypeScript paths but misses the package's import aliases.
  const paths = Object.fromEntries(
    Object.entries(project.imports).map(([alias, target]) => [alias, [target]]),
  )
  writeFileSync(join(staging, 'tsconfig.json'), JSON.stringify({ compilerOptions: { paths } }))

  const consoleDashboard = runScan('--dashboard', 'console,html')
  runScan('--dead-code', 'json')

  // The dashboard only includes its largest findings. Filter the full report
  // so other findings remain visible even when they rank below a suppression.
  const { findings } = JSON.parse(readFileSync(join(staging, 'basta-report.json'), 'utf8'))
  const actionable = findings.filter(
    ({ category, path, name }) =>
      category !== 'unused-symbol' ||
      !svelteFalsePositives.get(path.replaceAll('\\', '/'))?.has(name),
  )
  const summary = `${actionable.length} actionable · ${findings.length - actionable.length} known Svelte false positives suppressed`
  const note = 'The jscpd health score above uses the raw scan.'
  const rows = actionable.map(({ category, path, name, start }) => {
    const location = `${path}:${start.line}`
    return `${category} ${location}${name ? ` ${name}` : ''}`
  })
  const list = rows.length
    ? `<ul>\n${rows.map((row) => `<li>${htmlText(row)}</li>`).join('\n')}\n</ul>\n`
    : ''

  const report = readFileSync(join(staging, 'jscpd-dashboard.html'), 'utf8')
  const html = beforeSection(report, '<h2>Dead code</h2>').replace(
    '<td>dead code</td>',
    '<td>dead code (raw)</td>',
  )
  const consoleSummary = beforeSection(consoleDashboard, '── Dead code')
  const output = join(root, 'report', 'jscpd')
  mkdirSync(output, { recursive: true })
  writeFileSync(
    join(output, 'jscpd-dashboard.html'),
    `${html}<h2>Dead code</h2>\n<p>${summary}</p>\n${list}<p class="muted">${note}</p>\n</body></html>\n`,
  )

  process.stdout.write(consoleSummary)
  console.log('── Dead code ───────────────────────────────────────────────')
  console.log(`  ${summary}`)
  for (const row of rows) {
    console.log(`  ${row}`)
  }
  console.log(`  ${note}`)
  console.log('\nHTML report saved to report/jscpd/jscpd-dashboard.html')
} finally {
  rmSync(staging, { recursive: true, force: true })
}
