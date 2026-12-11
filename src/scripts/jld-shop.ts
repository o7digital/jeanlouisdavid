type Product = { sku: string; brand: string; name: string; variant: string; image: string; priceCents: number; compareAtCents: number | null; available: number };
type Appointment = { id: number; token: string; starts_at: string; held_until: string; salon: string; depositCents: number };
type Order = { id: string; token: string; totalCents: number; expiresAt: string; salon: string; items: { sku: string; name: string; quantity: number; priceCents: number }[];
  appointment: { starts_at: string; name: string } | null;
  state: 'awaiting_payment' | 'payment_pending' | 'paid' | 'expired' | 'cancelled' };

const salon = document.querySelector<HTMLSelectElement>('#salon')!;
const offers = document.querySelector<HTMLInputElement>('#offers')!;
const message = document.querySelector<HTMLParagraphElement>('#message')!;
const products = document.querySelector<HTMLUListElement>('#products')!;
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
const booking = new URLSearchParams(location.search).has('cita');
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

function render() {
  const available = inventory.filter((item) => !offers.checked || item.compareAtCents !== null);
  products.replaceChildren();
  if (!loading) message.textContent = !enabled ? 'La tienda de prueba está pausada.' : available.length ? '' : offers.checked
    ? 'No hay ofertas activas para este salón.' : 'El catálogo oficial aún no está disponible.';
  const locked = working || loading || Boolean(current);
  salon.disabled = working || Boolean(current) || Boolean(appointment);
  for (const item of available) {
    const card = document.createElement('li');
    if (item.image) {
      const image = document.createElement('img');
      image.src = item.image;
      image.referrerPolicy = 'no-referrer';
      image.alt = '';
      image.loading = 'lazy';
      card.append(image);
    }
    const brand = document.createElement('span');
    brand.className = 'product-brand';
    brand.textContent = item.brand === 'kerastase' ? 'Kérastase' : 'Jean Louis David';
    const name = document.createElement('h3');
    name.textContent = [item.name, item.variant].filter(Boolean).join(' · ');
    const price = document.createElement('p');
    if (item.compareAtCents !== null) {
      const previous = document.createElement('del');
      previous.textContent = format(item.compareAtCents);
      price.append(previous, ' ');
    }
    price.append(`${format(item.priceCents)} MXN`);
    const count = quantities.get(item.sku) || 0;
    const add = button(item.available ? 'Agregar' : 'Agotado', () => {
      quantities.set(item.sku, count + 1);
      render();
    }, locked || count >= Math.min(item.available, 10) || (!count && quantities.size >= 20));
    add.setAttribute('aria-label', `Agregar ${item.name}`);
    card.append(brand, name, price, add);
    products.append(card);
  }
  basket.replaceChildren();
  const lines = current?.items ?? inventory.filter((item) => quantities.has(item.sku)).map((item) => ({ ...item, quantity: quantities.get(item.sku)! }));
  for (const item of lines) {
    const row = document.createElement('li');
    row.append(`${item.quantity} × ${item.name}`);
    if (!current) {
      const remove = button('−', () => {
        if (item.quantity === 1) quantities.delete(item.sku);
        else quantities.set(item.sku, item.quantity - 1);
        render();
      }, locked);
      remove.setAttribute('aria-label', `Quitar una unidad de ${item.name}`);
      row.append(remove);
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
  pay.disabled = working;
  cancel.hidden = !current;
  cancel.disabled = working;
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
    for (const [sku, quantity] of quantities) {
      const available = inventory.find((item) => item.sku === sku)?.available ?? 0;
      if (!available) quantities.delete(sku);
      else if (quantity > available) quantities.set(sku, available);
    }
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
      message.textContent = (error as Error).message;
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
    }
  } catch (error) {
    errorMessage = (error as Error).message;
  } finally {
    working = false;
    await load();
    if (errorMessage) message.textContent = errorMessage;
  }
}

pay.onclick = async () => {
  if (!current || working) return;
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
      message.textContent = errorMessage;
    }
  }
};

salon.onchange = () => { quantities.clear(); void load(); };
offers.onchange = render;
submit.onclick = updateOrder;
cancel.onclick = updateOrder;
try {
  const saved = JSON.parse(sessionStorage.getItem(savedOrderKey) || 'null') as Order | null;
  if (saved) {
    salon.value = saved.salon;
    setOrder(saved);
    if (new URLSearchParams(location.search).has('stripe')) {
      history.replaceState(null, '', location.pathname);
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
