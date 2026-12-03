/* ЗП проджекта: фикс + % за продления + % с допродаж + бонус за удержание.
   Источник правды:
     • даты клиентских месяцев — client_months (M1, M2… с началом и концом);
     • деньги — платежи финмонитора (payments): приход · категория «Клиент» · привязка client_id;
     • ставки — project_pay_settings, допродажи — project_upsells, тест/пауза/закрыл — project_pay_marks.
   Правила (мотивация проджекта от 02.12.2026):
     • продление относим к календарному месяцу, в котором закончился клиентский месяц;
     • засчитывается подтверждённая оплата (статус «Получено»/«Оплачено»), пришедшая не позже 7 дней после конца;
       позже — бонус уходит в месяц, когда пришли деньги; оплата частями — каждая часть в своём месяце;
     • удержание — только по клиентам, у которых в этом месяце закончился клиентский месяц;
     • тест → месяц считаем как 1 → 2, в удержание не входит; пауза/закрыл бизнес — ни бонуса, ни в удержание. */

export type Rates = {
  fix: number; ren1: number; ren2: number; upNew: number; upRec: number;
  retention: { min: number; bonus: number }[]; retLow: number;
  windowDays: number; startYm: string;
  services: { id: string; name: string; price: number; firstPrice?: number; recurring: boolean }[];
  /** Несколько карточек CRM = один клиент (LACCURA Medical + MedSpa). Первая карточка — главная:
   *  её клиентские месяцы, оплаты всех карточек складываются. price — цена месяца, пока оплата не подтверждена. */
  groups: { ids: number[]; name: string; price?: number }[];
};
export const DEFAULT_RATES: Rates = {
  fix: 400, ren1: 0.05, ren2: 0.03, upNew: 0.10, upRec: 0.05,
  retention: [{ min: 90, bonus: 200 }, { min: 80, bonus: 100 }, { min: 65, bonus: 0 }], retLow: -50,
  windowDays: 7, startYm: "2026-12",
  services: [
    { id: "target", name: "Таргет: ведение рекламы", price: 900, recurring: true },
    { id: "upg", name: "Апгрейд 20 → 30 роликов", price: 500, firstPrice: 300, recurring: true },
    { id: "car", name: "Карусели, 10 шт", price: 500, recurring: false },
    { id: "cre", name: "Видеокреатив", price: 50, recurring: false },
    { id: "site", name: "Сайт или лендинг", price: 500, recurring: false },
  ],
  groups: [{ ids: [40, 41], name: "LACCURA", price: 2000 }],
};
export function normRates(r: any): Rates {
  const o = { ...DEFAULT_RATES, ...(r || {}) };
  if (!Array.isArray(o.retention) || !o.retention.length) o.retention = DEFAULT_RATES.retention;
  if (!Array.isArray(o.services)) o.services = DEFAULT_RATES.services;
  if (!Array.isArray(o.groups)) o.groups = DEFAULT_RATES.groups;
  o.retention = [...o.retention].sort((a, b) => b.min - a.min);
  return o;
}

export type PClient = { id: number; name: string; surname?: string | null; teamlead_id: number | null; stage: string; package?: number | null };
export type PMonth = { client_id: number; month_number: number; start_date: string | null; end_date: string | null; status?: string | null };
export type PPayment = { id: number; date: string | null; descr: string | null; amount: number | string; status: string; client_id: number | null; type?: string; cat?: string };
export type PUpsell = { id: number; client_id: number; service: string; amount: number | string; paid_date: string; first: boolean; status: string; note?: string | null };
export type PMark = { client_id: number; month_number: number; kind: "trial" | "pause" | "closed"; note?: string | null };

const CONFIRMED = new Set(["Получено", "Оплачено"]);
const POTENTIAL = new Set(["Ожидается", "Уточнить", "План"]);
// Допродажи идут отдельной таблицей — такие платежи в продления не берём
const UPSELL_RE = /таргет|карусел|креатив|сайт|лендинг/i;
const MTAG_RE = /(?:^|[^A-Za-zА-Яа-яЁё])[MМ]\s?(\d{1,2})(?!\d)/;

const DAY = 86400000;
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
const diffDays = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);
export const ymOf = (iso: string) => iso.slice(0, 7);
export function addYm(ym: string, k: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + k, 1));
  return d.toISOString().slice(0, 7);
}
/** 'DD.MM.YYYY' или 'YYYY-MM-DD' → 'YYYY-MM-DD' */
export function isoDate(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = String(s).trim();
  let m = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

export type Kind = "trial" | "r1" | "r2";
export type RowStatus = "early" | "soon" | "waiting" | "renewed" | "lost" | "excluded";
export type Part = { date: string | null; amount: number; status: string; confirmed: boolean; bonusYm: string | null; bonus: number; late: boolean };
export type Row = {
  client_id: number; client: string; teamlead: string; from: number; to: number; kind: Kind;
  start: string | null; end: string; endYm: string; status: RowStatus; mark?: string | null;
  parts: Part[];
  expected: number;          // сумма продления: оплаты по следующему месяцу, иначе сумма текущего месяца
  confirmed: number;         // подтверждено (все части)
  rate: number;
  bonusInYm: number;         // бонус, который ложится в выбранный месяц
  potentialBonus: number;    // ещё может лечь (неподтверждённое/не оплачено)
  inRetention: boolean; renewedForRetention: boolean;
  fixedPrice?: number | null;   // цена месяца для склеенных карточек, пока оплата не подтверждена
  note?: string;
};
export type UpsellRow = PUpsell & { client: string; bonus: number; rate: number };
export type Issue = { client: string; text: string };

export type Result = {
  ym: string; today: string; rates: Rates;
  rows: Row[];              // переходы, закончившиеся в ym
  lateRows: Row[];          // переходы из прошлых месяцев, чьи оплаты легли в ym
  nextRows: Row[];          // кто заканчивает месяц в следующем календарном месяце
  others: { client: string; teamlead: string; m: number | null; end: string | null }[];
  upsells: UpsellRow[];     // подтверждённые и черновики за ym
  totals: {
    fix: number; ren1: number; ren2: number; renPotential: number;
    ups: number; upsDraft: number;
    ends: number; renewed: number; retPct: number | null; retBonus: number; retCounted: number;
    retIfAll: number; retBonusIfAll: number;
    total: number; totalIfAll: number;
  };
  issues: Issue[];
  final: boolean;           // месяц закрыт (после 10-го числа следующего месяца)
};

export function retentionBonus(r: Rates, ends: number, renewed: number) {
  if (!ends) return 0;
  const p = (renewed / ends) * 100;
  for (const t of r.retention) if (p >= t.min) return t.bonus;
  return r.retLow;
}

export function computeProjectPay(args: {
  ym: string; today: string; rates: Rates;
  clients: PClient[]; months: PMonth[]; payments: PPayment[]; upsells: PUpsell[]; marks: PMark[];
  teamNames: Record<number, string>;
}): Result {
  const { ym, today, rates: R, teamNames } = args;
  let { clients, months, payments, upsells, marks } = args;
  // Карточки одного клиента склеиваем в главную
  const toMain = new Map<number, number>();
  const priceOf = new Map<number, number>();
  const groupName = new Map<number, string>();
  for (const g of R.groups || []) {
    const present = (g.ids || []).filter(id => clients.some(c => c.id === id));
    if (!present.length) continue;
    const main = present[0];
    present.forEach(id => toMain.set(id, main));
    if (g.price) priceOf.set(main, g.price);
    if (g.name) groupName.set(main, g.name);
  }
  if (toMain.size) {
    const m = (id: number | null) => (id != null && toMain.has(id) ? toMain.get(id)! : id);
    clients = clients.filter(c => !toMain.has(c.id) || toMain.get(c.id) === c.id)
      .map(c => groupName.has(c.id) ? { ...c, name: groupName.get(c.id)!, surname: "" } : c);
    months = months.filter(x => !toMain.has(x.client_id) || toMain.get(x.client_id) === x.client_id);
    payments = payments.map(p => ({ ...p, client_id: m(p.client_id) }));
    upsells = upsells.map(u => ({ ...u, client_id: m(u.client_id)! }));
    marks = marks.filter(x => !toMain.has(x.client_id) || toMain.get(x.client_id) === x.client_id);
  }
  const W = R.windowDays ?? 7;
  const nameOf = (c: PClient) => `${c.name || ""} ${c.surname || ""}`.trim();
  const clientById = new Map(clients.map(c => [c.id, c]));
  const markOf = new Map(marks.map(m => [`${m.client_id}_${m.month_number}`, m]));
  const calcDay = `${addYm(ym, 1)}-10`;              // день расчёта ЗП за ym
  const issues: Issue[] = [];

  const all: Row[] = [];
  for (const c of clients) {
    const ms = months.filter(m => m.client_id === c.id && m.end_date).sort((a, b) => a.month_number - b.month_number);
    if (!ms.length) {
      if (c.stage !== "churned") issues.push({ client: nameOf(c), text: "нет клиентских месяцев в CRM — без них продление не посчитать (для теста заведи M1 с датами теста)" });
      continue;
    }
    const pays = payments.filter(p => p.client_id === c.id && (p.type ?? "Приход") === "Приход" && (p.cat ?? "Клиент") === "Клиент"
      && (CONFIRMED.has(p.status) || POTENTIAL.has(p.status)) && !UPSELL_RE.test(p.descr || ""));

    // К какому клиентскому месяцу относится платёж: по пометке «M3», иначе — по дате, ближайшей к началу месяца
    const starts = ms.map(m => ({ n: m.month_number, start: m.start_date || addDays(m.end_date!, -30) }));
    const last = ms[ms.length - 1];
    starts.push({ n: last.month_number + 1, start: addDays(last.end_date!, 1) });
    const byMonth = new Map<number, PPayment[]>();
    for (const p of pays) {
      const tag = (p.descr || "").match(MTAG_RE);
      let n: number | null = tag ? Number(tag[1]) : null;
      if (n == null) {
        const d = isoDate(p.date);
        if (!d) continue;
        let best = starts[0], bd = Infinity;
        for (const s of starts) { const dd = Math.abs(diffDays(s.start, d)); if (dd < bd) { bd = dd; best = s; } }
        n = best.n;
      }
      if (!byMonth.has(n)) byMonth.set(n, []);
      byMonth.get(n)!.push(p);
    }
    // Сколько стоит месяц n
    const monthPrice = (n: number) => {
      const ps = byMonth.get(n) || [];
      const sum = (f: (p: PPayment) => boolean) => ps.filter(f).reduce((s, p) => s + (Number(p.amount) || 0), 0);
      // все части месяца: подтверждённые + ещё ожидаемые (оплата частями 1/2 + 2/2)
      return sum(p => CONFIRMED.has(p.status) || POTENTIAL.has(p.status));
    };

    for (const p of pays) {
      const d = isoDate(p.date);
      if (POTENTIAL.has(p.status) && d && d < today && d >= addDays(today, -60))
        issues.push({ client: nameOf(c), text: `оплата $${fmtN(Number(p.amount) || 0)} от ${dmy(d)} («${(p.descr || "").trim() || "без подписи"}») всё ещё «${p.status}» — пришла или нет?` });
    }
    let paidIdx = 0;   // номер оплаченного (не тестового) месяца
    for (const m of ms) {
      const mk = markOf.get(`${c.id}_${m.month_number}`);
      const isTrial = mk?.kind === "trial";
      if (!isTrial) paidIdx++;
      const kind: Kind = isTrial ? "trial" : paidIdx <= 1 ? "r1" : "r2";
      const rate = kind === "r2" ? R.ren2 : R.ren1;
      const end = m.end_date!;
      const to = m.month_number + 1;
      const nextPays = byMonth.get(to) || [];
      const deadline = addDays(end, W);
      const excluded = mk?.kind === "pause" || mk?.kind === "closed";

      const parts: Part[] = nextPays.map(p => {
        const d = isoDate(p.date);
        const conf = CONFIRMED.has(p.status);
        const late = !!d && d > deadline;
        const bonusYm = excluded ? null : (!d || !late ? ymOf(end) : ymOf(d));
        const amt = Number(p.amount) || 0;
        return { date: d, amount: amt, status: p.status, confirmed: conf, bonusYm, bonus: excluded ? 0 : amt * rate, late };
      }).sort((a, b) => String(a.date).localeCompare(String(b.date)));

      const confirmed = parts.filter(p => p.confirmed).reduce((s, p) => s + p.amount, 0);
      const pending = parts.filter(p => !p.confirmed).reduce((s, p) => s + p.amount, 0);
      const cur = monthPrice(m.month_number);
      const fixedPrice = priceOf.get(c.id);
      const expected = fixedPrice && confirmed === 0 ? fixedPrice : confirmed + pending > 0 ? confirmed + pending : cur;

      let status: RowStatus;
      if (excluded) status = "excluded";
      else if (confirmed > 0) status = "renewed";
      else if (today < addDays(end, -7)) status = "early";
      else if (today <= end) status = "soon";
      else if (today <= deadline || pending > 0) status = "waiting";
      else status = "lost";
      if (status === "waiting" && c.stage === "churned") status = "lost";

      const renewedForRetention = parts.some(p => p.confirmed && (!p.date || p.date <= (deadline > calcDay ? deadline : calcDay)));
      const row: Row = {
        client_id: c.id, client: nameOf(c), teamlead: c.teamlead_id ? teamNames[c.teamlead_id] || "" : "",
        from: m.month_number, to, kind, start: m.start_date, end, endYm: ymOf(end), status,
        mark: mk ? mk.kind : null, parts, expected, confirmed, rate, fixedPrice: fixedPrice || null,
        bonusInYm: 0, potentialBonus: 0,
        inRetention: kind !== "trial" && !excluded, renewedForRetention,
      };
      all.push(row);

      // Сигналы владельцу: по текущему положению дел, не зависят от выбранного месяца
      const fresh = end >= addDays(today, -45) && end <= addDays(today, 45);
      if (fresh) {
        const splitTagged = nextPays.some(p => /\d\s*\/\s*\d/.test(p.descr || ""));
        if (nextPays.length > 1 && !splitTagged && !fixedPrice) issues.push({ client: row.client, text: `M${to}: ${nextPays.length} платежа (${nextPays.map(p => "$" + fmtN(Number(p.amount) || 0)).join(" + ")}) без пометки частей — возможно задвоение` });
        if (m === last && today > end && !excluded && c.stage !== "churned") issues.push({ client: row.client, text: `M${m.month_number} закончился ${dmy(end)}, M${to} в CRM не открыт` });
        if (!expected && status !== "excluded" && status !== "lost") issues.push({ client: row.client, text: `нет суммы для M${to}: в финмониторе нет оплат за M${m.month_number} и M${to}` });
      }
    }
  }

  // Бонусы, которые ложатся в ym
  for (const r of all) {
    r.bonusInYm = r.parts.filter(p => p.confirmed && p.bonusYm === ym).reduce((s, p) => s + p.bonus, 0);
    if (r.endYm === ym && r.status !== "excluded" && r.status !== "lost") {
      const pend = r.parts.filter(p => !p.confirmed).reduce((s, p) => s + p.amount, 0);
      const base = r.confirmed > 0 ? pend : r.fixedPrice ? r.fixedPrice : (pend > 0 ? pend : r.expected);
      r.potentialBonus = base * r.rate;
    }
    const lateConf = r.parts.filter(p => p.confirmed && p.late && p.bonusYm === ym);
    if (lateConf.length && r.endYm !== ym) r.note = `оплата пришла ${lateConf.map(p => dmy(p.date!)).join(", ")}, позже 7 дней — засчитана в этом месяце`;
    else if (r.parts.some(p => p.confirmed && p.late && p.bonusYm !== ym) && r.endYm === ym) r.note = "оплата пришла позже 7 дней — бонус в месяце оплаты";
  }

  const rows = all.filter(r => r.endYm === ym).sort((a, b) => a.end.localeCompare(b.end));
  const lateRows = all.filter(r => r.endYm !== ym && r.bonusInYm > 0);
  const nextRows = all.filter(r => r.endYm === addYm(ym, 1)).sort((a, b) => a.end.localeCompare(b.end));
  const shown = new Set([...rows, ...nextRows].map(r => r.client_id));
  const others = clients.filter(c => !shown.has(c.id)).map(c => {
    const ms = months.filter(m => m.client_id === c.id).sort((a, b) => a.month_number - b.month_number);
    const cur = ms.find(m => m.start_date && m.end_date && m.start_date <= today && today <= m.end_date) || ms[ms.length - 1];
    return { client: nameOf(c), teamlead: c.teamlead_id ? teamNames[c.teamlead_id] || "" : "", m: cur?.month_number ?? null, end: cur?.end_date ?? null };
  });

  const counted = [...rows, ...lateRows];
  const ren1 = counted.filter(r => r.kind !== "r2").reduce((s, r) => s + r.bonusInYm, 0);
  const ren2 = counted.filter(r => r.kind === "r2").reduce((s, r) => s + r.bonusInYm, 0);
  const renPotential = rows.reduce((s, r) => s + r.potentialBonus, 0);

  const upRows: UpsellRow[] = upsells.filter(u => u.paid_date?.slice(0, 7) === ym && u.status !== "rejected").map(u => {
    const c = clientById.get(u.client_id);
    const rate = u.first ? R.upNew : R.upRec;
    return { ...u, client: c ? nameOf(c) : `#${u.client_id}`, rate, bonus: (Number(u.amount) || 0) * rate };
  }).sort((a, b) => a.paid_date.localeCompare(b.paid_date));
  const ups = upRows.filter(u => u.status === "confirmed").reduce((s, u) => s + u.bonus, 0);
  const upsDraft = upRows.filter(u => u.status === "draft").reduce((s, u) => s + u.bonus, 0);

  const ret = rows.filter(r => r.inRetention);
  const ends = ret.length;
  const renewed = ret.filter(r => r.renewedForRetention).length;
  const retBonus = retentionBonus(R, ends, renewed);
  const retIfAll = ret.filter(r => r.renewedForRetention || r.status !== "lost").length;
  const retBonusIfAll = retentionBonus(R, ends, retIfAll);
  // Бонус за удержание входит в ЗП, когда месяц закрыт (10-е число следующего); до этого — только прогноз
  const final = today > calcDay;
  const retCounted = final ? retBonus : 0;
  const total = R.fix + ren1 + ren2 + ups + retCounted;

  return {
    ym, today, rates: R, rows, lateRows, nextRows, others, upsells: upRows,
    totals: {
      fix: R.fix, ren1, ren2, renPotential, ups, upsDraft,
      ends, renewed, retPct: ends ? Math.round((renewed / ends) * 100) : null, retBonus, retCounted,
      retIfAll, retBonusIfAll,
      total, totalIfAll: total + renPotential + upsDraft + (final ? 0 : retBonusIfAll),
    },
    issues, final,
  };
}

function fmtN(n: number) { return Math.round(n).toLocaleString("ru-RU"); }
function dmy(iso: string) { return `${iso.slice(8, 10)}.${iso.slice(5, 7)}`; }
