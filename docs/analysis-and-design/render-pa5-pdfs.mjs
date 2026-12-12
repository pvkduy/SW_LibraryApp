import playwright from 'playwright';
const { chromium } = playwright;
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const pa5Dir = resolve(scriptDir, '../management/PA5');

const files = [
  {
    md: resolve(pa5Dir, 'architecture/system-context/System-Context.md'),
    pdf: resolve(pa5Dir, 'architecture/system-context/System-Context.pdf'),
    base: resolve(pa5Dir, 'architecture/system-context'),
    hideDetails: true,
  },
  {
    md: resolve(pa5Dir, 'architecture/container/Container.md'),
    pdf: resolve(pa5Dir, 'architecture/container/Container.pdf'),
    base: resolve(pa5Dir, 'architecture/container'),
    hideDetails: true,
  },
  {
    md: resolve(pa5Dir, 'architecture/component/Component.md'),
    pdf: resolve(pa5Dir, 'architecture/component/Component.pdf'),
    base: resolve(pa5Dir, 'architecture/component'),
    hideDetails: true,
  },
  {
    md: resolve(pa5Dir, 'deployment/Deployment.md'),
    pdf: resolve(pa5Dir, 'deployment/Deployment.pdf'),
    base: resolve(pa5Dir, 'deployment'),
    hideDetails: true,
  },
  {
    md: resolve(pa5Dir, 'project-plan/Project-Plan.md'),
    pdf: resolve(pa5Dir, 'project-plan/Project-Plan.pdf'),
    base: resolve(pa5Dir, 'project-plan'),
    hideDetails: false,
  },
  {
    md: resolve(pa5Dir, 'testing/Test-Plan.md'),
    pdf: resolve(pa5Dir, 'testing/Test-Plan.pdf'),
    base: resolve(pa5Dir, 'testing'),
    hideDetails: false,
  },
  {
    md: resolve(pa5Dir, 'vision-document/Vision-Document.md'),
    pdf: resolve(pa5Dir, 'vision-document/Vision-Document.pdf'),
    base: resolve(pa5Dir, 'vision-document'),
    hideDetails: true,
  },
  {
    md: resolve(pa5Dir, 'use-case/Use-Case-Diagrams.md'),
    pdf: resolve(pa5Dir, 'use-case/Use-Case-Diagrams.pdf'),
    base: resolve(pa5Dir, 'use-case'),
    hideDetails: true,
    hideMermaidCode: true,
    compactDiagrams: true,
  },
  {
    md: resolve(pa5Dir, 'reflective-report/Reflective-Report.md'),
    pdf: resolve(pa5Dir, 'reflective-report/Reflective-Report.pdf'),
    base: resolve(pa5Dir, 'reflective-report'),
    hideDetails: false,
  },
];

const mimeTypes = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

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
  body.hide-details details { display: none; }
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
    h2, h3, h4,
    p:has(+ p > img) {
      break-after: avoid;
      page-break-after: avoid;
      break-inside: avoid;
    }
    table {
      width: 100%;
      max-width: 100%;
    }
    th, td {
      padding: 4px 7px;
      overflow-wrap: break-word;
    }
    td code, th code {
      overflow-wrap: anywhere;
      font-size: 8.2pt;
    }
    tr {
      break-inside: avoid;
    }
    body.hide-details details { display: none; }
    .uc-section { break-before: page; }
    body.uc-combined {
      max-width: 180mm;
      font-size: 9.8pt;
      line-height: 1.42;
    }
    body.uc-combined h1 { font-size: 16pt; margin: 0 0 6px; padding-bottom: 4px; }
    body.uc-combined h2 { font-size: 12.5pt; margin: 14px 0 6px; padding-bottom: 3px; break-after: avoid; }
    body.uc-combined h3 { font-size: 10.8pt; margin: 10px 0 4px; break-after: avoid; }
    body.uc-combined h4 { font-size: 10pt; margin: 8px 0 3px; break-after: avoid; }
    body.uc-combined p { margin: 4px 0; }
    body.uc-combined hr { margin: 10px 0; }
    body.uc-combined ul, body.uc-combined ol { margin: 4px 0; padding-left: 20px; }
    body.uc-combined li { margin: 1px 0; }
    body.uc-combined table { margin: 8px 0; font-size: 9pt; }
    body.uc-combined th, body.uc-combined td { padding: 4px 8px; }
    img {
      max-height: 180mm;
      max-width: 100%;
      width: auto;
      height: auto;
      break-before: auto;
      break-inside: avoid;
      margin: 10px auto;
    }
    body.compact-diagrams h2 { break-after: avoid; }
    body.compact-diagrams h2.diagram-heading { break-before: page; margin-top: 0; }
    body.compact-diagrams img {
      max-height: 135mm;
      max-width: 100%;
      width: auto;
      height: auto;
      break-before: auto;
      break-inside: avoid;
      margin: 10px auto;
    }
  }
`;

async function launchBrowser() {
  try {
    return await chromium.launch();
  } catch (err) {
    for (const channel of ['msedge', 'chrome']) {
      try {
        return await chromium.launch({ channel });
      } catch {
        // Try next available system browser channel.
      }
    }
    throw err;
  }
}

async function renderFile(entry, browser) {
  const markdown = readFileSync(entry.md, 'utf8');
  const body = marked.parse(markdown, { gfm: true, breaks: false });
  const bodyClasses = [
    entry.hideDetails ? 'hide-details' : '',
    entry.compactDiagrams ? 'compact-diagrams' : '',
  ].filter(Boolean);
  const bodyClass = bodyClasses.length ? ` class="${bodyClasses.join(' ')}"` : '';
  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>${css}</style>
</head>
<body${bodyClass}>
${body}
</body>
</html>`.replace(/src="([^"]+)"/g, (match, src) => {
    if (/^(https?:|data:|file:)/.test(src)) return match;
    const imgPath = resolve(entry.base, src);
    const mime = mimeTypes[extname(imgPath).toLowerCase()] ?? 'image/png';
    const image = readFileSync(imgPath).toString('base64');
    return `src="data:${mime};base64,${image}"`;
  });

  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(({ hideDetails, hideMermaidCode, compactDiagrams }) => {
    if (hideDetails) {
      for (const details of document.querySelectorAll('details')) {
        details.remove();
      }
    }
    if (hideMermaidCode) {
      for (const code of document.querySelectorAll('pre > code.language-mermaid')) {
        code.parentElement.remove();
      }
    }
    if (compactDiagrams) {
      for (const h2 of document.querySelectorAll('h2')) {
        if (/^\d+\.\s+Diagram\b/.test(h2.textContent.trim())) {
          h2.classList.add('diagram-heading');
        }
      }
    }
    for (const thead of document.querySelectorAll('thead')) {
      const cells = [...thead.querySelectorAll('th')];
      if (cells.length > 0 && cells.every((th) => th.textContent.trim() === '')) {
        thead.remove();
      }
    }
    const latexSymbols = {
      '\\le': '≤',
      '\\leq': '≤',
      '\\ge': '≥',
      '\\geq': '≥',
      '\\neq': '≠',
      '\\approx': '≈',
      '\\pm': '±',
      '\\times': '×',
      '\\rightarrow': '→',
      '\\leftarrow': '←',
      '\\leftrightarrow': '↔',
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.parentElement?.closest('code, pre, script, style')) continue;
      if (!node.nodeValue || !node.nodeValue.includes('$')) continue;
      node.nodeValue = node.nodeValue.replace(/\$([^$\n]*\\[^$\n]*)\$/g, (_, expr) =>
        expr
          .replace(/\\text\{([^}]*)\}/g, '$1')
          .replace(/\\[a-zA-Z]+/g, (cmd) => latexSymbols[cmd] ?? cmd)
          .replace(/\s+/g, ' ')
          .trim(),
      );
    }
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
  }, {
    hideDetails: Boolean(entry.hideDetails),
    hideMermaidCode: Boolean(entry.hideMermaidCode),
    compactDiagrams: Boolean(entry.compactDiagrams),
  });

  const linkCheck = await page.locator('a[href^="#"]').evaluateAll((links) => {
    const broken = [];
    for (const link of links) {
      const targetId = decodeURIComponent(link.hash.slice(1));
      if (!document.getElementById(targetId)) {
        broken.push({ text: link.textContent?.trim() ?? '', href: link.getAttribute('href') });
      }
    }
    return { total: links.length, broken };
  });
  if (linkCheck.broken.length > 0) {
    const detail = linkCheck.broken.map((b) => `  - "${b.text}" -> ${b.href}`).join('\n');
    throw new Error(
      `${linkCheck.broken.length} internal links do not resolve in ${entry.md}:\n${detail}`,
    );
  }

  await page.pdf({
    path: entry.pdf,
    format: 'A4',
    margin: { top: '18mm', bottom: '18mm', left: '18mm', right: '18mm' },
    printBackground: true,
  });
  await page.close();
  console.log(`Rendered ${entry.pdf} (${linkCheck.total} internal links verified)`);
}

async function renderCombinedUseCases(browser) {
  const specsDir = resolve(pa5Dir, 'use-case/use-case-specifications');
  const outPdf = resolve(pa5Dir, 'use-case/Use-Case-Specifications.pdf');
  const ucFiles = readdirSync(specsDir)
    .filter((f) => /^UC\d+\.md$/i.test(f))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const sections = ucFiles.map((file) => {
    const ucKey = file.replace(/\.md$/i, '').toLowerCase();
    const md = readFileSync(resolve(specsDir, file), 'utf8');
    const titleMatch = md.match(/^#{1,2}\s+Use-Case Specification:\s*(.+)$/m);
    const title = titleMatch ? titleMatch[1].trim() : file.replace(/\.md$/i, '');
    const htmlBody = marked.parse(md, { gfm: true, breaks: false });
    return { file, ucKey, title, htmlBody };
  });

  const tocItems = sections
    .map((s) => `<li><a href="#${s.ucKey}">${s.title}</a></li>`)
    .join('\n');

  const combinedBody = `
<h1>ShelfHelp: Smart Library Management System</h1>
<h1>PA5 Use-Case Specifications (UC-01 to UC-32)</h1>
<p><strong>Course:</strong> CS300 - CSC13002 - Introduction to Software Engineering | <strong>Team:</strong> HCD (Group 7) | <strong>Process:</strong> Scrum</p>
<hr>
<h2>Master Table of Contents</h2>
<ol>
${tocItems}
</ol>
${sections.map((s) => `<section class="uc-section" id="${s.ucKey}" data-uc="${s.ucKey}">\n${s.htmlBody}\n</section>`).join('\n')}
`;

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>${css}</style>
</head>
<body class="uc-combined">
${combinedBody}
</body>
</html>`;

  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    for (const thead of document.querySelectorAll('thead')) {
      const cells = [...thead.querySelectorAll('th')];
      if (cells.length > 0 && cells.every((th) => th.textContent.trim() === '')) {
        thead.remove();
      }
    }
    const latexSymbols = {
      '\\le': '≤',
      '\\leq': '≤',
      '\\ge': '≥',
      '\\geq': '≥',
      '\\neq': '≠',
      '\\approx': '≈',
      '\\pm': '±',
      '\\times': '×',
      '\\rightarrow': '→',
      '\\leftarrow': '←',
      '\\leftrightarrow': '↔',
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.parentElement?.closest('code, pre, script, style')) continue;
      if (!node.nodeValue || !node.nodeValue.includes('$')) continue;
      node.nodeValue = node.nodeValue.replace(/\$([^$\n]*\\[^$\n]*)\$/g, (_, expr) =>
        expr
          .replace(/\\text\{([^}]*)\}/g, '$1')
          .replace(/\\[a-zA-Z]+/g, (cmd) => latexSymbols[cmd] ?? cmd)
          .replace(/\s+/g, ' ')
          .trim(),
      );
    }

    const slugify = (text) =>
      text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}_ -]/gu, '')
        .trim()
        .replace(/\s/g, '-');

    for (const section of document.querySelectorAll('section.uc-section')) {
      const prefix = section.dataset.uc;
      const slugs = new Map();
      for (const heading of section.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
        const base = slugify(heading.textContent);
        const count = slugs.get(base) ?? 0;
        slugs.set(base, count + 1);
        const slug = count === 0 ? base : `${base}-${count}`;
        heading.id = `${prefix}--${slug}`;
      }
      for (const link of section.querySelectorAll('a[href^="#"]')) {
        const raw = link.getAttribute('href').slice(1);
        link.setAttribute('href', `#${prefix}--${raw}`);
      }
    }
  });

  const linkCheck = await page.locator('a[href^="#"]').evaluateAll((links) => {
    const broken = [];
    for (const link of links) {
      const targetId = decodeURIComponent(link.hash.slice(1));
      if (!document.getElementById(targetId)) {
        broken.push({ text: link.textContent?.trim() ?? '', href: link.getAttribute('href') });
      }
    }
    return { total: links.length, broken };
  });
  if (linkCheck.broken.length > 0) {
    const detail = linkCheck.broken.map((b) => `  - "${b.text}" -> ${b.href}`).join('\n');
    console.warn(`Warning: ${linkCheck.broken.length} internal links did not resolve in combined UC specs:\n${detail}`);
  }

  await page.pdf({
    path: outPdf,
    format: 'A4',
    margin: { top: '14mm', bottom: '14mm', left: '15mm', right: '15mm' },
    printBackground: true,
  });
  await page.close();
  console.log(
    `Rendered ${outPdf} (${sections.length} specs, ${linkCheck.total - linkCheck.broken.length}/${linkCheck.total} internal links verified)`,
  );
}

const filter = process.argv[2]?.toLowerCase();
const browser = await launchBrowser();
try {
  for (const entry of files) {
    if (filter && !entry.md.toLowerCase().includes(filter)) continue;
    await renderFile(entry, browser);
  }
  if (!filter || 'use-case-specifications'.includes(filter) || 'use-case'.includes(filter)) {
    await renderCombinedUseCases(browser);
  }
} finally {
  await browser.close();
}
