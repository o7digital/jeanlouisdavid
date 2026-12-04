import { initMarketingUi } from "/marketing-ui.js";
const $ = (id) => document.getElementById(id);
let modulesDirty = false,
  modulesReady = false;
addEventListener("jld:dirty", (event) => {
  modulesDirty = event.detail === true;
});
let pages = [],
  current = null,
  entries = [],
  pending = {},
  selected = null,
  media = [],
  choosing = false,
  busy = false;
const names = {
  "/": "Inicio",
  "/nosotros/": "Nosotros",
  "/sucursales/": "Sucursales",
  "/servicios/": "Servicios",
  "/promociones/": "Promociones y ofertas",
  "/contacto/": "Contacto",
  "/colecciones/": "Colecciones",
  "/privacidad/": "Privacidad",
};
function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function notice(text, error = false) {
  $("notice").textContent = text;
  $("notice").className = error ? "error" : "";
  $("notice").hidden = false;
}
async function api(path, method = "GET", data) {
  const r = await fetch(path, {
    method,
    headers: data ? { "Content-Type": "application/json" } : {},
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  const result = await r.json();
  if (!r.ok) {
    if (r.status === 401) {
      $("login-view").hidden = false;
      $("workspace").hidden = true;
    }
    throw new Error(result.error || "No se pudo completar la operación.");
  }
  return result;
}
function changed() {
  return Object.keys(pending).length > 0 || modulesDirty;
}
function view(name) {
  $("notice").hidden = true;
  for (const key of [
    "pages",
    "editor",
    "media",
    "guide",
    "promotions",
    "newsletters",
    "mindmap",
  ])
    $(key + "-view").hidden = key !== name;
  document
    .querySelectorAll("[data-view]")
    .forEach((b) => b.classList.toggle("active", b.dataset.view === name));
  dispatchEvent(new CustomEvent("jld:view", { detail: name }));
}
const pageName = (p) =>
  names[p.path.replace(/^\/(en|fr)(?=\/)/, "")] || p.title.split(" - ")[0];
function renderPages() {
  const list = pages.filter((p) => p.locale === $("locale").value);
  $("page-count").textContent = list.length;
  $("draft-count").textContent = pages.filter((p) => p.draft > 0).length;
  $("page-grid").replaceChildren();
  for (const p of list) {
    const card = node("button", undefined, "page-card"),
      art = node("div", p.thumbnail ? undefined : pageName(p), "page-card-art"),
      body = node("div", undefined, "page-card-body");
    if (p.thumbnail) {
      const image = node("img");
      image.src = "/media/" + p.thumbnail + "?width=600&height=280&fit=cover";
      image.alt = "";
      image.loading = "lazy";
      art.append(image);
    }
    body.append(
      node("h2", pageName(p)),
      node("code", p.path),
      node(
        "span",
        p.draft ? "Borrador pendiente" : "Listo para editar",
        "badge" + (p.draft ? " draft" : ""),
      ),
    );
    card.append(art, body);
    card.onclick = () => openPage(p.id).catch((e) => notice(e.message, true));
    $("page-grid").append(card);
  }
}
async function loadPages() {
  pages = await api("/api/pages");
  renderPages();
}
async function start() {
  try {
    const session = await api("/api/session");
    $("user-name").textContent = session.name;
    await loadPages();
    if (!modulesReady) {
      initMarketingUi({ api, notice, view, user: session.name });
      modulesReady = true;
    }
    $("login-view").hidden = true;
    $("workspace").hidden = false;
  } catch (e) {
    if (!$("workspace").hidden) notice(e.message, true);
  }
}
$("login").onsubmit = async (event) => {
  event.preventDefault();
  const button = event.target.querySelector("button");
  button.disabled = true;
  $("login-error").textContent = "";
  try {
    const data = new FormData(event.target);
    await api("/api/login", "POST", {
      email: data.get("email"),
      password: data.get("password"),
    });
    event.target.reset();
    await start();
  } catch (e) {
    $("login-error").textContent = e.message;
  } finally {
    button.disabled = false;
  }
};
$("logout").onclick = async () => {
  if (changed() && !confirm("Hay cambios sin guardar. ¿Cerrar sesión?")) return;
  await api("/api/logout", "POST", {});
  location.reload();
};
$("locale").onchange = renderPages;
document.querySelectorAll("[data-view]").forEach(
  (b) =>
    (b.onclick = async () => {
      if (
        changed() &&
        !confirm("Hay cambios sin guardar. ¿Salir de esta página?")
      )
        return;
      pending = {};
      view(b.dataset.view);
      if (b.dataset.view === "pages")
        await loadPages().catch((e) => notice(e.message, true));
      if (b.dataset.view === "media")
        await loadMedia().catch((e) => notice(e.message, true));
    }),
);
async function openPage(id) {
  if (changed() && !confirm("Hay cambios sin guardar. ¿Cambiar de página?"))
    return;
  current = await api("/api/pages/" + id);
  entries = current.entries;
  pending = {};
  selected = null;
  $("page-title").textContent = pageName(current);
  $("page-path").textContent =
    current.path + " · " + current.locale.toUpperCase();
  $("field-editor").hidden = true;
  $("field-search").value = "";
  renderFields();
  seoValues();
  reloadPreview();
  view("editor");
}
function reloadPreview() {
  $("preview").src = "/preview/" + current.id + "?v=" + current.revision;
}
function value(entry) {
  return (
    pending[entry.key] ??
    current.draft?.[entry.key] ??
    current.published?.[entry.key] ??
    entry.value
  );
}
function renderFields() {
  const query = $("field-search").value.toLowerCase();
  $("field-list").replaceChildren();
  for (const entry of entries.filter(
    (e) =>
      e.kind !== "seo" &&
      (e.value + " " + e.label + " " + e.kind).toLowerCase().includes(query),
  )) {
    const label =
      entry.kind === "text"
        ? entry.value.trim()
        : entry.kind === "link"
          ? "Enlace · " + entry.value
          : entry.kind === "attribute"
            ? "Texto alternativo / campo · " + entry.value
            : "Imagen · " + entry.label;
    const button = node("button", label);
    button.title = label;
    button.onclick = () => {
      select(entry.key);
      $("preview").contentWindow.postMessage(
        { type: "focus", key: entry.key },
        location.origin,
      );
    };
    $("field-list").append(button);
  }
}
function select(key) {
  selected = entries.find((e) => e.key === key);
  if (!selected) return;
  $("tab-content").click();
  $("field-editor").hidden = false;
  $("field-title").textContent =
    selected.kind === "text"
      ? "Editar texto"
      : selected.kind === "link"
        ? "Editar enlace"
        : selected.kind === "attribute"
          ? "Editar atributo"
          : "Cambiar imagen";
  $("field-label").textContent = selected.label;
  $("field-value").value = value(selected);
  $("choose-image").hidden = !["image", "background"].includes(selected.kind);
  $("rich-toolbar").hidden = selected.kind !== "text";
}
$("field-search").oninput = renderFields;
$("field-value").oninput = () => {
  if (selected) pending[selected.key] = $("field-value").value;
};
$("apply").onclick = () => {
  if (!selected) return;
  pending[selected.key] = $("field-value").value;
  notice("Cambio aplicado. Guarda el borrador para verlo en la página.");
};
document.querySelectorAll("[data-format]").forEach(
  (button) =>
    (button.onclick = () => {
      const textarea = $("field-value"),
        start = textarea.selectionStart,
        end = textarea.selectionEnd,
        tag = button.dataset.format;
      textarea.setRangeText(
        tag === "br"
          ? "<br>"
          : `<${tag}>${textarea.value.slice(start, end)}</${tag}>`,
        start,
        end,
        "select",
      );
      if (selected) pending[selected.key] = textarea.value;
      textarea.focus();
    }),
);
addEventListener("message", (event) => {
  if (
    event.origin !== location.origin ||
    event.source !== $("preview").contentWindow
  )
    return;
  if (event.data?.type === "select") select(event.data.key);
  if (
    event.data?.type === "change" &&
    entries.some((e) => e.key === event.data.key && e.kind === "text")
  ) {
    pending[event.data.key] = event.data.value;
    if (selected?.key === event.data.key)
      $("field-value").value = event.data.value;
  }
});
function seoValues() {
  $("seo-title").value = value(entries.find((e) => e.key === "@title"));
  $("seo-description").value = value(
    entries.find((e) => e.key === "@description"),
  );
  seoPreview();
}
function seoPreview() {
  $("search-title").textContent = $("seo-title").value;
  $("search-description").textContent = $("seo-description").value;
  $("title-length").textContent =
    $("seo-title").value.length + " caracteres · Recomendado: 50–60";
  $("description-length").textContent =
    $("seo-description").value.length + " caracteres · Recomendado: 140–160";
}
$("seo-title").oninput = seoPreview;
$("seo-description").oninput = seoPreview;
$("apply-seo").onclick = () => {
  pending["@title"] = $("seo-title").value;
  pending["@description"] = $("seo-description").value;
  notice("SEO aplicado al borrador. Pulsa Guardar borrador.");
};
$("tab-content").onclick = () => {
  $("content-panel").hidden = false;
  $("seo-panel").hidden = true;
  $("tab-content").classList.add("active");
  $("tab-seo").classList.remove("active");
};
$("tab-seo").onclick = () => {
  $("content-panel").hidden = true;
  $("seo-panel").hidden = false;
  $("tab-seo").classList.add("active");
  $("tab-content").classList.remove("active");
};
async function saving(action) {
  if (busy) return;
  busy = true;
  for (const id of ["save", "publish", "discard"]) $(id).disabled = true;
  try {
    if (action !== "discard" && changed()) {
      const result = await api("/api/pages/" + current.id, "PATCH", {
        revision: current.revision,
        changes: pending,
      });
      Object.assign(current, result);
      pending = {};
    }
    if (action === "publish") {
      const result = await api(
        "/api/pages/" + current.id + "/publish",
        "POST",
        { revision: current.revision },
      );
      Object.assign(current, result);
      await rebuild();
    } else if (action === "discard") {
      const result = await api(
        "/api/pages/" + current.id + "/discard",
        "POST",
        { revision: current.revision },
      );
      Object.assign(current, result);
      pending = {};
      notice("Borrador descartado.");
    } else notice("Borrador guardado. La web todavía no ha cambiado.");
    reloadPreview();
    await loadPages();
  } catch (e) {
    notice(e.message, true);
  } finally {
    busy = false;
    for (const id of ["save", "publish", "discard"]) $(id).disabled = false;
  }
}
$("save").onclick = () => saving("save");
$("publish").onclick = () => saving("publish");
$("discard").onclick = () => {
  if (confirm("¿Descartar todos los cambios de este borrador?"))
    saving("discard");
};
async function rebuild() {
  const result = await api("/api/rebuild", "POST", {});
  notice(result.message);
  const expected = result.revision;
  let attempts = 0;
  const poll = async () => {
    try {
      const status = await api("/api/publication");
      if (status.ready && status.revision === expected) {
        notice(
          "Vista previa actualizada y verificada. El dominio público mantiene su versión actual.",
        );
        return;
      }
    } catch {}
    if (++attempts < 30) setTimeout(poll, 10000);
    else
      notice(
        "Los cambios están guardados. La actualización no se ha podido confirmar. Puedes volver a pulsar Actualizar vista previa.",
        true,
      );
  };
  setTimeout(poll, 10000);
}
$("back").onclick = () => {
  if (changed() && !confirm("Hay cambios sin guardar. ¿Volver?")) return;
  pending = {};
  view("pages");
  loadPages().catch((e) => notice(e.message, true));
};
$("refresh").onclick = () => {
  if (changed()) {
    notice("Guarda el borrador antes de recargar la vista.", true);
    return;
  }
  reloadPreview();
};
document.querySelectorAll("[data-width]").forEach(
  (b) =>
    (b.onclick = () => {
      $("preview").style.width = b.dataset.width;
    }),
);
function mediaCard(item, picker) {
  const card = node("button", undefined, "media-card"),
    img = node("img");
  img.src = "/media/" + item.id + "?width=320&height=240&fit=cover";
  img.alt = item.title || "Imagen";
  img.loading = "lazy";
  card.append(img, node("span", item.title || "Imagen"));
  if (picker)
    card.onclick = () => {
      $("field-value").value = "directus://" + item.id;
      pending[selected.key] = "directus://" + item.id;
      $("media-dialog").close();
      notice("Imagen elegida. Guarda el borrador para verla en la página.");
    };
  else
    card.onclick = () =>
      notice(
        "Para usar esta imagen, abre una página y selecciona la fotografía que quieres cambiar.",
      );
  return card;
}
async function loadMedia() {
  media = await api("/api/media");
  $("media-grid").replaceChildren(...media.map((m) => mediaCard(m, false)));
}
$("choose-image").onclick = async () => {
  try {
    media = await api("/api/media");
    $("media-picker").replaceChildren(...media.map((m) => mediaCard(m, true)));
    $("media-dialog").showModal();
  } catch (e) {
    notice(e.message, true);
  }
};
$("close-media").onclick = () => $("media-dialog").close();
$("upload").onchange = async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) {
    notice("La imagen debe pesar menos de 10 MB.", true);
    return;
  }
  try {
    notice("Subiendo imagen…");
    const r = await fetch("/api/media", {
      method: "POST",
      headers: {
        "Content-Type": file.type,
        "X-File-Name": encodeURIComponent(file.name),
      },
      body: file,
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    notice("Imagen guardada en la biblioteca.");
    await loadMedia();
  } catch (e) {
    notice(e.message, true);
  }
  event.target.value = "";
};
addEventListener("beforeunload", (event) => {
  if (changed()) {
    event.preventDefault();
    event.returnValue = "";
  }
});
start();
