(() => {
  if (window.__jldMarketing) return;
  window.__jldMarketing = true;
  const base = "https://studio-dev-fda3d7e9.up.railway.app";
  const element = (tag, text, className) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (className) n.className = className;
    return n;
  };
  const loadOffers = async (section) => {
    try {
      const r = await fetch(
        base + "/public/promotions?locale=" + section.dataset.locale,
        { credentials: "omit" },
      );
      if (!r.ok) throw Error();
      const data = await r.json();
      let offers = data.promotions;
      if (section.dataset.featured === "true")
        offers = offers.filter((p) => p.featured).slice(0, 3);
      const grid = section.querySelector("[data-offers-grid]");
      grid.replaceChildren();
      for (const offer of offers) {
        const card = element("article", undefined, "jld-offer-card");
        if (offer.image) {
          const img = element("img");
          img.src = offer.image;
          img.alt = offer.title;
          img.loading = "lazy";
          card.append(img);
        }
        const body = element("div", undefined, "jld-offer-body");
        body.append(element("h3", offer.title), element("p", offer.summary));
        if (offer.html) {
          const content = element("div");
          content.innerHTML = offer.html;
          body.append(content);
        }
        if (offer.price !== null) {
          const price = element("p", undefined, "jld-offer-price");
          if (offer.original_price !== null)
            price.append(element("s", "$" + offer.original_price + " MXN "));
          price.append(element("strong", "$" + offer.price + " MXN"));
          body.append(price);
        }
        if (offer.coupon)
          body.append(
            element("p", "Código: " + offer.coupon, "jld-offer-code"),
          );
        if (offer.starts_on || offer.ends_on)
          body.append(
            element(
              "p",
              [offer.starts_on, offer.ends_on].filter(Boolean).join(" — "),
              "jld-offer-dates",
            ),
          );
        if (offer.terms)
          body.append(element("p", offer.terms, "jld-offer-terms"));
        if (offer.location && offer.location !== "all")
          body.append(element("p", offer.location, "jld-offer-dates"));
        if (offer.cta_url) {
          const link = element("a", offer.cta_label, "jld-offer-link");
          link.href = offer.cta_url;
          if (offer.cta_url.startsWith("http")) link.rel = "noopener";
          body.append(link);
        }
        card.append(body);
        grid.append(card);
      }
      section.querySelector("[data-offers-status]").textContent = offers.length
        ? ""
        : section.dataset.empty;
    } catch {
      section.querySelector("[data-offers-grid]").replaceChildren();
      section.querySelector("[data-offers-status]").textContent =
        section.dataset.empty;
    }
  };
  const start = () => {
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)document.querySelectorAll("[data-jld-promotions]").forEach(loadOffers);});
    document.querySelectorAll("[data-jld-promotions]").forEach((section) => {
      loadOffers(section);
      setInterval(() => {
        if (!document.hidden) loadOffers(section);
      }, 60000);
    });
    document.querySelectorAll("[data-jld-newsletter]").forEach((form) =>
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const button = form.querySelector("button"),
          status = form.querySelector("[data-newsletter-status]");
        button.disabled = true;
        const data = new FormData(form);
        try {
          const response = await fetch(base + "/public/newsletter/subscribe", {
            method: "POST",
            credentials: "omit",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: data.get("name"),
              email: data.get("email"),
              consent: data.get("consent") === "on",
              website: data.get("website"),
              locale: form.dataset.locale,
            }),
          });
          if (!response.ok) throw Error();
          form.reset();
          status.textContent = form.dataset.success;
        } catch {
          status.textContent = form.dataset.error;
        } finally {
          button.disabled = false;
        }
      }),
    );
  };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
