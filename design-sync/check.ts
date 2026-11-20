// `npm run mirror:check`: the guide's grading step, for Svelte. For every
// story in design-sync/examples.ts, in both themes, it screenshots
//
//   - the reference: the Storybook story, the components composed in Svelte
//     (needs `npm run build-storybook`), and
//   - the mirror: the same example as data-fm markup, mounted by
//     mirror/project/components/bundle.js with bundle.css and the fonts
//     (needs `npm run mirror`),
//
// then diffs the two pixel by pixel and grades each: match (under 0.5% of
// pixels differ), close (under 3%) or mismatch. A close is not a pass: look at
// the pair. Output: mirror/check/report.md and the screenshots beside it.
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { chromium, type Page } from 'playwright'
import { examples } from './examples.ts'
import { html } from './markup.ts'

const root = new URL('../', import.meta.url)
const at = (path: string) => new URL(path, root)
for (const need of ['mirror/project/components/bundle.js', 'storybook-static/index.json']) {
  if (!existsSync(at(need)))
    throw new Error(`${need} is missing: run npm run mirror and npm run build-storybook`)
}
const outDir = at('mirror/check/')
rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

const tokens = JSON.parse(readFileSync(at('mirror/project/tokens.json'), 'utf8'))
const fontFaces = tokens.type.fonts
  .map(
    (f: { family: string; file: string; weight: string }) =>
      `@font-face{font-family:'${f.family}';src:url(/project/${f.file}) format('woff2');font-weight:${f.weight};font-display:block}`,
  )
  .join('\n')

// A page as the design system page serves a preview: fonts, the stylesheet,
// then the bundle as a classic script.
const harness = (component: string, story: number, theme: string) => `<!doctype html>
<html data-theme="${theme}"><head><meta charset="utf-8">
<style>${fontFaces}</style>
<link rel="stylesheet" href="/project/components/bundle.css">
</head>
<body style="margin:0;padding:1rem">
<div class="flex flex-col gap-3">
${examples[component].stories[story].nodes.map((node) => html(node)).join('\n')}
</div>
<script src="/project/components/bundle.js"></script>
</body></html>`

const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
}
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x')
  const harnessMatch = /^\/harness\/(\w+)\/(\d+)\/(light|dark)$/.exec(url.pathname)
  if (harnessMatch) {
    res.writeHead(200, { 'content-type': 'text/html' })
    return res.end(harness(harnessMatch[1], Number(harnessMatch[2]), harnessMatch[3]))
  }
  const file = url.pathname.startsWith('/project/')
    ? at(`mirror${url.pathname}`)
    : at(`storybook-static${url.pathname === '/' ? '/index.html' : url.pathname}`)
  if (!existsSync(file)) {
    res.writeHead(404)
    return res.end()
  }
  res.writeHead(200, {
    'content-type': types[extname(file.pathname)] ?? 'application/octet-stream',
  })
  createReadStream(file).pipe(res)
})
await new Promise<void>((resolve) => server.listen(0, resolve))
const port = (server.address() as { port: number }).port
const base = `http://localhost:${port}`

const index = JSON.parse(readFileSync(at('storybook-static/index.json'), 'utf8')) as {
  entries: Record<string, { id: string; title: string; name: string; type: string }>
}
const storyId = (title: string, name: string) =>
  Object.values(index.entries).find(
    (e) => e.type === 'story' && e.title === title && e.name === name,
  )?.id

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: { width: 760, height: 420 },
  reducedMotion: 'reduce',
})

async function shoot(page: Page, url: string, path: string, errors: string[]) {
  page.removeAllListeners('console')
  page.removeAllListeners('pageerror')
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(250)
  await page.screenshot({ path: new URL(path, outDir).pathname })
}

// Fraction of pixels whose channels differ by more than a small tolerance.
async function diff(page: Page, a: string, b: string): Promise<number> {
  const load = (name: string) =>
    `data:image/png;base64,${readFileSync(new URL(name, outDir)).toString('base64')}`
  return page.evaluate(
    async ([srcA, srcB]) => {
      const pixels = async (src: string) => {
        const img = new Image()
        img.src = src
        await img.decode()
        const canvas = new OffscreenCanvas(img.width, img.height)
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(img, 0, 0)
        return ctx.getImageData(0, 0, img.width, img.height).data
      }
      const [pa, pb] = await Promise.all([pixels(srcA), pixels(srcB)])
      let off = 0
      for (let i = 0; i < pa.length; i += 4) {
        if (
          Math.abs(pa[i] - pb[i]) +
            Math.abs(pa[i + 1] - pb[i + 1]) +
            Math.abs(pa[i + 2] - pb[i + 2]) >
          48
        )
          off++
      }
      return off / (pa.length / 4)
    },
    [load(a), load(b)],
  )
}

const page = await context.newPage()
const rows: string[] = []
const counts = { match: 0, close: 0, mismatch: 0 }
for (const [component, example] of Object.entries(examples)) {
  for (const [i, story] of example.stories.entries()) {
    const id = storyId(component, story.name)
    for (const theme of ['light', 'dark']) {
      const errors: string[] = []
      const slug = `${component}-${i}-${theme}`
      if (!id) {
        rows.push(`| ${component} | ${story.name} | ${theme} | no story | | |`)
        counts.mismatch++
        continue
      }
      await shoot(
        page,
        `${base}/iframe.html?id=${id}&viewMode=story&globals=theme:${theme}`,
        `${slug}-story.png`,
        [],
      )
      await shoot(page, `${base}/harness/${component}/${i}/${theme}`, `${slug}-mirror.png`, errors)
      const unmounted = await page.locator('[data-fm]:not([data-fm-mounted])').count()
      const off = await diff(page, `${slug}-story.png`, `${slug}-mirror.png`)
      const grade =
        errors.length || unmounted
          ? 'mismatch'
          : off < 0.005
            ? 'match'
            : off < 0.03
              ? 'close'
              : 'mismatch'
      counts[grade]++
      const notes = [unmounted ? `${unmounted} unmounted` : '', ...errors.slice(0, 2)]
        .filter(Boolean)
        .join('; ')
      rows.push(
        `| ${component} | ${story.name} | ${theme} | **${grade}** | ${(off * 100).toFixed(2)}% | ${notes.replaceAll('|', '/')} |`,
      )
    }
  }
}
await browser.close()
server.close()

writeFileSync(
  new URL('report.md', outDir),
  `# Mirror check\n\n${counts.match} match, ${counts.close} close, ${counts.mismatch} mismatch.\n\n| Component | Story | Theme | Grade | Pixels off | Notes |\n| --- | --- | --- | --- | --- | --- |\n${rows.join('\n')}\n`,
)
console.log(
  `${counts.match} match, ${counts.close} close, ${counts.mismatch} mismatch: mirror/check/report.md`,
)
