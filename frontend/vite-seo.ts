/**
 * Build step for search engines. After `vite build`, writes dist/<path>/index.html for every page in
 * src/features/website/seoPages.ts (and the head of a few other public pages), each with its own <title>,
 * description, canonical link, social preview tags, structured data and readable text. It also writes
 * dist/sitemap.xml. nginx's `try_files $uri $uri/ /index.html` then serves these files directly, so search
 * engines and link previews get the right content without running JavaScript; the React app takes over on load.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Plugin, ResolvedConfig } from "vite";

import { SEO_PAGES, SITE_URL, STATIC_PAGES, type SeoPage } from "./src/features/website/seoPages";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

interface Head {
  path: string;
  title: string;
  description: string;
  jsonLd?: object;
  body?: string;
}

/** Replace one pattern, failing the build if index.html no longer has it (so the pages never silently go stale). */
function swap(html: string, pattern: RegExp, value: string, what: string) {
  if (!pattern.test(html)) throw new Error(`vite-seo: index.html has no ${what}`);
  return html.replace(pattern, () => value);
}

function render(template: string, h: Head) {
  const url = SITE_URL + h.path;
  let html = template;
  html = swap(html, /<title>[\s\S]*?<\/title>/, `<title>${esc(h.title)}</title>`, "<title>");
  html = swap(html, /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, `<meta name="description" content="${esc(h.description)}" />`, "description");
  html = swap(html, /<link rel="canonical" href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${url}" />`, "canonical");
  html = swap(html, /<meta property="og:url" content="[^"]*"\s*\/?>/, `<meta property="og:url" content="${url}" />`, "og:url");
  html = swap(html, /<meta property="og:title" content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${esc(h.title)}" />`, "og:title");
  html = swap(html, /<meta property="og:description" content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${esc(h.description)}" />`, "og:description");
  html = swap(html, /<meta name="twitter:title" content="[^"]*"\s*\/?>/, `<meta name="twitter:title" content="${esc(h.title)}" />`, "twitter:title");
  html = swap(html, /<meta name="twitter:description" content="[^"]*"\s*\/?>/, `<meta name="twitter:description" content="${esc(h.description)}" />`, "twitter:description");
  html = swap(
    html,
    /<script type="application\/ld\+json">[\s\S]*?<\/script>/,
    h.jsonLd ? `<script type="application/ld+json">${JSON.stringify(h.jsonLd).replace(/</g, "\\u003c")}</script>` : "",
    "structured data",
  );
  html = swap(
    html,
    /<!--seo-static:start-->[\s\S]*?<!--seo-static:end-->/,
    `<!--seo-static:start--><div id="seo-static" data-path="${h.path}" style="max-width: 860px; margin: 0 auto; padding: 32px 20px; font-family: system-ui, sans-serif; color: #171717; line-height: 1.6">${h.body ?? `<h1>${esc(h.title)}</h1><p>${esc(h.description)}</p>`}</div><!--seo-static:end-->`,
    "seo-static block",
  );
  return html;
}

function pageBody(p: SeoPage) {
  const links = (kind: SeoPage["kind"]) =>
    SEO_PAGES.filter((x) => x.kind === kind)
      .map((x) => `<li><a href="${x.path}">${esc(x.name)}</a></li>`)
      .join("");
  return [
    `<p><a href="/">Sharp ERP</a> › ${esc(p.name)}</p>`,
    `<h1>${esc(p.h1)}</h1>`,
    ...p.intro.map((t) => `<p>${esc(t)}</p>`),
    `<p><a href="/register">Start your 14-day free trial</a> · <a href="/login">Log in</a></p>`,
    `<h2>What you get</h2><ul>${p.points.map((x) => `<li><strong>${esc(x.title)}:</strong> ${esc(x.text)}</li>`).join("")}</ul>`,
    `<h2>Questions</h2>${p.faqs.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join("")}`,
    `<h2>Billing software by shop type</h2><ul>${links("industry")}</ul>`,
    `<h2>Features</h2><ul>${links("feature")}</ul>`,
  ].join("\n");
}

function pageJsonLd(p: SeoPage) {
  const url = SITE_URL + p.path;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": url,
        url,
        name: p.title,
        description: p.description,
        inLanguage: "en-IN",
        isPartOf: { "@type": "WebSite", name: "Sharp ERP", url: `${SITE_URL}/` },
        about: { "@type": "SoftwareApplication", name: "Sharp ERP", applicationCategory: "BusinessApplication", operatingSystem: "Web, Windows, Android, iOS" },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Sharp ERP", item: `${SITE_URL}/` },
          { "@type": "ListItem", position: 2, name: p.name, item: url },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: p.faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
      },
    ],
  };
}

function sitemap() {
  const today = new Date().toISOString().slice(0, 10);
  const entry = (path: string, priority: string, freq: string) =>
    `  <url>\n    <loc>${SITE_URL}${path}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${freq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    entry("/", "1.0", "weekly"),
    ...SEO_PAGES.map((p) => entry(p.path, "0.8", "monthly")),
    ...STATIC_PAGES.map((p) => entry(p.path, p.path === "/register" ? "0.6" : "0.3", "yearly")),
    `</urlset>`,
    "",
  ].join("\n");
}

export function seoPages(): Plugin {
  let config: ResolvedConfig;
  return {
    name: "sharp-seo-pages",
    apply: "build",
    configResolved(c) {
      config = c;
    },
    closeBundle() {
      const out = join(config.root, config.build.outDir);
      const template = readFileSync(join(out, "index.html"), "utf8");
      const write = (path: string, html: string) => {
        const dir = join(out, ...path.split("/").filter(Boolean));
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "index.html"), html);
      };
      for (const p of SEO_PAGES) write(p.path, render(template, { path: p.path, title: p.title, description: p.description, jsonLd: pageJsonLd(p), body: pageBody(p) }));
      for (const p of STATIC_PAGES) write(p.path, render(template, p));
      writeFileSync(join(out, "sitemap.xml"), sitemap());
      config.logger.info(`seo: wrote ${SEO_PAGES.length + STATIC_PAGES.length} page(s) and sitemap.xml`);
    },
  };
}
