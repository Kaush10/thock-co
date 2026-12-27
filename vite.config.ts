import react from "@vitejs/plugin-react";
import tailwind from "tailwindcss";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { allPaths, metaFor, NOT_FOUND, redirects, SITE_URL, type PageMeta } from "./src/routes";

// GitHub Pages serves each route as a folder, redirecting /about to /about/.
export function normalizeRoutePath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed || trimmed === "/") return "/";
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  const withoutTrailing = withLeading.replace(/\/+$/, "");
  return withoutTrailing === "" ? "/" : `${withoutTrailing}/`;
}

export const pageUrl = (path: string) => `${SITE_URL}${normalizeRoutePath(path)}`;

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const MANAGED_HEAD_TAGS = [
  /[ \t]*<link\b(?=(?:"[^"]*"|'[^']*'|[^'">])*\brel\s*=\s*(?:"canonical"|'canonical'))(?:"[^"]*"|'[^']*'|[^'">])*>\r?\n?/gi,
  /[ \t]*<meta\b(?=(?:"[^"]*"|'[^']*'|[^'">])*\bproperty\s*=\s*(?:"og:(?:title|description|type|url)"|'og:(?:title|description|type|url)'))(?:"[^"]*"|'[^']*'|[^'">])*>\r?\n?/gi,
  /[ \t]*<meta\b(?=(?:"[^"]*"|'[^']*'|[^'">])*\bname\s*=\s*(?:"twitter:card"|'twitter:card'))(?:"[^"]*"|'[^']*'|[^'">])*>\r?\n?/gi,
];

const DESCRIPTION_META_TAG =
  /<meta\b(?=(?:"[^"]*"|'[^']*'|[^'">])*\bname\s*=\s*(?:"description"|'description'))(?:"[^"]*"|'[^']*'|[^'">])*>/i;

export function withMeta(html: string, meta: PageMeta, path: string | null): string {
  const escapedTitle = escape(meta.title);
  const escapedDescription = escape(meta.description);
  const canonical = path !== null ? escape(pageUrl(path)) : null;

  const extra = [
    `<meta property="og:title" content="${escapedTitle}" />`,
    `<meta property="og:description" content="${escapedDescription}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta name="twitter:card" content="summary" />`,
    ...(canonical ? [`<link rel="canonical" href="${canonical}" />`, `<meta property="og:url" content="${canonical}" />`] : []),
  ];

  let next = html;
  for (const pattern of MANAGED_HEAD_TAGS) {
    next = next.replace(pattern, () => "");
  }

  next = next.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapedTitle}</title>`);

  const descriptionTag = `<meta name="description" content="${escapedDescription}" />`;
  if (DESCRIPTION_META_TAG.test(next)) {
    next = next.replace(DESCRIPTION_META_TAG, () => descriptionTag);
  } else {
    extra.unshift(descriptionTag);
  }

  return next.replace(/([ \t]*)<\/head>/i, (_match, indent: string) => {
    const tagIndent = `${indent}  `;
    return `${extra.map((tag) => `${tagIndent}${tag}`).join("\n")}\n${indent}</head>`;
  });
}

export function redirectHtml(to: string): string {
  const target = normalizeRoutePath(to);
  const escapedTarget = escape(target);
  const escapedCanonical = escape(pageUrl(target));
  return `<!doctype html><meta charset="utf-8"><title>moved</title><link rel="canonical" href="${escapedCanonical}"><meta http-equiv="refresh" content="0; url=${escapedTarget}"><a href="${escapedTarget}">this page moved</a>\n`;
}

/**
 * GitHub Pages only serves files that exist, so a SPA's deep links 404. Write
 * the built index.html to every route (with that route's title and
 * description), and use it as 404.html so unknown paths still load the app,
 * which then shows its not-found page.
 */
function routeFiles(): Plugin {
  let outDir = "dist";
  return {
    name: "route-files",
    apply: "build",
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const html = readFileSync(join(outDir, "index.html"), "utf8");
      const assetsDir = join(outDir, "assets");
      const interFont = existsSync(assetsDir)
        ? readdirSync(assetsDir).find((file) => /^Inter-.*\.woff2$/i.test(file))
        : undefined;
      const fontPreload = interFont
        ? `<link rel="preload" href="/assets/${escape(interFont)}" as="font" type="font/woff2" crossorigin />`
        : "";
      const injectHead = (doc: string, tag: string) =>
        tag
          ? doc.replace(/([ \t]*)<\/head>/i, (_match, indent: string) => `${indent}  ${tag}\n${indent}</head>`)
          : doc;
      for (const path of allPaths()) {
        const file = path === "/" ? join(outDir, "index.html") : join(outDir, path, "index.html");
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, injectHead(withMeta(html, metaFor(path), path), fontPreload));
      }
      writeFileSync(join(outDir, "404.html"), injectHead(withMeta(html, NOT_FOUND, null), fontPreload));
      // Old addresses: a tiny page that forwards to the new one (GitHub Pages can't send real redirects).
      for (const [from, to] of Object.entries(redirects())) {
        const file = join(outDir, from, "index.html");
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, redirectHtml(to));
      }
      const urls = allPaths().map((path) => `  <url><loc>${escape(pageUrl(path))}</loc></url>`).join("\n");
      writeFileSync(
        join(outDir, "sitemap.xml"),
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      );
      writeFileSync(join(outDir, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`);
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), routeFiles()],
  base: "/",
  define: {
    "import.meta.env.RECORDED_BUILDS": JSON.stringify(
      readdirSync("photos").filter((slug) => existsSync(join("photos", slug, "sound.mp3"))),
    ),
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith("/three/build/three.core.js")) return "three-core";
        },
      },
    },
  },
  css: {
    postcss: {
      plugins: [tailwind()],
    },
  },
});
