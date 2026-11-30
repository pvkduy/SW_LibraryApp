import { chromium } from '../../node_modules/playwright/index.mjs';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const pa4Dir = resolve(scriptDir, '../management/PA4');

const files = [
  {
    md: resolve(pa4Dir, 'architecture/component/Component.md'),
    pdf: resolve(pa4Dir, 'architecture/component/Component.pdf'),
    base: resolve(pa4Dir, 'architecture/component'),
  },
  {
    md: resolve(pa4Dir, 'deployment/Deployment.md'),
    pdf: resolve(pa4Dir, 'deployment/Deployment.pdf'),
    base: resolve(pa4Dir, 'deployment'),
  },
];

const css = `
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif;
    font-size: 11pt;
    line-height: 1.6;
    color: #1a1a1a;
    max-width: 900px;
    margin: 0 auto;
    padding: 20px 32px;
  }
  h1 { font-size: 20pt; border-bottom: 2px solid #333; padding-bottom: 6px; margin-top: 0; }
  h2 { font-size: 15pt; border-bottom: 1px solid #ccc; padding-bottom: 4px; margin-top: 28px; }
  h3 { font-size: 12.5pt; margin-top: 20px; }
  h4 { font-size: 11.5pt; margin-top: 16px; }
  code {
    font-family: 'JetBrains Mono', 'Fira Code', 'Courier New', monospace;
    font-size: 9.5pt;
    background: #f4f4f4;
    border: 1px solid #ddd;
    border-radius: 3px;
    padding: 1px 4px;
  }
  pre {
    background: #f6f6f6;
    border: 1px solid #ddd;
    border-radius: 4px;
    padding: 12px 16px;
    overflow-x: auto;
    font-size: 8.5pt;
    line-height: 1.4;
  }
  pre code { background: none; border: none; padding: 0; font-size: inherit; }
  table {
    border-collapse: collapse;
    width: 100%;
    margin: 12px 0;
    font-size: 9.5pt;
  }
  th, td {
    border: 1px solid #ccc;
    padding: 5px 10px;
    text-align: left;
    vertical-align: top;
  }
  th { background: #f0f0f0; font-weight: 600; }
  tr:nth-child(even) { background: #fafafa; }
  img { max-width: 100%; height: auto; display: block; margin: 16px auto; }
  details { margin: 8px 0; border: 1px solid #ddd; border-radius: 4px; padding: 4px 10px; background: #fafafa; }
  summary { cursor: pointer; font-weight: 600; padding: 4px 0; color: #444; }
  hr { border: none; border-top: 1px solid #ddd; margin: 24px 0; }
  blockquote { border-left: 3px solid #ccc; margin-left: 0; padding-left: 16px; color: #555; }
  a { color: #0969da; text-decoration: none; }
  ul, ol { padding-left: 24px; }
  li { margin: 2px 0; }
  strong { font-weight: 600; }
  @media print {
    body {
      max-width: 174mm;
      margin: 0;
      padding: 0;
    }
    details { display: none; }
    img {
      max-height: 240mm;
      width: auto;
      break-before: page;
      break-inside: avoid;
    }
  }
`;

async function renderFile(entry, browser) {
  const markdown = readFileSync(entry.md, 'utf8');
  const body = marked.parse(markdown, { gfm: true, breaks: false });
  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>${css}</style>
</head>
<body>
${body}
</body>
</html>`.replace(/src="([^"]+)"/g, (match, src) => {
    if (/^(https?:|data:|file:)/.test(src)) return match;
    const image = readFileSync(resolve(entry.base, src)).toString('base64');
    return `src="data:image/png;base64,${image}"`;
  });

  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    const slugs = new Map();
    for (const heading of document.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      const base = heading.textContent
        .toLowerCase()
        .replace(/[^\p{L}\p{N}_ -]/gu, '')
        .trim()
        .replace(/\s/g, '-');
      const count = slugs.get(base) ?? 0;
      slugs.set(base, count + 1);
      heading.id = count === 0 ? base : `${base}-${count}`;
    }
  });
  const brokenLinks = await page.locator('a[href^="#"]').evaluateAll((links) =>
    links.filter((link) => !document.getElementById(decodeURIComponent(link.hash.slice(1)))).length,
  );
  if (brokenLinks > 0) {
    throw new Error(`${brokenLinks} internal links do not resolve in ${entry.md}`);
  }

  await page.pdf({
    path: entry.pdf,
    format: 'A4',
    margin: { top: '18mm', bottom: '18mm', left: '18mm', right: '18mm' },
    printBackground: true,
  });
  await page.close();
  console.log(`Rendered ${entry.pdf}`);
}

const browser = await chromium.launch();
try {
  for (const entry of files) {
    await renderFile(entry, browser);
  }
} finally {
  await browser.close();
}
