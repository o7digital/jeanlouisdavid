import { readFile, writeFile, readdir, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { editDocument, pageId } from "./content.mjs";

const cms = process.env.DIRECTUS_URL?.replace(/\/$/, "");
const token = process.env.DIRECTUS_READ_TOKEN;
export async function readCms(path) {
  if (!cms) return null;
  if (!token || token === "[SENSITIVE]")
    throw new Error(
      "DIRECTUS_READ_TOKEN is required when DIRECTUS_URL is configured.",
    );
  const response = await fetch(cms + path, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok)
    throw new Error(
      `Directus build request failed (${response.status}). Previous deployment must be retained.`,
    );
  const result = await response.json();
  if (result.errors) throw new Error("Directus returned an invalid response.");
  return result.data;
}
const records =
  (await readCms(
    "/items/site_pages?limit=-1&fields=id,path,published,revision",
  )) || [];
const pages = [];
const media = new Map();
for (const row of records)
  for (const value of Object.values(row.published || {})) {
    if (
      typeof value === "string" &&
      /^directus:\/\/[a-f0-9-]{36}$/i.test(value)
    )
      media.set(value, value.slice(11));
  }
await mkdir("dist/_cms", { recursive: true });
for (const [value, id] of media) {
  const response = await fetch(`${cms}/assets/${id}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`CMS image ${id} is unavailable.`);
  const extension = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/avif": "avif",
  }[response.headers.get("content-type")?.split(";")[0]];
  if (!extension) throw new Error(`CMS image ${id} has an unsupported format.`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
  const filename = `${id}.${hash}.${extension}`;
  await writeFile(`dist/_cms/${filename}`, bytes);
  media.set(value, `/_cms/${filename}`);
}
async function visit(directory) {
  for (const file of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, file.name);
    if (file.isDirectory()) {
      if (!["_astro", "wp-content", "wp-includes"].includes(file.name))
        await visit(path);
      continue;
    }
    if (file.name !== "index.html") continue;
    const route = path.slice("dist".length).replace(/index\.html$/, "");
    const html = await readFile(path, "utf8");
    const { entries } = editDocument(html);
    const row = records.find((r) => r.path === route);
    pages.push({
      id: pageId(route),
      path: route,
      locale: /^\/(en|fr)\//.exec(route)?.[1] || "es",
      title: entries.find((e) => e.key === "@title")?.value || route,
      html,
      entries,
    });
    if (row)
      await writeFile(
        path,
        editDocument(html, row.published || {}, {
          mediaUrl: (value) => media.get(value) || value,
        }).html,
      );
  }
}
await visit("dist");
await mkdir("cms/.snapshot", { recursive: true });
await writeFile("cms/.snapshot/pages.json", JSON.stringify(pages));
const revision = createHash("sha256")
  .update(
    JSON.stringify(
      records
        .map((r) => ({ id: r.id, published: r.published }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    ),
  )
  .digest("hex");
await writeFile(
  "dist/site-version.json",
  JSON.stringify({
    revision,
    builtAt: new Date().toISOString(),
    commit: process.env.VERCEL_GIT_COMMIT_SHA || null,
    pages: pages.length,
  }),
);
console.log(
  `Directus: ${pages.length} pages indexed, ${records.length} CMS records, ${media.size} media files.`,
);
