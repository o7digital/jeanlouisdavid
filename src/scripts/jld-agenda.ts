export {};

type Slot = { id: number; starts_at: string; ends_at: string };
type Hold = Slot & { token: string; held_until: string; salon: string; service: string; depositCents: number };

const form = document.querySelector<HTMLFormElement>('#availability')!;
const monthTitle = document.querySelector<HTMLHeadingElement>('#month-title')!;
const days = document.querySelector<HTMLTableSectionElement>('#month-days')!;
const selectedDate = document.querySelector<HTMLParagraphElement>('#selected-date')!;
const result = document.querySelector<HTMLParagraphElement>('#result')!;
const slots = document.querySelector<HTMLUListElement>('#slots')!;
const holdPanel = document.querySelector<HTMLElement>('#hold')!;
const holdInfo = document.querySelector<HTMLParagraphElement>('#hold-info')!;
const release = document.querySelector<HTMLButtonElement>('#release')!;

const timeZone = 'America/Mexico_City';
const mexicoDay = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone });
const fullDate = new Intl.DateTimeFormat('es-MX', { dateStyle: 'full', timeZone: 'UTC' });
const monthName = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const hour = new Intl.DateTimeFormat('es-MX', { timeStyle: 'short', timeZone });
const oneDay = 86_400_000;
const key = 'jld-dev2-railway-hold';
const arrowOffsets = new Map([['ArrowLeft', -1], ['ArrowRight', 1], ['ArrowUp', -7], ['ArrowDown', 7]]);

const toDay = (date: Date) => Date.parse(`${mexicoDay.format(date)}T00:00:00Z`);
const firstOfMonth = (day: number, offset = 0) => {
  const date = new Date(day);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1);
};
let selected = toDay(new Date());
let available = new Map<number, Slot[]>();
let current: Hold | null = null;
let timer = 0;
let sequence = 0;
let loading = false;
let working = false;
let errorMessage = '';

async function request<T>(path = '', body?: object): Promise<T> {
  const response = await fetch('/api/agenda' + path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : {});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'No pudimos consultar la agenda.');
  return data;
}

function choose(day: number, focusDay = false) {
  selected = day;
  renderCalendar(focusDay);
  renderSlots();
}

function renderCalendar(focusDay = false) {
  const month = firstOfMonth(selected);
  const nextMonth = firstOfMonth(selected, 1);
  const today = toDay(new Date());
  const label = monthName.format(month);
  if (monthTitle.textContent !== label) monthTitle.textContent = label;
  days.replaceChildren();
  const leading = (new Date(month).getUTCDay() + 6) % 7;
  let focusTarget: HTMLButtonElement | undefined;
  for (let week = month - leading * oneDay; week < nextMonth; week += 7 * oneDay) {
    const row = days.insertRow();
    for (let column = 0; column < 7; column++) {
      const day = week + column * oneDay;
      const cell = row.insertCell();
      if (day < month || day >= nextMonth) continue;
      const count = available.get(day)?.length ?? 0;
      const isSelected = day === selected;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = count ? 'day day-available' : 'day';
      button.tabIndex = isSelected ? 0 : -1;
      button.setAttribute('aria-pressed', String(isSelected));
      if (day === today) button.setAttribute('aria-current', 'date');
      button.setAttribute('aria-label', `${fullDate.format(day)}${count ? `, ${count} ${count === 1 ? 'horario' : 'horarios'}` : ''}`);
      button.textContent = String(new Date(day).getUTCDate());
      if (count) {
        const indicator = document.createElement('span');
        indicator.className = 'day-count';
        indicator.setAttribute('aria-hidden', 'true');
        indicator.textContent = count === 1 ? '1 horario' : `${count} horarios`;
        button.append(indicator);
      }
      button.onclick = () => choose(day, true);
      button.onkeydown = (event) => {
        const offset = arrowOffsets.get(event.key);
        if (offset === undefined) return;
        event.preventDefault();
        choose(day + offset * oneDay, true);
      };
      cell.append(button);
      if (isSelected) focusTarget = button;
    }
  }
  if (focusDay) focusTarget?.focus();
}

function renderSlots() {
  selectedDate.textContent = fullDate.format(selected);
  slots.replaceChildren();
  const daySlots = available.get(selected) ?? [];
  if (loading) { result.textContent = 'Consultando horarios…'; return; }
  if (errorMessage) { result.textContent = errorMessage; return; }
  if (current) { result.textContent = 'Ya tienes un horario bloqueado.'; return; }
  result.textContent = daySlots.length ? 'Elige un horario.' : 'No hay horarios para este día.';
  for (const slot of daySlots) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.disabled = working;
    button.textContent = `${hour.format(new Date(slot.starts_at))} – ${hour.format(new Date(slot.ends_at))}`;
    button.onclick = () => void reserve(slot.id);
    item.append(button);
    slots.append(item);
  }
}

function openMonth(offset: number) {
  const first = firstOfMonth(selected, offset);
  const next = firstOfMonth(first, 1);
  const firstAvailable = [...available.keys()].find((day) => day >= first && day < next);
  choose(firstAvailable ?? first);
}

async function load(preferAvailable = false) {
  const requestId = ++sequence;
  const query = new URLSearchParams();
  for (const [name, value] of new FormData(form)) query.set(name, String(value));
  available = new Map();
  loading = true;
  errorMessage = '';
  choose(selected, days.contains(document.activeElement));
  try {
    const data = await request<{ slots: Slot[] }>('?' + query);
    if (requestId !== sequence) return;
    for (const slot of data.slots) {
      const day = toDay(new Date(slot.starts_at));
      const daySlots = available.get(day) ?? [];
      daySlots.push(slot);
      available.set(day, daySlots);
    }
  } catch (error) {
    if (requestId !== sequence) return;
    errorMessage = (error as Error).message;
  }
  loading = false;
  const focusDay = days.contains(document.activeElement);
  if (preferAvailable && !focusDay && !available.has(selected) && !current && !errorMessage) {
    const nextDay = [...available.keys()].find((day) => firstOfMonth(day) === firstOfMonth(selected));
    if (nextDay !== undefined) selected = nextDay;
  }
  choose(selected, focusDay);
}

function updateHold(hold: Hold | null) {
  window.clearTimeout(timer);
  current = hold;
  holdPanel.hidden = !hold;
  if (hold) {
    try { sessionStorage.setItem(key, JSON.stringify(hold)); } catch {}
    holdInfo.textContent = `${fullDate.format(toDay(new Date(hold.starts_at)))} · ${hour.format(new Date(hold.starts_at))}. El bloqueo vence a las ${hour.format(new Date(hold.held_until))}.`;
    timer = window.setTimeout(() => { updateHold(null); void load(); }, Math.max(0, Date.parse(hold.held_until) - Date.now()));
  } else {
    try { sessionStorage.removeItem(key); } catch {}
  }
}

async function reserve(id: number) {
  if (working || current) return;
  working = true;
  renderSlots();
  try {
    const data = await request<{ hold: Hold }>('', { action: 'hold', id });
    updateHold(data.hold);
    await load();
    holdPanel.scrollIntoView({ block: 'nearest' });
    release.focus();
  } catch (error) {
    await load();
    result.textContent = (error as Error).message;
  } finally {
    working = false;
    for (const button of slots.querySelectorAll('button')) button.disabled = false;
  }
}

release.onclick = async () => {
  if (!current || working) return;
  const day = toDay(new Date(current.starts_at));
  working = true;
  release.disabled = true;
  try {
    await request('', { action: 'release', id: current.id, token: current.token });
    updateHold(null);
    choose(day, true);
    await load();
  } catch (error) {
    holdInfo.textContent = (error as Error).message;
  } finally {
    working = false;
    release.disabled = false;
    renderSlots();
  }
};

document.querySelector<HTMLButtonElement>('#previous-month')!.onclick = () => openMonth(-1);
document.querySelector<HTMLButtonElement>('#next-month')!.onclick = () => openMonth(1);
document.querySelector<HTMLButtonElement>('#today')!.onclick = () => choose(toDay(new Date()), true);
form.onsubmit = (event) => { event.preventDefault(); void load(); };
form.onchange = () => void load(true);
try {
  const saved = JSON.parse(sessionStorage.getItem(key) || 'null') as Hold | null;
  if (saved && Date.parse(saved.held_until) > Date.now()) {
    selected = toDay(new Date(saved.starts_at));
    const salon = form.querySelector<HTMLSelectElement>('#salon')!;
    const service = form.querySelector<HTMLSelectElement>('#service')!;
    if ([...salon.options].some((option) => option.value === saved.salon)) salon.value = saved.salon;
    if ([...service.options].some((option) => option.value === saved.service)) service.value = saved.service;
    updateHold(saved);
  }
} catch {}
void load(true);
