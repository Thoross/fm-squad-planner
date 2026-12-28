import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Reports on the package in the current directory. Each package's
// `check:dead-code` script runs it there, passing any extra jscpd options.
const root = process.cwd()
const extraOptions = process.argv.slice(2)
const project = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const staging = mkdtempSync(join(tmpdir(), 'fmsp-dead-code-'))

// jscpd 5.4.3 misses these live Svelte names.
const svelteFalsePositives = new Map([
  ['src/lib/depth-chart/PositionPanel.svelte', new Set(['act', 'then'])], // client, template actions
  ['src/lib/design-system/StarSlider.svelte', new Set(['focus'])], // design system, called via bind:this
])

// It also misses every shorthand binding, such as `bind:open`.
const isShorthandBinding = (path, name) =>
  path.endsWith('.svelte') &&
  new RegExp(`\\sbind:${RegExp.escape(name)}(?=[\\s/>])`).test(
    readFileSync(join(staging, path), 'utf8'),
  )

const isSvelteFalsePositive = ({ category, path, name }) =>
  svelteFalsePositives.get(path.replaceAll('\\', '/'))?.has(name) ||
  (category === 'unused-symbol' && isShorthandBinding(path, name))

function runScan(mode, reporters) {
  const result = spawnSync(
    'jscpd',
    [mode, '--reporters', reporters, '--no-colors', '--output', staging, ...extraOptions],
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
    Object.entries(project.imports ?? {}).map(([alias, target]) => [alias, [target]]),
  )
  writeFileSync(join(staging, 'tsconfig.json'), JSON.stringify({ compilerOptions: { paths } }))

  const consoleDashboard = runScan('--dashboard', 'console,html')
  runScan('--dead-code', 'json')

  // The dashboard only includes its largest findings. Filter the full report
  // so other findings remain visible even when they rank below a suppression.
  const { findings } = JSON.parse(readFileSync(join(staging, 'basta-report.json'), 'utf8'))
  const actionable = findings.filter((finding) => !isSvelteFalsePositive(finding))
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
  const html = beforeSection(report, '<h2>Dead code</h2>')
    .replace('<td>dead code</td>', '<td>dead code (raw)</td>')
    .replaceAll('Project dashboard', project.name)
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
  console.log(`\nHTML report saved to ${join(output, 'jscpd-dashboard.html')}`)
} finally {
  rmSync(staging, { recursive: true, force: true })
}
