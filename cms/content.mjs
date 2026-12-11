import { createHash } from "node:crypto";
import { parse, parseFragment, serialize } from "parse5";

export const pageId = (path) =>
  createHash("sha256").update(`jld:${path}`).digest("hex").slice(0, 24);
export function mediaId(source) {
  const hex = createHash("sha256")
    .update("jld-media:" + source)
    .digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
export const attr = (node, name) =>
  node.attrs?.find((a) => a.name === name)?.value || "";
export function setAttr(node, name, value) {
  node.attrs ||= [];
  const found = node.attrs.find((a) => a.name === name);
  if (found) found.value = value;
  else node.attrs.push({ name, value });
}
const skip = new Set([
  "head",
  "script",
  "style",
  "noscript",
  "textarea",
  "select",
  "svg",
  "astro-island",
  "astro-slot",
  "template",
]);
const forbidden = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "template",
  "svg",
  "math",
]);
const allowed = new Set(["strong", "b", "em", "i", "u", "s", "br", "a"]);
export function safeUrl(value, image = false) {
  if (
    typeof value !== "string" ||
    value.length > 2000 ||
    /[\u0000-\u0020\u007f\\]/.test(value)
  )
    return false;
  if (image && /^directus:\/\/[a-f0-9-]{36}$/i.test(value)) return true;
  if (/^\/(?!\/)/.test(value) || value.startsWith("#")) return true;
  try {
    return (
      image ? ["https:"] : ["https:", "http:", "mailto:", "tel:"]
    ).includes(new URL(value).protocol);
  } catch {
    return false;
  }
}
export function cleanRichText(value) {
  if (typeof value !== "string" || value.length > 12000)
    throw new Error("El texto debe tener menos de 12 000 caracteres.");
  const fragment = parseFragment(value);
  function clean(parent) {
    parent.childNodes = (parent.childNodes || []).flatMap((node) => {
      if (node.nodeName === "#text") return [node];
      if (forbidden.has(node.tagName) || node.nodeName === "#comment")
        return [];
      clean(node);
      if (!allowed.has(node.tagName)) return node.childNodes || [];
      const href = attr(node, "href");
      node.attrs =
        node.tagName === "a" && safeUrl(href)
          ? [
              { name: "href", value: href },
              { name: "rel", value: "noopener" },
            ]
          : [];
      return [node];
    });
    for (const child of parent.childNodes) child.parentNode = parent;
  }
  clean(fragment);
  return serialize(fragment);
}
function youtubeId(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const host = url.hostname.replace(/^www\./, "");
    const id = host === "youtu.be" ? url.pathname.slice(1) :
      ["youtube.com", "youtube-nocookie.com"].includes(host) ?
        (url.pathname === "/watch" ? url.searchParams.get("v") : url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)$/)?.[1]) : null;
    return /^[A-Za-z0-9_-]{11}$/.test(id || "") ? id : null;
  } catch {
    return null;
  }
}

function replaceYoutubeEmbed(node, original, replacement) {
  for (const child of node.childNodes || []) {
    if (child.tagName === "script" && attr(child, "type") === "text/html" &&
        attr(child, "class").split(/\s+/).includes("av-video-tmpl")) {
      const template = parseFragment(child.childNodes.map((part) => part.value || "").join(""));
      replaceYoutubeEmbed(template, original, replacement);
      child.childNodes = [{ nodeName: "#text", value: serialize(template).replace(/<\/script/gi, "&lt;/script"), parentNode: child }];
    } else {
      if (child.tagName === "iframe") {
        for (const name of ["src", "data-src", "data-litespeed-src"]) {
          const value = attr(child, name);
          if (youtubeId(value) !== original) continue;
          const url = new URL(value);
          url.pathname = `/embed/${replacement}`;
          url.searchParams.delete("v");
          if (url.searchParams.get("playlist") === original) url.searchParams.set("playlist", replacement);
          setAttr(child, name, url.href);
        }
      }
      replaceYoutubeEmbed(child, original, replacement);
    }
  }
}

export function validateValue(entry, value) {
  if (entry.kind === "text") return cleanRichText(value);
  if (typeof value !== "string" || value.length > 4000)
    throw new Error("Valor demasiado largo.");
  if (["image", "background"].includes(entry.kind) && !safeUrl(value, true))
    throw new Error("Selecciona una imagen válida.");
  if (entry.kind === "link" && !safeUrl(value))
    throw new Error("Enlace no válido.");
  if (entry.kind === "video") {
    const id = youtubeId(value.trim());
    if (!id) throw new Error("Introduce un enlace HTTPS de YouTube válido.");
    return `https://youtu.be/${id}`;
  }
  if (["@title", "@description"].includes(entry.key) && /[<>]/.test(value))
    throw new Error("El SEO debe contener texto sin HTML.");
  return value;
}

export function editDocument(
  html,
  changes = {},
  { preview = false, mediaUrl = (value) => value } = {},
) {
  const doc = parse(html),
    entries = [],
    counts = new Map(),
    applied = new Set();
  let section = "Contenido";
  function entry(kind, source, node, attribute) {
    const identity = `${kind}:${source}`;
    const n = counts.get(identity) || 0;
    counts.set(identity, n + 1);
    const key = createHash("sha256")
      .update(`${identity}:${n}`)
      .digest("hex")
      .slice(0, 20);
    const item = {
      key,
      kind,
      value: source,
      label: section,
      ...(attribute ? { attribute } : {}),
    };
    entries.push(item);
    const changed = Object.hasOwn(changes, key);
    if (changed) applied.add(key);
    const value = changed ? validateValue(item, changes[key]) : source;
    if (kind === "text") {
      if (preview || changed) {
        const fragment = parseFragment(
          changed
            ? value
            : serialize({ nodeName: "#document-fragment", childNodes: [node] }),
        );
        if (preview) {
          const wrapper = parseFragment("<span></span>").childNodes[0];
          setAttr(wrapper, "data-jld-edit", key);
          setAttr(wrapper, "data-jld-kind", kind);
          wrapper.childNodes = fragment.childNodes;
          for (const child of wrapper.childNodes) child.parentNode = wrapper;
          return [wrapper];
        }
        return fragment.childNodes;
      }
    } else {
      if (preview) {
        setAttr(node, "data-jld-edit-" + kind, key);
      }
      if (changed) {
        const target = ["image", "background"].includes(kind)
          ? mediaUrl(value)
          : value;
        if (kind === "video") {
          replaceYoutubeEmbed(node, youtubeId(source), youtubeId(target));
          setAttr(node, attribute, target);
        } else if (kind === "background")
          setAttr(
            node,
            "style",
            attr(node, "style").replace(
              /url\(\s*(['"]?)(.*?)\1\s*\)/i,
              `url("${target}")`,
            ),
          );
        else setAttr(node, attribute, target);
        if (kind === "image") {
          node.attrs = node.attrs.filter(
            (a) =>
              ![
                "srcset",
                "data-srcset",
                "data-src",
                "data-lazy-src",
                "data-original",
              ].includes(a.name),
          );
          const picture = node.parentNode;
          if (picture?.tagName === "picture")
            picture.childNodes = picture.childNodes.filter(
              (n) => n.tagName !== "source",
            );
        }
      }
    }
    return [node];
  }
  function walk(node) {
    if (attr(node, "data-jld-managed") === "marketing") return;
    if (skip.has(node.tagName)) return;
    if (/^h[1-6]$/.test(node.tagName))
      section =
        (node.childNodes || [])
          .map((n) => n.value || "")
          .join("")
          .trim()
          .slice(0, 100) || section;
    const hasVideo = youtubeId(attr(node, "data-original_url")) &&
      attr(node, "class").split(/\s+/).includes("avia-video");
    if (hasVideo)
      entry("video", attr(node, "data-original_url"), node, "data-original_url");
    if (node.tagName === "img") {
      const source =
        attr(node, "data-src") ||
        attr(node, "data-lazy-src") ||
        attr(node, "src");
      if (safeUrl(source, true)) entry("image", source, node, "src");
      if (preview && !attr(node, "src").startsWith("directus:")) {
        if (attr(node, "data-src"))
          setAttr(node, "src", attr(node, "data-src"));
        if (attr(node, "data-srcset"))
          setAttr(node, "srcset", attr(node, "data-srcset"));
      }
    }
    if (node.tagName === "a" && safeUrl(attr(node, "href")))
      entry("link", attr(node, "href"), node, "href");
    if (node.tagName === "img")
      entry("attribute", attr(node, "alt"), node, "alt");
    if (
      ["input", "textarea"].includes(node.tagName) &&
      attr(node, "placeholder")
    )
      entry("attribute", attr(node, "placeholder"), node, "placeholder");
    const background = attr(node, "style").match(
      /url\(\s*(['"]?)(.*?)\1\s*\)/i,
    )?.[2];
    if (background && safeUrl(background, true))
      entry("background", background, node, "style");
    node.childNodes = (node.childNodes || []).flatMap((child) => {
      if (
        child.nodeName === "#text" &&
        child.value.trim() &&
        /[\p{L}\p{N}]/u.test(child.value)
      )
        return entry("text", child.value, child);
      walk(child);
      return [child];
    });
    for (const child of node.childNodes) child.parentNode = node;
    if (preview && hasVideo) {
      const button = parseFragment('<button type="button" class="jld-video-preview">Vídeo de YouTube · Editar enlace</button>').childNodes[0];
      setAttr(button, "data-jld-edit-video", attr(node, "data-jld-edit-video"));
      button.parentNode = node;
      node.childNodes.unshift(button);
    }
  }
  walk(doc);
  function seo(node) {
    const metaName = attr(node, "name") || attr(node, "property");
    if (
      node.tagName === "title" ||
      (node.tagName === "meta" &&
        [
          "description",
          "og:title",
          "twitter:title",
          "og:description",
          "twitter:description",
        ].includes(metaName))
    ) {
      const key =
        node.tagName === "title" || metaName.endsWith(":title")
          ? "@title"
          : "@description";
      const source =
        node.tagName === "title"
          ? node.childNodes.map((n) => n.value || "").join("")
          : attr(node, "content");
      if (!entries.some((e) => e.key === key))
        entries.push({
          key,
          kind: "seo",
          value: source,
          label: key === "@title" ? "Título SEO" : "Descripción SEO",
        });
      if (Object.hasOwn(changes, key)) {
        const value = validateValue({ key, kind: "seo" }, changes[key]);
        applied.add(key);
        if (node.tagName === "title")
          node.childNodes = [{ nodeName: "#text", value, parentNode: node }];
        else setAttr(node, "content", value);
      }
    }
    for (const child of node.childNodes || []) seo(child);
  }
  seo(doc);
  if (
    Object.hasOwn(changes, "@title") ||
    Object.hasOwn(changes, "@description")
  ) {
    const oldTitle = entries.find((e) => e.key === "@title")?.value;
    const oldDescription = entries.find((e) => e.key === "@description")?.value;
    function updateSchema(value) {
      if (Array.isArray(value)) {
        value.forEach(updateSchema);
        return;
      }
      if (!value || typeof value !== "object") return;
      for (const [key, item] of Object.entries(value)) {
        if (
          ["name", "headline"].includes(key) &&
          item === oldTitle &&
          Object.hasOwn(changes, "@title")
        )
          value[key] = changes["@title"];
        else if (
          key === "description" &&
          item === oldDescription &&
          Object.hasOwn(changes, "@description")
        )
          value[key] = changes["@description"];
        else updateSchema(item);
      }
    }
    function schemas(node) {
      if (
        node.tagName === "script" &&
        attr(node, "type") === "application/ld+json"
      ) {
        try {
          const data = JSON.parse(
            node.childNodes.map((n) => n.value || "").join(""),
          );
          updateSchema(data);
          node.childNodes = [
            {
              nodeName: "#text",
              value: JSON.stringify(data).replace(/</g, "\\u003c"),
              parentNode: node,
            },
          ];
        } catch {
          /* Preserve existing unparseable legacy schema. */
        }
      }
      for (const child of node.childNodes || []) schemas(child);
    }
    schemas(doc);
  }
  const missing = Object.keys(changes).filter((key) => !applied.has(key));
  if (missing.length)
    throw new Error(
      `El contenido ya no coincide con esta versión del sitio: ${missing.join(", ")}.`,
    );
  return { html: serialize(doc), entries };
}

export function previewDocument(html, changes, site, mediaUrl, origin) {
  const edited = editDocument(html, changes, { preview: true, mediaUrl });
  const doc = parse(edited.html);
  function strip(node) {
    node.childNodes = (node.childNodes || []).filter(
      (n) =>
        !(forbidden.has(n.tagName) && n.tagName !== "style") &&
        !["base", "noscript", "astro-island"].includes(n.tagName) &&
        !(n.tagName === "meta" && attr(n, "http-equiv")) &&
        !(
          n.tagName === "link" &&
          ["modulepreload", "preload", "prefetch"].includes(attr(n, "rel"))
        ),
    );
    for (const child of node.childNodes) {
      if (child.attrs)
        child.attrs = child.attrs.filter(
          (a) =>
            !/^on/i.test(a.name) &&
            ![
              "srcdoc",
              "action",
              "formaction",
              "autofocus",
              "target",
              "nonce",
            ].includes(a.name),
        );
      if (
        child.tagName === "link" &&
        attr(child, "rel") === "stylesheet" &&
        attr(child, "href").startsWith("/_astro/")
      )
        setAttr(child, "href", origin + "/site-assets" + attr(child, "href"));
      if (
        child.tagName === "link" &&
        attr(child, "rel") === "stylesheet" &&
        attr(child, "href") === "/marketing-site.css"
      )
        setAttr(child, "href", origin + "/site-assets/marketing-site.css");
      strip(child);
    }
  }
  strip(doc);
  const head = doc.childNodes
    .find((n) => n.tagName === "html")
    .childNodes.find((n) => n.tagName === "head");
  const extra = parseFragment(
    `<base href="${site}"><meta name="robots" content="noindex,nofollow"><style>[data-jld-edit]{cursor:text;outline:1px dashed #00805a;outline-offset:3px}[data-jld-edit]:hover,[data-jld-edit]:focus{outline:2px solid #00805a;background:#d1fae5;color:#111}[data-jld-edit-image],[data-jld-edit-background],[data-jld-edit-video]{cursor:pointer;outline:2px solid #2563eb;outline-offset:2px}[data-jld-edit-image]:hover,[data-jld-edit-background]:hover,[data-jld-edit-video]:hover{outline-width:4px}.jld-video-preview{display:block;position:absolute;z-index:2;left:1rem;top:1rem;padding:.6rem 1rem;background:#eaf1ff;color:#153d89;border:2px solid #2563eb;border-radius:6px;font:600 15px system-ui}html{scroll-behavior:auto!important}*{animation:none!important;transition:none!important}.avia-slideshow-inner>li{visibility:visible!important;opacity:1!important}.avia-slideshow-inner>li:not(:first-child){display:none!important}.avia-slideshow-inner{min-height:450px}a{cursor:pointer}body{overflow-x:hidden}</style><script src="${origin}/editor-frame.js" defer></script>`,
  );
  head.childNodes.unshift(extra.childNodes.shift());
  head.childNodes.push(...extra.childNodes);
  return serialize(doc);
}
