type Product = { sku: string; brand: string; name: string; variant: string; image: string; collection: string; description: string; demo: boolean; priceCents: number; compareAtCents: number | null; available: number };
type Appointment = { id: number; token: string; starts_at: string; held_until: string; salon: string; depositCents: number };
type Order = { id: string; token: string; totalCents: number; expiresAt: string; salon: string; items: { sku: string; name: string; quantity: number; priceCents: number }[];
  appointment: { starts_at: string; name: string } | null;
  state: 'awaiting_payment' | 'payment_pending' | 'paid' | 'expired' | 'cancelled' };

const salon = document.querySelector<HTMLSelectElement>('#salon')!;
const offers = document.querySelector<HTMLInputElement>('#offers');
const collection = document.querySelector<HTMLSelectElement>('#collection');
const message = document.querySelector<HTMLParagraphElement>('#message')!;
const products = document.querySelector<HTMLUListElement>('#products');
const detail = document.querySelector<HTMLElement>('#product-detail');
const demo = document.querySelector<HTMLParagraphElement>('#demo-catalogue')!;
const cart = document.querySelector<HTMLDialogElement>('#store-cart')!;
const openCart = document.querySelector<HTMLButtonElement>('#open-cart')!;
const countLabel = document.querySelector<HTMLElement>('#cart-count')!;
const cartAnnouncement = document.querySelector<HTMLElement>('#cart-announcement')!;
const basket = document.querySelector<HTMLUListElement>('#basket')!;
const cartMessage = document.querySelector<HTMLParagraphElement>('#cart-message')!;
const appointmentMessage = document.querySelector<HTMLParagraphElement>('#appointment')!;
const pickSlot = document.querySelector<HTMLAnchorElement>('#pick-slot')!;
const total = document.querySelector<HTMLParagraphElement>('#total')!;
const submit = document.querySelector<HTMLButtonElement>('#order')!;
const pay = document.querySelector<HTMLButtonElement>('#pay')!;
const cancel = document.querySelector<HTMLButtonElement>('#cancel')!;
const currency = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const localTime = new Intl.DateTimeFormat('es-MX', { timeStyle: 'short', timeZone: 'America/Mexico_City' });
const appointmentTime = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Mexico_City' });
const savedOrderKey = 'jld-dev2-commerce-order';
const savedSlotKey = 'jld-dev2-railway-hold';
const savedCartKey = 'jld-dev2-basket';
const pageQuery = new URLSearchParams(location.search);
const booking = pageQuery.has('cita');
const selectedSku = pageQuery.get('sku');
if (booking) document.querySelector('#back-to-shop')?.setAttribute('href', '/tienda/?cita=1');
const format = (cents: number) => currency.format(cents / 100);
const quantities = new Map<string, number>();
let inventory: Product[] = [];
let enabled = false;
let stripe = false;
let current: Order | null = null;
let appointment: Appointment | null = null;
let working = false;
let loading = false;
let sequence = 0;
let timer = 0;

async function request(action: string, body?: object) {
  const query = new URLSearchParams({ action });
  if (action === 'catalog') query.set('salon', salon.value);
  const response = await fetch(`/api/commerce?${query}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'No pudimos consultar la tienda.');
  return data;
}

function button(label: string, handler: () => void, disabled = false) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.onclick = handler;
  element.disabled = disabled;
  return element;
}

function saveCart() {
  try { sessionStorage.setItem(savedCartKey, JSON.stringify({ salon: salon.value, lines: [...quantities] })); } catch {}
}

function canAdd(item: Product) {
  const count = quantities.get(item.sku) || 0;
  return !working && !loading && !current && count < Math.min(item.available, 10) && (count > 0 || quantities.size < 20);
}

function changeQuantity(item: Product, delta: number, refocus?: string) {
  if (delta > 0 && !canAdd(item)) return;
  const quantity = (quantities.get(item.sku) || 0) + delta;
  if (quantity > 0) quantities.set(item.sku, quantity);
  else quantities.delete(item.sku);
  saveCart();
  render();
  if (refocus) {
    const control = document.getElementById(refocus) as HTMLButtonElement | null;
    if (control && !control.disabled) control.focus();
    else if (cart.open) cart.querySelector<HTMLButtonElement>('#close-cart')?.focus();
    else openCart.focus();
  }
  cartAnnouncement.textContent = quantity ? `${item.name}: ${quantity} en el carrito.` : `${item.name} eliminado del carrito.`;
}

function textElement(tag: 'p' | 'h1' | 'h3' | 'span', text: string, className?: string) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function productLink(item: Product) {
  const params = new URLSearchParams({ sku: item.sku });
  if (booking) params.set('cita', '1');
  const link = document.createElement('a');
  link.href = `/tienda/producto/?${params}`;
  return link;
}

function productImage(item: Product, link = false, eager = !link) {
  const frame = link ? productLink(item) : document.createElement('div');
  frame.className = 'product-image';
  if (link) frame.setAttribute('aria-label', `Ver ${item.name}`);
  if (item.image) {
    const image = document.createElement('img');
    image.src = item.image;
    image.referrerPolicy = 'no-referrer';
    image.alt = link ? '' : item.name;
    image.loading = eager ? 'eager' : 'lazy';
    image.decoding = 'async';
    frame.append(image);
  }
  if (item.compareAtCents !== null) frame.append(textElement('span', 'Oferta', 'product-offer'));
  return frame;
}

function productInfo(item: Product, full: boolean) {
  const brand = item.brand === 'kerastase' ? 'Kérastase' : 'Jean Louis David';
  const title = textElement(full ? 'h1' : 'h3', item.name);
  if (!full) {
    const link = productLink(item);
    link.textContent = item.name;
    title.replaceChildren(link);
  }
  const price = textElement('p', `${format(item.priceCents)} MXN`, 'product-price');
  if (item.compareAtCents !== null) {
    const previous = document.createElement('del');
    previous.textContent = format(item.compareAtCents);
    price.prepend(previous, ' ');
  }
  const addId = `add-${item.sku}`;
  const add = button(item.available ? 'Agregar al carrito' : 'Agotado', () => changeQuantity(item, 1, addId), !canAdd(item));
  add.id = addId;
  add.className = full ? 'store-button store-primary' : 'store-button';
  add.setAttribute('aria-label', item.available ? `Agregar ${item.name} al carrito` : `${item.name} agotado`);
  const info = [textElement('p', [brand, item.collection].filter(Boolean).join(' · '), 'product-brand'), title];
  if (item.variant) info.push(textElement('p', item.variant, 'product-variant'));
  info.push(price);
  if (full && item.description) info.push(textElement('p', item.description, 'product-description'));
  if (full) info.push(textElement('p', item.available ? `Disponible en ${salon.selectedOptions[0]?.textContent}.` : 'Agotado en este salón.', 'product-stock'));
  return [...info, add];
}

function renderProducts() {
  const chosen = detail ? inventory.find((item) => item.sku === selectedSku) : undefined;
  const catalogue = inventory.filter((item) => (!offers?.checked || item.compareAtCents !== null) && (!collection?.value || item.collection === collection.value));
  products?.replaceChildren();
  detail?.replaceChildren();
  demo.hidden = detail ? !chosen?.demo : !catalogue.some((item) => item.demo);
  const bookingNotice = document.querySelector<HTMLElement>('#store-appointment')!;
  bookingNotice.hidden = !appointment && !current?.appointment;
  if (!loading) message.textContent = !enabled ? 'La tienda de prueba está pausada.' : detail
    ? chosen ? '' : 'Este producto no está disponible.'
    : catalogue.length ? '' : inventory.length ? 'No hay productos para estos filtros.' : 'El catálogo aún no está disponible.';
  if (chosen && detail) {
    const info = document.createElement('div');
    info.append(...productInfo(chosen, true));
    detail.append(productImage(chosen), info);
    document.title = `${chosen.name} · Jean Louis David México`;
  }
  for (const [index, item] of (products ? catalogue : []).entries()) {
    const card = document.createElement('li');
    card.className = 'product-card';
    card.append(productImage(item, true, index < 6), ...productInfo(item, false));
    products?.append(card);
  }
}

function render() {
  const locked = working || loading || Boolean(current);
  salon.disabled = working || Boolean(current) || Boolean(appointment);
  renderProducts();
  basket.replaceChildren();
  const lines = current?.items ?? inventory.filter((item) => quantities.has(item.sku)).map((item) => ({ ...item, quantity: quantities.get(item.sku)! }));
  countLabel.textContent = String(current?.items.reduce((count, item) => count + item.quantity, 0) ?? [...quantities.values()].reduce((sum, value) => sum + value, 0));
  for (const item of lines) {
    const row = document.createElement('li');
    row.append(textElement('span', `${item.quantity} × ${item.name}`), textElement('span', format(item.priceCents * item.quantity)));
    if (!current) {
      const product = inventory.find((entry) => entry.sku === item.sku)!;
      const actions = document.createElement('div');
      actions.className = 'basket-actions';
      const remove = button('−', () => changeQuantity(product, -1, remove.id), locked);
      remove.id = `remove-${item.sku}`;
      remove.setAttribute('aria-label', `Quitar una unidad de ${item.name}`);
      const add = button('+', () => changeQuantity(product, 1, add.id), !canAdd(product));
      add.id = `plus-${item.sku}`;
      add.setAttribute('aria-label', `Agregar una unidad de ${item.name}`);
      actions.append(remove, add);
      row.append(actions);
    }
    basket.append(row);
  }
  const slot = current?.appointment || appointment;
  appointmentMessage.hidden = !slot && (!booking || Boolean(current));
  appointmentMessage.textContent = slot ? `Cita de prueba · ${appointmentTime.format(new Date(slot.starts_at))}.`
    : 'El horario de prueba ya no está bloqueado.';
  pickSlot.hidden = !booking || Boolean(slot) || Boolean(current);
  if (appointment && !current) {
    const row = document.createElement('li');
    row.textContent = `Anticipo de prueba · ${format(appointment.depositCents)}`;
    basket.prepend(row);
  }
  total.hidden = !lines.length && !appointment;
  total.textContent = `Total ${format(current?.totalCents ?? lines.reduce((sum, item) => sum + item.priceCents * item.quantity, appointment?.depositCents ?? 0))} MXN`;
  const final = current && ['paid', 'expired', 'cancelled'].includes(current.state);
  if (current?.state === 'paid') cartMessage.textContent = 'Pago confirmado por Stripe en modo de prueba.';
  else if (current?.state === 'cancelled') cartMessage.textContent = 'Pedido cancelado.';
  else if (current?.state === 'expired') cartMessage.textContent = 'El pedido venció. Puedes iniciar otro.';
  else if (current?.state === 'payment_pending') cartMessage.textContent = 'Esperando confirmación de Stripe de prueba.';
  else if (current) cartMessage.textContent = `Pedido pendiente de pago. El stock se guarda hasta las ${localTime.format(new Date(current.expiresAt))} (Ciudad de México).`;
  else if (appointment) cartMessage.textContent = 'Puedes probar la cita con o sin productos.';
  else cartMessage.textContent = lines.length ? 'El precio y el stock se validan al crear el pedido.' : 'Agrega productos del catálogo.';
  submit.disabled = locked || (!appointment && (!enabled || !lines.length));
  submit.hidden = Boolean(current);
  pay.hidden = !stripe || !current || Boolean(final);
  pay.disabled = working || loading;
  cancel.hidden = !current;
  cancel.disabled = working || loading;
  cancel.textContent = final ? 'Cerrar pedido' : 'Cancelar pedido';
}

async function load() {
  const id = ++sequence;
  inventory = [];
  loading = true;
  render();
  message.textContent = 'Consultando catálogo…';
  try {
    const data = await request('catalog');
    if (id !== sequence) return;
    loading = false;
    enabled = data.enabled;
    stripe = data.stripeEnabled && location.hostname === 'jeanlouisdavid-git-dev2-olivier-steineur.vercel.app';
    inventory = data.products;
    if (collection) {
      const previous = collection.value;
      const names = [...new Set(inventory.map((item) => item.collection).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es-MX'));
      collection.replaceChildren(new Option('Todas', ''), ...names.map((name) => new Option(name, name)));
      if (names.includes(previous)) collection.value = previous;
    }
    for (const [sku, quantity] of quantities) {
      const available = inventory.find((item) => item.sku === sku)?.available ?? 0;
      if (!available) quantities.delete(sku);
      else if (quantity > available) quantities.set(sku, available);
    }
    saveCart();
    render();
  } catch (error) {
    if (id !== sequence) return;
    loading = false;
    enabled = false;
    render();
    message.textContent = (error as Error).message;
  }
}

function setOrder(order: Order | null) {
  window.clearTimeout(timer);
  current = order;
  if (order) {
    sessionStorage.setItem(savedOrderKey, JSON.stringify(order));
    if (order.state === 'awaiting_payment') {
      timer = window.setTimeout(() => { void refreshPayment(); }, Math.max(0, Date.parse(order.expiresAt) - Date.now()));
    }
    if (order.state === 'payment_pending') timer = window.setTimeout(() => { void refreshPayment(); }, 7000);
  } else sessionStorage.removeItem(savedOrderKey);
}

async function refreshPayment() {
  if (!current) return;
  if (working) { timer = window.setTimeout(() => { void refreshPayment(); }, 7000); return; }
  const order = current;
  try {
    const { payment } = await request('status', { id: order.id, token: order.token });
    if (current?.id !== order.id || working) return;
    setOrder({ ...order, ...payment });
    if (current?.state === 'paid' || current?.state === 'expired') await load();
    else render();
  } catch (error) {
    if (current?.id === order.id && !working) {
      cartMessage.textContent = (error as Error).message;
      timer = window.setTimeout(() => { void refreshPayment(); }, 20_000);
    }
  }
}

async function updateOrder() {
  if (working || loading) return;
  working = true;
  render();
  let errorMessage = '';
  try {
    if (current) {
      if (!['paid', 'expired', 'cancelled'].includes(current.state)) {
        await request('cancel', { id: current.id, token: current.token });
      }
      setOrder(null);
    } else {
      const lines = [...quantities].map(([sku, quantity]) => ({ sku, quantity }));
      const slot = appointment ? { id: appointment.id, token: appointment.token } : undefined;
      const data = await request('order', { salon: salon.value, lines, appointment: slot });
      setOrder(data.order);
      if (slot) {
        sessionStorage.removeItem(savedSlotKey);
        appointment = null;
      }
      quantities.clear();
      saveCart();
    }
  } catch (error) {
    errorMessage = (error as Error).message;
  } finally {
    working = false;
    await load();
    if (errorMessage) cartMessage.textContent = errorMessage;
  }
}

pay.onclick = async () => {
  if (!current || working || loading) return;
  working = true;
  render();
  let errorMessage = '';
  try {
    const data = await request('checkout', { id: current.id, token: current.token });
    setOrder({ ...current, ...data.payment });
    if (data.checkoutUrl) location.assign(data.checkoutUrl);
  } catch (error) {
    errorMessage = (error as Error).message;
  } finally {
    working = false;
    render();
    if (errorMessage) {
      await refreshPayment();
      cartMessage.textContent = errorMessage;
    }
  }
};

salon.onchange = () => { saveCart(); void load(); };
if (offers) {
  offers.checked = pageQuery.has('ofertas');
  offers.onchange = render;
}
if (collection) collection.onchange = render;
openCart.onclick = () => { if (!cart.open) cart.showModal(); };
document.querySelector<HTMLButtonElement>('#close-cart')!.onclick = () => cart.close();
submit.onclick = updateOrder;
cancel.onclick = updateOrder;
try {
  const savedCart = JSON.parse(sessionStorage.getItem(savedCartKey) || 'null');
  if (savedCart && ['santa-fe', 'polanco'].includes(savedCart.salon) && Array.isArray(savedCart.lines)) {
    salon.value = savedCart.salon;
    for (const [sku, quantity] of savedCart.lines.slice(0, 20)) {
      if (typeof sku === 'string' && Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 10) quantities.set(sku, quantity);
    }
  }
  const saved = JSON.parse(sessionStorage.getItem(savedOrderKey) || 'null') as Order | null;
  if (saved) {
    salon.value = saved.salon;
    setOrder(saved);
    if (pageQuery.has('stripe')) {
      history.replaceState(null, '', location.pathname);
      cart.showModal();
      void refreshPayment();
    }
  } else if (booking) {
    const slot = JSON.parse(sessionStorage.getItem(savedSlotKey) || 'null') as Appointment | null;
    if (slot && Date.parse(slot.held_until) > Date.now()) {
      appointment = slot;
      salon.value = slot.salon;
      window.setTimeout(() => {
        appointment = null;
        if (!working) render();
      }, Date.parse(slot.held_until) - Date.now());
    }
  }
} catch {}
void load();
