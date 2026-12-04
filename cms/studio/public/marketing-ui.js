const $ = (id) => document.getElementById(id);
const element = (tag, text, className) => {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (className) n.className = className;
  return n;
};
const month = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
  })
    .format(new Date())
    .slice(0, 7);
const freshPromotion = () => ({
  title: "",
  locale: "es",
  kind: "promotion",
  summary: "",
  html: "",
  image: "",
  starts_on: "",
  ends_on: "",
  price: null,
  original_price: null,
  coupon: "",
  terms: "",
  location: "all",
  cta_label: "Reservar cita",
  cta_url: "https://wa.me/525591856623",
  featured: false,
});
const freshNewsletter = () => ({
  title: "",
  month: month(),
  locale: "es",
  subject: "",
  preheader: "",
  headline: "",
  html: "",
  hero: "",
  cta_label: "Reservar cita",
  cta_url: "https://wa.me/525591856623",
  promotion_ids: [],
});
export function initMarketingUi({ api, notice, view, user }) {
  let offer = null,
    campaign = null,
    offers = [],
    campaigns = [],
    subscribers = [],
    dirty = false,
    map = null,
    active = "",
    imageField = null;
  const mark = (value) => {
    dirty = value;
    dispatchEvent(new CustomEvent("jld:dirty", { detail: value }));
  };
  const task = (fn) => async (event) => {
    event?.preventDefault();
    try {
      await fn(event);
    } catch (error) {
      notice(error.message, true);
    }
  };
  function formValues(id) {
    const form = $(id),
      data = {};
    for (const input of form.elements)
      if (input.name)
        data[input.name] =
          input.type === "checkbox" ? input.checked : input.value;
    return data;
  }
  function populate(id, payload) {
    const form = $(id);
    for (const input of form.elements)
      if (input.name) {
        if (input.type === "checkbox")
          input.checked = payload[input.name] === true;
        else input.value = payload[input.name] ?? "";
      }
    form.querySelector("[data-rich]").innerHTML = payload.html || "";
    updateImagePreview(id === "offer-form" ? "offer-image" : "campaign-hero");
  }
  function updateImagePreview(id) {
    const host = $(id + "-preview"),
      value = $(id).value;
    host.replaceChildren();
    if (value) {
      const img = element("img");
      img.src = value.startsWith("https://")
        ? value
        : "/media/" + value + "?width=900";
      img.alt = "Imagen seleccionada";
      host.append(img);
    } else host.append(element("p", "Sin imagen seleccionada"));
  }
  function payload(id) {
    const data = formValues(id);
    data.html = $(id).querySelector("[data-rich]").innerHTML;
    return data;
  }
  function stamp(row) {
    if (!row.id) return "Nuevo borrador";
    if (!row.publication) return "Borrador privado";
    return row.publication.revision === row.revision
      ? "Publicado · versión " + row.revision
      : "Cambios sin publicar";
  }
  function buttons(kind, row) {
    const prefix = kind === "promotions" ? "offer" : "campaign";
    $(prefix + "-status").textContent = stamp(row);
    for (const action of ["publish", "delete"])
      $(prefix + "-" + action).disabled = !row.id;
    $(prefix + "-unpublish").hidden = !row.publication;
    if (prefix === "campaign") {
      $("campaign-public-link").hidden = !row.publication;
      $("campaign-export").hidden = !row.publication;
      if (row.id) {
        $("campaign-public-link").href = "/newsletter/" + row.id;
        $("campaign-export").href = "/api/newsletters/" + row.id + "/export";
      }
    }
  }
  async function loadOffers() {
    offers = await api("/api/promotions");
    $("offers-list").replaceChildren();
    for (const row of offers) {
      const b = element("button", undefined, "record-card");
      b.append(
        element("strong", row.title),
        element("small", row.locale.toUpperCase() + " · " + stamp(row)),
      );
      b.onclick = () => openOffer(row);
      $("offers-list").append(b);
    }
    if (!offers.length)
      $("offers-list").append(
        element("p", "Crea tu primera promoción u oferta."),
      );
  }
  function openOffer(row) {
    if (dirty && !confirm("¿Descartar cambios sin guardar?")) return;
    offer = row || { revision: 0, payload: freshPromotion() };
    populate("offer-form", offer.payload);
    buttons("promotions", offer);
    $("offer-editor").hidden = false;
    mark(false);
  }
  async function saveOffer() {
    const saved = await api("/api/promotions", "POST", {
      id: offer.id,
      revision: offer.revision,
      payload: payload("offer-form"),
    });
    offer = { ...saved, publication: offer.publication };
    mark(false);
    await loadOffers();
    buttons("promotions", offer);
    notice("Promoción guardada como borrador.");
  }
  $("offer-new").onclick = () => openOffer();
  $("offer-form").onsubmit = task(saveOffer);
  for (const action of ["publish", "unpublish", "delete"])
    $("offer-" + action).onclick = task(async () => {
      if (action === "delete" && !confirm("¿Eliminar este borrador?")) return;
      if (dirty) await saveOffer();
      await api("/api/promotions/" + offer.id + "/" + action, "POST", {
        revision: offer.revision,
      });
      notice(
        action === "publish"
          ? "Promoción publicada. Se muestra en sus fechas de validez."
          : action === "unpublish"
            ? "Promoción retirada del sitio."
            : "Borrador eliminado.",
      );
      await loadOffers();
      if (action === "delete") {
        $("offer-editor").hidden = true;
        offer = null;
      } else {
        offer = offers.find((r) => r.id === offer.id);
        buttons("promotions", offer);
      }
    });
  async function pickImage(field) {
    imageField = field;
    const media = await api("/api/media");
    $("marketing-media-grid").replaceChildren();
    for (const item of media) {
      const b = element("button", undefined, "media-card"),
        img = element("img");
      img.src = "/media/" + item.id + "?width=320&height=240&fit=cover";
      img.alt = item.title || "Imagen";
      img.loading = "lazy";
      b.append(img, element("span", item.title || "Imagen"));
      b.onclick = () => {
        $(imageField).value = item.id;
        updateImagePreview(imageField);
        $("marketing-media").close();
        mark(true);
      };
      $("marketing-media-grid").append(b);
    }
    $("marketing-media").showModal();
  }
  $("offer-image-picker").onclick = task(() => pickImage("offer-image"));
  $("campaign-image-picker").onclick = task(() => pickImage("campaign-hero"));
  $("marketing-media-close").onclick = () => $("marketing-media").close();
  async function loadCampaigns() {
    campaigns = await api("/api/newsletters");
    $("campaign-list").replaceChildren();
    for (const row of campaigns) {
      const b = element("button", undefined, "record-card");
      b.append(
        element("small", row.payload.month + " · " + row.locale.toUpperCase()),
        element("strong", row.title),
        element("small", stamp(row)),
      );
      b.onclick = () => openCampaign(row);
      $("campaign-list").append(b);
    }
    if (!campaigns.length)
      $("campaign-list").append(
        element("p", "Añade un mes y prepara tu primera newsletter."),
      );
  }
  async function promotionChoices(selected) {
    const list = await api("/api/promotions");
    $("campaign-offers").replaceChildren();
    for (const row of list.filter((r) => r.publication)) {
      const label = element("label", undefined, "check-row"),
        box = element("input");
      box.type = "checkbox";
      box.value = row.id;
      box.checked = selected.includes(row.id);
      box.onchange = () => mark(true);
      label.append(
        box,
        document.createTextNode(row.title + " · " + row.locale.toUpperCase()),
      );
      $("campaign-offers").append(label);
    }
    if (!$("campaign-offers").childNodes.length)
      $("campaign-offers").append(
        element("p", "Publica una promoción para añadirla a la newsletter."),
      );
  }
  async function openCampaign(row) {
    if (dirty && !confirm("¿Descartar cambios sin guardar?")) return;
    campaign = row || { revision: 0, payload: freshNewsletter() };
    populate("campaign-form", campaign.payload);
    buttons("newsletters", campaign);
    $("campaign-editor").hidden = false;
    await promotionChoices(campaign.payload.promotion_ids || []);
    $("newsletter-preview").removeAttribute("src");
    mark(false);
  }
  async function saveCampaign() {
    const value = payload("campaign-form");
    value.promotion_ids = [
      ...$("campaign-offers").querySelectorAll("input:checked"),
    ].map((i) => i.value);
    const saved = await api("/api/newsletters", "POST", {
      id: campaign.id,
      revision: campaign.revision,
      payload: value,
    });
    campaign = { ...saved, publication: campaign.publication };
    mark(false);
    await loadCampaigns();
    buttons("newsletters", campaign);
    $("newsletter-preview").src =
      "/api/newsletters/" + campaign.id + "/preview?v=" + campaign.revision;
    notice("Newsletter guardada. El borrador es privado.");
  }
  $("campaign-new").onclick = task(() => openCampaign());
  $("campaign-form").onsubmit = task(saveCampaign);
  for (const action of ["publish", "unpublish", "delete"])
    $("campaign-" + action).onclick = task(async () => {
      if (action === "delete" && !confirm("¿Eliminar este borrador?")) return;
      if (dirty) await saveCampaign();
      await api("/api/newsletters/" + campaign.id + "/" + action, "POST", {
        revision: campaign.revision,
      });
      notice(
        action === "publish"
          ? "Versión web publicada. Ya puedes compartir el enlace y exportar el HTML."
          : action === "unpublish"
            ? "Versión web retirada."
            : "Borrador eliminado.",
      );
      await loadCampaigns();
      if (action === "delete") {
        $("campaign-editor").hidden = true;
        campaign = null;
      } else {
        campaign = campaigns.find((r) => r.id === campaign.id);
        buttons("newsletters", campaign);
      }
    });
  $("campaign-preview").onclick = task(async () => {
    if (dirty || !campaign.id) await saveCampaign();
    $("newsletter-preview").src =
      "/api/newsletters/" + campaign.id + "/preview?v=" + Date.now();
  });
  $("campaign-duplicate").onclick = task(async () => {
    if (!campaign) return;
    const value = {
      ...payload("campaign-form"),
      title: payload("campaign-form").title + " · copia",
    };
    mark(false);
    await openCampaign({
      revision: 0,
      payload: {
        ...value,
        promotion_ids: campaign.payload.promotion_ids || [],
      },
    });
    mark(true);
  });
  async function loadSubscribers() {
    subscribers = await api("/api/subscribers");
    $("subscriber-count").textContent = subscribers.filter(
      (s) => s.subscribed,
    ).length;
    $("subscribers-body").replaceChildren();
    for (const s of subscribers) {
      const tr = element("tr");
      tr.append(
        element("td", s.name || "—"),
        element("td", s.email),
        element("td", s.locale.toUpperCase()),
        element("td", s.subscribed ? "Activo" : "Baja"),
      );
      $("subscribers-body").append(tr);
    }
  }
  $("subscriber-form").onsubmit = task(async () => {
    const p = formValues("subscriber-form");
    await api("/api/subscribers", "POST", p);
    $("subscriber-form").reset();
    await loadSubscribers();
    notice("Suscriptor registrado con su consentimiento.");
  });
  $("subscriber-csv").onclick = () => {
    const quote = (v) => {
      const text = String(v ?? "");
      return (
        '"' +
        (/^[=+\-@\t\r]/.test(text) ? "'" : "") +
        text.replaceAll('"', '""') +
        '"'
      );
    };
    const csv =
      "\ufeffNombre,Email,Idioma,Estado,Consentimiento\r\n" +
      subscribers
        .map((s) =>
          [
            s.name,
            s.email,
            s.locale,
            s.subscribed ? "Activo" : "Baja",
            s.consent_at,
          ]
            .map(quote)
            .join(","),
        )
        .join("\r\n");
    const blob = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = element("a");
    a.href = blob;
    a.download = "jld-suscriptores.csv";
    a.click();
    URL.revokeObjectURL(blob);
  };
  async function mailStatus() {
    const state = await api("/api/newsletter/mail");
    $("mail-state").textContent = state.connected
      ? "Conectado: " + state.email
      : "Conecta tu buzón Olivia One para enviar newsletters a tus suscriptores.";
    $("mail-connect-form").hidden = state.connected;
    $("mail-disconnect").hidden = !state.connected;
  }
  $("mail-connect-form").onsubmit = task(async () => {
    const data = formValues("mail-connect-form");
    try {
      await api("/api/newsletter/mail/connect", "POST", data);
    } finally {
      $("mail-connect-form").elements.password.value = "";
    }
    await mailStatus();
    notice("Buzón conectado.");
  });
  $("mail-disconnect").onclick = task(async () => {
    await api("/api/newsletter/mail/disconnect", "POST", {});
    await mailStatus();
  });
  $("campaign-send").onclick = task(async () => {
    if (
      dirty ||
      !campaign?.publication ||
      campaign.publication.revision !== campaign.revision
    )
      throw new Error("Publica la versión web actual antes de enviar.");
    await loadSubscribers();
    $("send-recipients").replaceChildren();
    for (const s of subscribers.filter((s) => s.subscribed)) {
      const label = element("label", undefined, "check-row"),
        input = element("input");
      input.type = "checkbox";
      input.value = s.id;
      label.append(
        input,
        document.createTextNode((s.name || s.email) + " · " + s.email),
      );
      $("send-recipients").append(label);
    }
    await mailStatus();
    $("newsletter-send-dialog").showModal();
  });
  $("send-close").onclick = () => $("newsletter-send-dialog").close();
  $("send-confirm").onclick = task(async () => {
    const ids = [...$("send-recipients").querySelectorAll("input:checked")].map(
      (i) => i.value,
    );
    if (!ids.length) throw new Error("Selecciona al menos un suscriptor.");
    if (
      !confirm(
        "¿Enviar «" +
          campaign.payload.subject +
          "» a " +
          ids.length +
          " suscriptor(es)?",
      )
    )
      return;
    $("send-confirm").disabled = true;
    try {
      const result = await api(
        "/api/newsletters/" + campaign.id + "/send",
        "POST",
        { revision: campaign.revision, subscriberIds: ids, confirm: true },
      );
      notice(
        result.confirmed
          ? "Envíos confirmados."
          : "Hay envíos sin confirmar. Revisa Enviados en Olivia One antes de continuar.",
        !result.confirmed,
      );
      $("newsletter-send-dialog").close();
    } finally {
      $("send-confirm").disabled = false;
    }
  });
  const formatting = (button) => {
    const target = document.querySelector(
      "#" + button.dataset.richTarget + " [data-rich]",
    );
    target.focus();
    let value = null;
    if (button.dataset.command === "createLink") {
      value = prompt("Enlace HTTPS");
      if (!value || !/^https:\/\//.test(value)) return;
    }
    document.execCommand(button.dataset.command, false, value);
    mark(true);
  };
  document
    .querySelectorAll("[data-command]")
    .forEach((b) => (b.onclick = () => formatting(b)));
  for (const id of ["offer-form", "campaign-form"]) {
    $(id).addEventListener("input", () => mark(true));
    const rich = $(id).querySelector("[data-rich]");
    rich.addEventListener("paste", (event) => {
      event.preventDefault();
      document.execCommand(
        "insertText",
        false,
        event.clipboardData.getData("text/plain"),
      );
    });
  }
  async function mountMap() {
    const { mountMindMap } = await import("/mindmap.js");
    map?.destroy();
    map = mountMindMap($("mindmap-host"), {
      brand: "Jean Louis David México",
      language: "es",
      topics: [
        "Promociones y ofertas",
        "Newsletter y tendencias",
        "Experiencia de salón",
      ],
      authors: [user || "Equipo JLD"],
      editorLinks: [
        { label: "Preparar newsletter", href: "/\u0023newsletters" },
        { label: "Preparar promoción", href: "/\u0023promotions" },
      ],
      onDirty: mark,
      transport: (path, body, method) =>
        api(
          "/api/editorial/" + path,
          method || (body === undefined ? "GET" : "POST"),
          body,
        ),
    });
  }
  addEventListener("jld:view", (event) => {
    const name = event.detail;
    if (active && active !== name) mark(false);
    if (active === "mindmap" && name !== "mindmap") {
      map?.destroy();
      map = null;
    }
    active = name;
    if (!["promotions", "newsletters", "mindmap"].includes(name)) return;
    mark(false);
    void (async () => {
      if (name === "promotions") {
        $("offer-editor").hidden = true;
        await loadOffers();
      }
      if (name === "newsletters") {
        $("campaign-editor").hidden = true;
        await Promise.all([loadCampaigns(), loadSubscribers()]);
      }
      if (name === "mindmap") await mountMap();
    })().catch((e) => notice(e.message, true));
  });
  addEventListener("hashchange", () => {
    const target = location.hash.slice(1);
    if (["promotions", "newsletters", "mindmap"].includes(target)) view(target);
  });
  const target = location.hash.slice(1);
  if (["promotions", "newsletters", "mindmap"].includes(target)) view(target);
}
