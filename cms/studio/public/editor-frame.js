document.addEventListener("DOMContentLoaded", () => {
  const origin = location.origin;
  document.querySelectorAll("[data-jld-edit]").forEach((node) => {
    node.contentEditable = "true";
    node.spellcheck = true;
    node.addEventListener("focus", () =>
      parent.postMessage({ type: "select", key: node.dataset.jldEdit }, origin),
    );
    node.addEventListener("input", () =>
      parent.postMessage(
        { type: "change", key: node.dataset.jldEdit, value: node.innerHTML },
        origin,
      ),
    );
    node.addEventListener("paste", (event) => {
      event.preventDefault();
      document.execCommand(
        "insertText",
        false,
        event.clipboardData.getData("text/plain"),
      );
    });
  });
  document.addEventListener("click", (event) => {
    if (event.target.closest("a,button,input,form")) event.preventDefault();
    const node = event.target.closest(
      "[data-jld-edit-image],[data-jld-edit-background]",
    );
    if (node) {
      event.preventDefault();
      parent.postMessage(
        {
          type: "select",
          key: node.dataset.jldEditImage || node.dataset.jldEditBackground,
        },
        origin,
      );
    }
  });
  document.addEventListener("submit", (event) => event.preventDefault());
  addEventListener("message", (event) => {
    if (
      event.origin !== origin ||
      event.source !== parent ||
      event.data?.type !== "focus"
    )
      return;
    const key = event.data.key;
    if (!/^[a-f0-9]{20}$/.test(key)) return;
    const node = document.querySelector(
      `[data-jld-edit="${key}"],[data-jld-edit-image="${key}"],[data-jld-edit-background="${key}"]`,
    );
    node?.scrollIntoView({ block: "center", behavior: "smooth" });
    node?.focus();
  });
});
