"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Check, X, Trash2, AlertTriangle, Settings2 } from "lucide-react";
import type { Rates, Row, UpsellRow } from "@/lib/projectPay";

/* «Моя ЗП» проджекта на живых данных: всё считает сервер (/api/project-pay),
   здесь только показ, «а если» (на экране, никуда не сохраняется) и формы. */

const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const MONTHS_IN = ["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре", "октябре", "ноябре", "декабре"];
const mName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const mIn = (ym: string) => MONTHS_IN[Number(ym.slice(5, 7)) - 1];
const addYm = (ym: string, k: number) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 7); };
const fmt = (n: number) => (n < 0 ? "−" : "") + "$" + Math.round(Math.abs(n)).toLocaleString("ru-RU");
const dm = (iso: string | null) => iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : "—";
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

type Data = {
  owner: boolean; projectId: number | null; setupNeeded?: boolean; empty?: string; error?: string;
  projects: { id: number; name: string; hasAccess: boolean }[];
  clients: { id: number; name: string }[];
  marks: { client_id: number; month_number: number; kind: string; note?: string }[];
  allClients?: { id: number; name: string; stage: string; project_id: number | null }[];
  ym: string; today: string; rates: Rates; final: boolean;
  rows: Row[]; lateRows: Row[]; nextRows: Row[];
  others: { client: string; teamlead: string; m: number | null; end: string | null }[];
  upsells: UpsellRow[];
  totals: { fix: number; ren1: number; ren2: number; renPotential: number; ups: number; upsDraft: number; ends: number; renewed: number; retPct: number | null; retBonus: number; retCounted: number; retIfAll: number; retBonusIfAll: number; total: number; totalIfAll: number };
  issues: { client: string; text: string }[];
  history: { ym: string; total: number; final: boolean }[];
};

const S = `
.pp{--pp-card:rgba(var(--vi-rgb),0.06)}
.pp .bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:18px}
.pp .mon{display:inline-flex;align-items:center;gap:4px;background:var(--pp-card);border:1px solid var(--brd);border-radius:12px;padding:4px}
.pp .mon button{background:transparent;border:none;color:var(--t2);cursor:pointer;width:32px;height:32px;border-radius:9px;display:flex;align-items:center;justify-content:center}
.pp .mon button:hover:not(:disabled){background:rgba(var(--vi-rgb),0.14);color:var(--t1)}
.pp .mon button:disabled{opacity:.3;cursor:default}
.pp .mon b{font-family:'Unbounded',sans-serif;font-size:13px;font-weight:700;color:var(--t1);min-width:138px;text-align:center}
.pp select,.pp input{background:rgba(var(--vi-rgb),0.08);border:1px solid var(--brd);border-radius:9px;color:var(--t1);font-size:13px;padding:8px 10px;font-family:inherit;outline:none}
.pp select:focus,.pp input:focus{border-color:var(--gr)}
.pp .hero{background:linear-gradient(135deg,rgba(var(--gr-rgb),0.12),rgba(var(--vi-rgb),0.09));border:1px solid rgba(var(--gr-rgb),0.3);border-radius:22px;padding:26px;display:grid;grid-template-columns:1fr 1fr;gap:26px}
.pp .hero .lbl{font-size:12px;color:var(--t3);font-weight:700;text-transform:uppercase;letter-spacing:.8px}
.pp .hero .num{font-family:'Unbounded',sans-serif;font-weight:800;font-size:clamp(40px,7vw,62px);line-height:1;color:var(--gr);margin:10px 0 8px}
.pp .hero .if{font-size:13.5px;color:var(--t2);line-height:1.55}
.pp .hero .if b{color:var(--t1)}
.pp .ln{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid var(--brd);font-size:13.5px}
.pp .ln:last-child{border-bottom:none}
.pp .ln span{color:var(--t2)}
.pp .ln b{font-family:'Unbounded',sans-serif;font-size:13px;color:var(--t1);white-space:nowrap}
.pp .ln b.neg{color:var(--rd)}
.pp .ln small{color:var(--t3);font-weight:500;font-size:11px;margin-left:6px;font-family:'Manrope',sans-serif}
.pp .stack{display:flex;height:8px;border-radius:6px;overflow:hidden;background:rgba(var(--vi-rgb),0.12);margin-top:14px}
.pp .stack i{display:block;height:100%}
.pp .sec{font-family:'Unbounded',sans-serif;font-weight:700;font-size:11.5px;letter-spacing:1.5px;text-transform:uppercase;color:var(--t3);margin:34px 0 12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.pp .sec .ex{font-family:'Manrope',sans-serif;text-transform:none;letter-spacing:0;font-weight:500;font-size:12px}
.pp .card{background:var(--pp-card);border:1px solid var(--brd);border-radius:16px;padding:18px}
.pp .ret{display:flex;align-items:center;gap:18px;flex-wrap:wrap}
.pp .ret .pct{font-family:'Unbounded',sans-serif;font-weight:800;font-size:30px;color:var(--t1)}
.pp .ret .scale{flex:1;min-width:220px}
.pp .ret .track{position:relative;height:10px;border-radius:6px;background:linear-gradient(90deg,rgba(255,80,80,.35) 0 65%,rgba(var(--vi-rgb),.3) 65% 80%,rgba(var(--gr-rgb),.45) 80% 90%,rgba(var(--gr-rgb),.85) 90%)}
.pp .ret .mk{position:absolute;top:-4px;width:4px;height:18px;border-radius:2px;background:var(--t1)}
.pp .ret .ticks{display:flex;justify-content:space-between;font-size:10.5px;color:var(--t3);margin-top:6px}
.pp table{width:100%;border-collapse:collapse;font-size:13px}
.pp th{text-align:left;font-size:10.5px;color:var(--t3);font-weight:700;text-transform:uppercase;letter-spacing:.5px;padding:0 8px 10px}
.pp td{padding:11px 8px;border-top:1px solid var(--brd);vertical-align:middle;color:var(--t1)}
.pp td small{display:block;color:var(--t3);font-size:11px;margin-top:2px}
.pp tr.off td{opacity:.45}
.pp .tag{display:inline-block;font-size:11px;font-weight:700;padding:3px 8px;border-radius:7px;white-space:nowrap}
.pp .t-r1{background:rgba(var(--gr-rgb),.14);color:var(--gr)}
.pp .t-r2{background:rgba(var(--vi-rgb),.2);color:var(--pu)}
.pp .t-trial{background:rgba(var(--or-rgb),.14);color:var(--or)}
.pp .st{font-size:11.5px;font-weight:700;white-space:nowrap}
.pp .s-early{color:var(--t3)} .pp .s-soon{color:var(--yl)} .pp .s-waiting{color:var(--or)} .pp .s-renewed{color:var(--gr)} .pp .s-lost{color:var(--rd)} .pp .s-excluded{color:var(--t3)}
.pp .money{display:inline-flex;align-items:center;gap:2px}
.pp .money input{width:84px;padding:6px 8px}
.pp .bon{font-family:'Unbounded',sans-serif;font-weight:700;font-size:13px;color:var(--gr);white-space:nowrap;text-align:right}
.pp .tg{position:relative;display:inline-block;width:36px;height:21px;cursor:pointer}
.pp .tg input{opacity:0;width:0;height:0}
.pp .tg i{position:absolute;inset:0;background:rgba(var(--vi-rgb),.25);border-radius:20px;transition:.15s}
.pp .tg i:before{content:"";position:absolute;width:15px;height:15px;left:3px;top:3px;background:var(--t1);border-radius:50%;transition:.15s}
.pp .tg input:checked+i{background:var(--gr)}
.pp .tg input:checked+i:before{transform:translateX(15px);background:#070526}
.pp .tg input:disabled+i{opacity:.5;cursor:default}
.pp .whatif{margin-top:14px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 16px;border-radius:13px;background:rgba(var(--gr-rgb),.07);border:1px dashed rgba(var(--gr-rgb),.4)}
.pp .whatif b{font-family:'Unbounded',sans-serif;font-size:20px;color:var(--gr)}
.pp .whatif span{font-size:12.5px;color:var(--t2)}
.pp .btn{display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:10px;font-size:12.5px;font-weight:800;cursor:pointer;border:1px solid var(--brd);background:rgba(var(--vi-rgb),0.1);color:var(--t1)}
.pp .btn.pri{background:var(--btn-grad);color:var(--btn-fg);border:none}
.pp .btn.sm{padding:5px 9px;font-size:11.5px}
.pp .btn:disabled{opacity:.5;cursor:default}
.pp .form{display:grid;grid-template-columns:1.4fr 1.4fr .8fr 1fr auto;gap:8px;align-items:center;margin-top:12px}
.pp .chip{display:inline-block;font-size:11px;font-weight:700;padding:3px 8px;border-radius:7px}
.pp .c-draft{background:rgba(var(--or-rgb),.14);color:var(--or)} .pp .c-confirmed{background:rgba(var(--gr-rgb),.14);color:var(--gr)}
.pp .hist{display:flex;gap:8px;flex-wrap:wrap}
.pp .hist button{background:var(--pp-card);border:1px solid var(--brd);border-radius:11px;padding:8px 12px;cursor:pointer;color:var(--t2);font-size:12px;text-align:left}
.pp .hist button b{display:block;font-family:'Unbounded',sans-serif;font-size:13px;color:var(--t1);margin-top:2px}
.pp .hist button.on{border-color:var(--gr)}
.pp .issue{display:flex;gap:9px;padding:9px 0;border-bottom:1px solid var(--brd);font-size:13px;color:var(--t2)}
.pp .issue:last-child{border-bottom:none}
.pp .issue b{color:var(--t1)}
.pp .rules p{color:var(--t2);font-size:13px;line-height:1.6;margin:0 0 9px}
.pp .rules b{color:var(--t1)}
.pp .mini{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px}
.pp .mini div{background:var(--pp-card);border:1px solid var(--brd);border-radius:12px;padding:10px 12px;font-size:13px;color:var(--t1)}
.pp .mini small{display:block;color:var(--t3);font-size:11px;margin-top:2px}
.pp .rgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px}
.pp .rgrid label{font-size:11px;color:var(--t3);font-weight:700;display:flex;flex-direction:column;gap:5px}
.pp .mob{display:none}
@media(max-width:760px){
  .pp .hero{grid-template-columns:1fr;padding:20px;gap:16px}
  .pp .desk{display:none}
  .pp .mob{display:block}
  .pp .form{grid-template-columns:1fr 1fr}
  .pp .mon b{min-width:112px;font-size:12px}
  .pp .mrow{border-top:1px solid var(--brd);padding:12px 0;display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:center}
  .pp .mrow:first-child{border-top:none;padding-top:0}
  .pp .mrow .nm{font-size:13.5px;font-weight:700;color:var(--t1)}
  .pp .mrow .sub{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:5px;font-size:11.5px;color:var(--t3)}
  .pp .mrow.off{opacity:.45}
}
`;

const STATUS: Record<string, string> = { early: "рано", soon: "пора говорить", waiting: "ждём оплату", renewed: "продлён", lost: "не продлился", excluded: "исключён" };
const kindTag = (r: Row) => r.kind === "trial" ? <span className="tag t-trial">тест → месяц</span> : r.kind === "r1" ? <span className="tag t-r1">1 → 2 · {Math.round(r.rate * 100)}%</span> : <span className="tag t-r2">M{r.from} → M{r.to} · {Math.round(r.rate * 100)}%</span>;
function statusText(r: Row, W: number) {
  if (r.status === "excluded") return r.mark === "closed" ? "закрыл бизнес" : "пауза";
  if (r.status === "early") return `рано · говорить с ${dm(addDays(r.end, -7))}`;
  if (r.status === "waiting") return `ждём оплату · до ${dm(addDays(r.end, W))}`;
  if (r.status === "renewed") { const d = r.parts.filter(p => p.confirmed).map(p => dm(p.date)); return `продлён · ${d.join(", ")}`; }
  return STATUS[r.status];
}

export default function ProjectPay() {
  const [ym, setYm] = useState(() => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 7));
  const [project, setProject] = useState<number | null>(null);
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [wi, setWi] = useState<Record<string, { on: boolean; amount: number }>>({});
  const [showRates, setShowRates] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const q = new URLSearchParams({ ym }); if (project) q.set("project", String(project));
      const r = await fetch(`/api/project-pay?${q}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setErr(j.error || "Ошибка"); setD(null); }
      else { setD(j); if (!project && j.projectId) setProject(j.projectId); }
    } catch (e: any) { setErr(e.message); }
    setLoading(false);
  }, [ym, project]);
  useEffect(() => { load(); }, [load]);

  // «А если»: по умолчанию все, кто ещё может продлиться, — продлятся
  useEffect(() => {
    if (!d?.rows) return;
    const m: Record<string, { on: boolean; amount: number }> = {};
    d.rows.forEach(r => { m[`${r.client_id}_${r.from}`] = { on: ["early", "soon", "waiting"].includes(r.status), amount: Math.round(r.expected) }; });
    setWi(m);
  }, [d]);

  const post = async (body: any) => {
    const r = await fetch("/api/project-pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, project_id: d?.projectId }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { alert(j.error || "Не получилось"); return false; }
    await load(); return true;
  };

  const whatIf = useMemo(() => {
    if (!d?.rows) return null;
    const R = d.rates; let add = 0, renewed = d.totals.renewed;
    d.rows.forEach(r => {
      if (r.status === "renewed" || r.status === "excluded") return;
      const w = wi[`${r.client_id}_${r.from}`]; if (!w?.on) return;
      add += (w.amount || 0) * r.rate;
      if (r.inRetention && !r.renewedForRetention) renewed++;
    });
    const ends = d.totals.ends;
    let rb = 0;
    if (ends) { const p = renewed / ends * 100; rb = R.retLow; for (const t of R.retention) if (p >= t.min) { rb = t.bonus; break; } }
    return { total: d.totals.fix + d.totals.ren1 + d.totals.ren2 + add + d.totals.ups + d.totals.upsDraft + rb, renewed, ends, pct: ends ? Math.round(renewed / ends * 100) : null, rb };
  }, [d, wi]);

  if (loading && !d) return <div className="pp" style={{ color: "var(--t3)", padding: 30 }}>Считаю…</div>;
  if (err) return <div className="pp card" style={{ color: "var(--rd)" }}>{err}</div>;
  if (!d) return null;
  if (d.empty) return <div className="pp card" style={{ color: "var(--t2)" }}>{d.empty}. Добавьте человека в «Команде» с ролью «Проджект».</div>;

  const R = d.rates, T = d.totals, W = R.windowDays ?? 7;
  const curYm = d.today.slice(0, 7);
  const canNext = ym < addYm(curYm, 1);
  const canPrev = ym > R.startYm;
  const isPast = ym < curYm;
  const pctMark = (p: number | null) => `calc(${Math.min(100, Math.max(0, p ?? 0))}% - 2px)`;
  const tierText = (b: number) => b > 0 ? `бонус +${fmt(b)}` : b < 0 ? `минус ${fmt(-b)}` : "без бонуса";

  return (
    <div className="pp">
      <style dangerouslySetInnerHTML={{ __html: S }} />
      <div className="bar">
        <div className="mon">
          <button disabled={!canPrev} onClick={() => setYm(addYm(ym, -1))}><ChevronLeft size={16} /></button>
          <b>{mName(ym)}</b>
          <button disabled={!canNext} onClick={() => setYm(addYm(ym, 1))}><ChevronRight size={16} /></button>
        </div>
        {d.owner && d.projects.length > 0 && (
          <select value={project ?? ""} onChange={e => setProject(Number(e.target.value))}>
            {d.projects.map(p => <option key={p.id} value={p.id}>{p.name}{p.hasAccess ? "" : " · без входа в CRM"}</option>)}
          </select>
        )}
        {d.owner && <button className="btn sm" onClick={() => setShowRates(v => !v)}><Settings2 size={13} /> Ставки</button>}
        {loading && <span style={{ fontSize: 12, color: "var(--t3)" }}>обновляю…</span>}
      </div>

      {d.owner && d.setupNeeded && <div className="card" style={{ borderColor: "var(--or)", color: "var(--or)", marginBottom: 14, fontSize: 13 }}>Миграция MIGRATION_2026-12-02_project_pay.sql ещё не запущена — считаю по ставкам по умолчанию.</div>}
      {d.owner && showRates && <RatesEditor rates={R} onSave={async r => { if (await post({ action: "rates", rates: r })) setShowRates(false); }} />}

      {/* Итог месяца */}
      <div className="hero">
        <div>
          <div className="lbl">{d.final ? `ЗП за ${mName(ym).toLowerCase()}` : isPast ? `${mName(ym)} · считаем до 10-го` : ym > curYm ? `${mName(ym)} · прогноз` : `${mName(ym)} · уже набрано`}</div>
          <div className="num">{fmt(T.total)}</div>
          {!d.final && T.totalIfAll !== T.total && (
            <div className="if">Если продлятся все, кто ещё может{T.upsDraft > 0 ? ", и подтвердятся допродажи" : ""}: <b>{fmt(T.totalIfAll)}</b>{T.ends > 0 ? " вместе с бонусом за удержание" : ""}</div>
          )}
          <div className="stack">
            <i style={{ width: `${T.fix / Math.max(1, T.fix + T.ren1 + T.ren2 + T.ups + Math.max(0, T.retCounted)) * 100}%`, background: "#5f5c8a" }} />
            <i style={{ width: `${(T.ren1 + T.ren2) / Math.max(1, T.fix + T.ren1 + T.ren2 + T.ups + Math.max(0, T.retCounted)) * 100}%`, background: "var(--gr)" }} />
            <i style={{ width: `${T.ups / Math.max(1, T.fix + T.ren1 + T.ren2 + T.ups + Math.max(0, T.retCounted)) * 100}%`, background: "#2ee6c8" }} />
            <i style={{ width: `${Math.max(0, T.retCounted) / Math.max(1, T.fix + T.ren1 + T.ren2 + T.ups + Math.max(0, T.retCounted)) * 100}%`, background: "#6b2cff" }} />
          </div>
        </div>
        <div>
          <div className="ln"><span>Фикс</span><b>{fmt(T.fix)}</b></div>
          <div className="ln"><span>Продления 1 → 2 и тест → месяц</span><b>{fmt(T.ren1)}</b></div>
          <div className="ln"><span>Продления на 3-й и дальше</span><b>{fmt(T.ren2)}</b></div>
          {T.renPotential > 0 && !d.final && <div className="ln"><span style={{ color: "var(--t3)" }}>Ещё могут продлиться<small>не оплачено или не подтверждено</small></span><b style={{ color: "var(--t3)" }}>+{fmt(T.renPotential)}</b></div>}
          <div className="ln"><span>Допродажи{T.upsDraft > 0 && <small>ещё {fmt(T.upsDraft)} ждут подтверждения</small>}</span><b>{fmt(T.ups)}</b></div>
          {d.final
            ? <div className="ln"><span>Бонус за удержание{T.ends > 0 && <small>{T.renewed} из {T.ends}</small>}</span><b className={T.retBonus < 0 ? "neg" : ""}>{fmt(T.retBonus)}</b></div>
            : <div className="ln"><span>Бонус за удержание<small>{T.ends ? `считаем ${dm(addYm(ym, 1) + "-10")}, сейчас ${T.retPct}%` : "нет окончаний месяцев"}</small></span><b style={{ color: "var(--t3)" }}>{T.ends ? fmt(T.retBonus) : "$0"}</b></div>}
        </div>
      </div>

      {/* Удержание */}
      <div className="sec">Удержание в {mIn(ym)}<span className="ex">клиенты, у которых в этом месяце закончился клиентский месяц</span></div>
      <div className="card ret">
        <div className="pct">{T.retPct == null ? "—" : `${T.retPct}%`}</div>
        <div className="scale">
          <div className="track">{T.retPct != null && <div className="mk" style={{ left: pctMark(T.retPct) }} />}</div>
          <div className="ticks"><span>0%</span><span>65%</span><span>80%</span><span>90%</span><span>100%</span></div>
        </div>
        <div style={{ fontSize: 13, color: "var(--t2)", minWidth: 180 }}>
          {T.ends ? <>Продлились <b style={{ color: "var(--t1)" }}>{T.renewed} из {T.ends}</b> · {tierText(T.retBonus)}{!d.final && T.retIfAll > T.renewed && <><br />если продлятся все ожидаемые: {Math.round(T.retIfAll / T.ends * 100)}% · {tierText(T.retBonusIfAll)}</>}</> : "В этом месяце ни у кого не заканчивается клиентский месяц"}
        </div>
      </div>

      {/* Клиенты месяца */}
      <div className="sec">Продления в {mIn(ym)}<span className="ex">{d.final ? "месяц закрыт" : "переключатель — «а если продлится», считается только на экране"}</span></div>
      <div className="card">
        {d.rows.length === 0 ? <div style={{ color: "var(--t3)", fontSize: 13 }}>В этом месяце ни у кого из твоих клиентов не заканчивается клиентский месяц.</div> : <>
          <table className="desk">
            <thead><tr><th></th><th>Клиент</th><th>Переход</th><th>Конец месяца</th><th>Статус</th><th>Оплата</th><th style={{ textAlign: "right" }}>Тебе</th></tr></thead>
            <tbody>{d.rows.map(r => <ClientRow key={`${r.client_id}_${r.from}`} r={r} W={W} wi={wi} setWi={setWi} final={d.final} />)}</tbody>
          </table>
          <div className="mob">{d.rows.map(r => <ClientRow key={`${r.client_id}_${r.from}`} r={r} W={W} wi={wi} setWi={setWi} final={d.final} mobile />)}</div>
          {whatIf && !d.final && (
            <div className="whatif">
              <span>А если всё как отмечено: удержание {whatIf.pct ?? 0}% ({whatIf.renewed} из {whatIf.ends}){T.upsDraft > 0 ? ", допродажи подтверждены" : ""}</span>
              <b>{fmt(whatIf.total)}</b>
            </div>
          )}
        </>}
      </div>

      {d.lateRows.length > 0 && <>
        <div className="sec">Поздние оплаты, засчитанные в {mIn(ym)}</div>
        <div className="mini">{d.lateRows.map(r => <div key={`l${r.client_id}_${r.from}`}>{r.client} · M{r.to}<small>{r.note} · тебе {fmt(r.bonusInYm)}</small></div>)}</div>
      </>}

      {/* Допродажи */}
      <Upsells d={d} ym={ym} post={post} />

      {d.nextRows.length > 0 && <>
        <div className="sec">В {mIn(addYm(ym, 1))} заканчивают месяц<span className="ex">в {mIn(ym)} по ним: быстрый запуск, первые ролики, цифры к разговору</span></div>
        <div className="mini">{d.nextRows.map(r => <div key={`n${r.client_id}_${r.from}`}>{r.client}<small>{r.kind === "trial" ? "тест → месяц" : `M${r.from} → M${r.to}`} · конец {dm(r.end)}{r.teamlead ? ` · ${r.teamlead}` : ""}</small></div>)}</div>
      </>}

      {d.others.length > 0 && <>
        <div className="sec">Остальные твои клиенты</div>
        <div className="mini">{d.others.map((o, i) => <div key={i}>{o.client}<small>{o.m ? `M${o.m}` : "нет месяцев в CRM"}{o.end ? ` · конец ${dm(o.end)}` : ""}{o.teamlead ? ` · ${o.teamlead}` : ""}</small></div>)}</div>
      </>}

      {d.history.length > 1 && <>
        <div className="sec">По месяцам</div>
        <div className="hist">{d.history.map(h => <button key={h.ym} className={h.ym === ym ? "on" : ""} onClick={() => setYm(h.ym)}>{mName(h.ym)}<b>{fmt(h.total)}</b>{!h.final && <span style={{ fontSize: 10.5, color: "var(--t3)" }}>ещё считается</span>}</button>)}</div>
      </>}

      {d.owner && <OwnerTools d={d} post={post} />}

      <div className="sec">Как считаем</div>
      <div className="card rules">
        <p><b>ЗП за календарный месяц</b>, платим до 10-го числа следующего. Каждое продление относим к месяцу, в котором у клиента закончился клиентский месяц.</p>
        <p><b>Продление засчитывается</b>, когда оплата за следующий месяц пришла и Ярослав её подтвердил. На оплату {W} дней после конца клиентского месяца. Заплатил позже — бонус всё равно твой, но уходит в месяц, когда пришли деньги.</p>
        <p><b>Оплата частями:</b> процент с каждой части в том месяце, когда она пришла.</p>
        <p><b>Ставки:</b> 1 → 2 месяц и тест → месяц — {Math.round(R.ren1 * 100)}% от оплаты, 3-й месяц и дальше — {Math.round(R.ren2 * 100)}%. Допродажа — {Math.round(R.upNew * 100)}% с первой оплаты, ежемесячная — дальше {Math.round(R.upRec * 100)}% каждый месяц, пока клиент её оплачивает. Фикс {fmt(R.fix)}.</p>
        <p><b>Удержание</b> — только по клиентам, у которых в этом месяце закончился клиентский месяц: {R.retention.map(t => `от ${t.min}% ${t.bonus > 0 ? "+" + fmt(t.bonus) : "$0"}`).join(", ")}, ниже {R.retention[R.retention.length - 1]?.min}% {fmt(R.retLow)}. Тест → месяц в удержание не входит.</p>
        <p><b>Допродажи</b> считаются только оплаченные. Вносишь сама, Ярослав подтверждает — до этого они в «ждут подтверждения». По таргету процент от того, что клиент платит нам за ведение, рекламный бюджет не считается.</p>
        <p><b>Пауза, согласованная с Ярославом, или клиент закрыл бизнес</b> — ни бонуса, ни в расчёт удержания.</p>
        <p style={{ marginBottom: 0 }}>Суммы и даты берутся из оплат клиентов, даты месяцев — из клиентских месяцев в CRM. Видишь ошибку — напиши Ярославу.</p>
      </div>
    </div>
  );
}

function ClientRow({ r, W, wi, setWi, final, mobile }: { r: Row; W: number; wi: Record<string, { on: boolean; amount: number }>; setWi: (f: any) => void; final: boolean; mobile?: boolean }) {
  const k = `${r.client_id}_${r.from}`;
  const w = wi[k] || { on: false, amount: Math.round(r.expected) };
  const locked = final || r.status === "renewed" || r.status === "excluded";
  const on = r.status === "renewed" ? true : r.status === "excluded" ? false : w.on;
  const bonus = r.status === "renewed" ? r.parts.filter(p => p.confirmed).reduce((s, p) => s + p.bonus, 0) : r.status === "excluded" ? 0 : (w.amount || 0) * r.rate;
  const set = (patch: any) => setWi((m: any) => ({ ...m, [k]: { ...w, ...patch } }));
  const toggle = <label className="tg"><input type="checkbox" checked={on} disabled={locked} onChange={e => set({ on: e.target.checked })} /><i /></label>;
  const amount = locked
    ? <span>{r.status === "renewed" ? fmt(r.confirmed) : r.expected ? fmt(r.expected) : "—"}</span>
    : <span className="money">$<input type="number" min={0} step={50} value={w.amount} onChange={e => set({ amount: Math.max(0, Number(e.target.value) || 0) })} /></span>;
  const sub = [r.teamlead ? `тимлид ${r.teamlead}` : "", r.note || ""].filter(Boolean).join(" · ");
  if (mobile) return (
    <div className={`mrow ${on ? "" : "off"}`}>
      {toggle}
      <div>
        <div className="nm">{r.client}</div>
        <div className="sub">{kindTag(r)}<span className={`st s-${r.status}`}>{statusText(r, W)}</span><span>конец {dm(r.end)}</span></div>
        {sub && <div className="sub">{sub}</div>}
        <div className="sub" style={{ marginTop: 7 }}>{amount}</div>
      </div>
      <div className="bon">{on ? fmt(bonus) : <span style={{ color: "var(--t3)" }}>{fmt(bonus)}</span>}</div>
    </div>
  );
  return (
    <tr className={on ? "" : "off"}>
      <td style={{ width: 44 }}>{toggle}</td>
      <td><b>{r.client}</b>{sub && <small>{sub}</small>}</td>
      <td>{kindTag(r)}</td>
      <td>{dm(r.end)}</td>
      <td><span className={`st s-${r.status}`}>{statusText(r, W)}</span></td>
      <td>{amount}</td>
      <td className="bon">{fmt(bonus)}</td>
    </tr>
  );
}

function Upsells({ d, ym, post }: { d: Data; ym: string; post: (b: any) => Promise<boolean> }) {
  const R = d.rates;
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ client_id: "", service: R.services[0]?.id || "", amount: String(R.services[0]?.price || ""), paid_date: "", first: true, note: "" });
  const svc = R.services.find(s => s.id === f.service);
  const pickSvc = (id: string) => { const s = R.services.find(x => x.id === id); setF(p => ({ ...p, service: id, amount: String(s ? (p.first && s.firstPrice ? s.firstPrice : s.price) : "") })); };
  const save = async () => {
    const ok = await post({ action: "upsell_add", client_id: Number(f.client_id), service: svc?.name || f.service, amount: Number(f.amount), paid_date: f.paid_date, first: f.first, note: f.note });
    if (ok) { setOpen(false); setF(p => ({ ...p, client_id: "", paid_date: "", note: "" })); }
  };
  return <>
    <div className="sec">Допродажи в {mIn(ym)}
      <button className="btn sm" onClick={() => setOpen(v => !v)}><Plus size={13} /> {d.owner ? "Добавить" : "Внести допродажу"}</button>
    </div>
    <div className="card">
      {open && (
        <div style={{ marginBottom: 14 }}>
          <div className="form">
            <select value={f.client_id} onChange={e => setF(p => ({ ...p, client_id: e.target.value }))}>
              <option value="">клиент…</option>
              {d.clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={f.service} onChange={e => pickSvc(e.target.value)}>
              {R.services.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <span className="money">$<input type="number" min={0} value={f.amount} onChange={e => setF(p => ({ ...p, amount: e.target.value }))} style={{ width: "100%" }} /></span>
            <input type="date" value={f.paid_date} onChange={e => setF(p => ({ ...p, paid_date: e.target.value }))} style={{ colorScheme: "dark" }} />
            <button className="btn pri" disabled={!f.client_id || !f.paid_date || !(Number(f.amount) > 0)} onClick={save}>Сохранить</button>
          </div>
          <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap", marginTop: 10, fontSize: 12.5, color: "var(--t2)" }}>
            {svc?.recurring && <label style={{ display: "inline-flex", gap: 7, alignItems: "center", cursor: "pointer" }}>
              <input type="checkbox" checked={f.first} onChange={e => { const first = e.target.checked; setF(p => ({ ...p, first, amount: String(svc ? (first && svc.firstPrice ? svc.firstPrice : svc.price) : p.amount) })); }} />
              первая оплата ({Math.round(R.upNew * 100)}%) — сними, если это продолжение ({Math.round(R.upRec * 100)}%)
            </label>}
            <input placeholder="комментарий" value={f.note} onChange={e => setF(p => ({ ...p, note: e.target.value }))} style={{ flex: 1, minWidth: 160 }} />
          </div>
          {!d.owner && <div style={{ fontSize: 12, color: "var(--t3)", marginTop: 8 }}>Вносишь, когда клиент уже оплатил. В ЗП пойдёт после подтверждения Ярославом.</div>}
        </div>
      )}
      {d.upsells.length === 0 ? <div style={{ color: "var(--t3)", fontSize: 13 }}>В этом месяце допродаж пока нет.</div> : (
        <div>{d.upsells.map(u => (
          <div key={u.id} className="ln" style={{ alignItems: "center", flexWrap: "wrap" }}>
            <span><b style={{ fontFamily: "'Manrope',sans-serif", fontSize: 13.5 }}>{u.client}</b> · {u.service} · {fmt(Number(u.amount))} · {dm(u.paid_date)}
              <small>{u.first ? `первая оплата, ${Math.round(u.rate * 100)}%` : `продолжение, ${Math.round(u.rate * 100)}%`}{u.note ? ` · ${u.note}` : ""}</small></span>
            <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
              <span className={`chip c-${u.status}`}>{u.status === "confirmed" ? "подтверждено" : "ждёт подтверждения"}</span>
              <b style={{ fontFamily: "'Unbounded',sans-serif", color: u.status === "confirmed" ? "var(--gr)" : "var(--t3)" }}>{fmt(u.bonus)}</b>
              {d.owner && u.status === "draft" && <button className="btn sm" title="Подтвердить" onClick={() => post({ action: "upsell_status", id: u.id, status: "confirmed" })}><Check size={12} /></button>}
              {d.owner && u.status === "draft" && <button className="btn sm" title="Отклонить" onClick={() => post({ action: "upsell_status", id: u.id, status: "rejected" })}><X size={12} /></button>}
              {(d.owner || u.status === "draft") && <button className="btn sm" title="Удалить" onClick={() => { if (confirm("Удалить допродажу?")) post({ action: "upsell_delete", id: u.id }); }}><Trash2 size={12} /></button>}
            </span>
          </div>
        ))}</div>
      )}
      <div style={{ fontSize: 12, color: "var(--t3)", marginTop: 10 }}>
        Что можно допродать: {R.services.map(s => `${s.name.toLowerCase()} ${s.id === "site" ? "от " : ""}${fmt(s.price)}${s.recurring ? "/мес" : ""}`).join(" · ")}
      </div>
    </div>
  </>;
}

function OwnerTools({ d, post }: { d: Data; post: (b: any) => Promise<boolean> }) {
  const [m, setM] = useState({ client_id: "", month_number: "", kind: "pause", note: "" });
  const nameOf = (id: number) => d.clients.find(c => c.id === id)?.name || `#${id}`;
  const KIND: Record<string, string> = { trial: "тест", pause: "пауза", closed: "закрыл бизнес" };
  const projName = d.projects.find(p => p.id === d.projectId)?.name || "проджекта";
  const all = d.allClients || [];
  const otherProj = (id: number | null) => id && id !== d.projectId ? d.projects.find(p => p.id === id)?.name || "другой проджект" : null;
  return <>
    <div className="sec">Только тебе видно</div>
    <div className="card" style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 800, color: "var(--t1)", marginBottom: 4 }}>Клиенты, с которыми работает {projName} · {all.filter(c => c.project_id === d.projectId).length}</div>
      <div style={{ fontSize: 12, color: "var(--t3)", marginBottom: 10 }}>Нажми на клиента, чтобы закрепить или снять. От этого списка считается её ЗП. То же поле есть в карточке клиента: «Настройки» → «Команда» → «Проджект».</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {all.map(c => {
          const on = c.project_id === d.projectId;
          const other = otherProj(c.project_id);
          return (
            <button key={c.id} onClick={() => post({ action: "assign", client_id: c.id, on: !on })}
              title={other ? `сейчас у: ${other}` : on ? "снять" : "закрепить"}
              style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "6px 10px", borderRadius: 9, fontSize: 12, fontWeight: 700, cursor: "pointer",
                border: `1px solid ${on ? "var(--gr)" : "var(--brd)"}`, background: on ? "rgba(var(--gr-rgb),.14)" : "rgba(var(--vi-rgb),.06)", color: on ? "var(--gr)" : "var(--t2)" }}>
              {on && <Check size={12} />}{c.name}{c.stage === "paused" ? " · пауза" : ""}{other ? ` · ${other}` : ""}
            </button>
          );
        })}
      </div>
    </div>
    {d.issues.length > 0 && (
      <div className="card" style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 12, fontWeight: 800, color: "var(--or)", marginBottom: 6 }}>Проверить в финмониторе и CRM</div>
        {d.issues.map((i, k) => <div key={k} className="issue"><AlertTriangle size={14} style={{ color: "var(--or)", flexShrink: 0, marginTop: 2 }} /><span><b>{i.client}</b>: {i.text}</span></div>)}
      </div>
    )}
    <div className="card">
      <div style={{ fontSize: 12, fontWeight: 800, color: "var(--t1)", marginBottom: 4 }}>Отметки по клиентскому месяцу</div>
      <div style={{ fontSize: 12, color: "var(--t3)", marginBottom: 10 }}>Тест — переход с этого месяца как 1 → 2, без удержания. Пауза или закрыл бизнес — после этого месяца ни бонуса, ни в удержание.</div>
      {d.marks.map(mk => (
        <div key={`${mk.client_id}_${mk.month_number}`} className="ln">
          <span>{nameOf(mk.client_id)} · M{mk.month_number} · {KIND[mk.kind] || mk.kind}{mk.note ? <small>{mk.note}</small> : null}</span>
          <button className="btn sm" onClick={() => post({ action: "mark_set", client_id: mk.client_id, month_number: mk.month_number, kind: null })}><Trash2 size={12} /></button>
        </div>
      ))}
      <div className="form" style={{ gridTemplateColumns: "1.4fr .6fr 1fr 1.2fr auto" }}>
        <select value={m.client_id} onChange={e => setM(p => ({ ...p, client_id: e.target.value }))}>
          <option value="">клиент…</option>
          {d.clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input type="number" min={1} placeholder="M" value={m.month_number} onChange={e => setM(p => ({ ...p, month_number: e.target.value }))} />
        <select value={m.kind} onChange={e => setM(p => ({ ...p, kind: e.target.value }))}>
          <option value="trial">тест</option><option value="pause">пауза</option><option value="closed">закрыл бизнес</option>
        </select>
        <input placeholder="комментарий" value={m.note} onChange={e => setM(p => ({ ...p, note: e.target.value }))} />
        <button className="btn pri" disabled={!m.client_id || !m.month_number} onClick={async () => { if (await post({ action: "mark_set", client_id: Number(m.client_id), month_number: Number(m.month_number), kind: m.kind, note: m.note })) setM({ client_id: "", month_number: "", kind: "pause", note: "" }); }}>Отметить</button>
      </div>
    </div>
  </>;
}

function RatesEditor({ rates, onSave }: { rates: Rates; onSave: (r: Rates) => void }) {
  const [r, setR] = useState<Rates>(rates);
  const pct = (k: "ren1" | "ren2" | "upNew" | "upRec", l: string) => (
    <label>{l}<input type="number" step={0.5} value={Math.round(r[k] * 1000) / 10} onChange={e => setR(p => ({ ...p, [k]: (Number(e.target.value) || 0) / 100 }))} /></label>
  );
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 12, fontWeight: 800, color: "var(--t1)", marginBottom: 12 }}>Ставки проджекта · меняешь только ты, считаются сразу для всех месяцев</div>
      <div className="rgrid">
        <label>Фикс, $<input type="number" value={r.fix} onChange={e => setR(p => ({ ...p, fix: Number(e.target.value) || 0 }))} /></label>
        {pct("ren1", "Продление 1 → 2, %")}
        {pct("ren2", "Продление 3+, %")}
        {pct("upNew", "Допродажа, первая оплата, %")}
        {pct("upRec", "Допродажа, продолжение, %")}
        <label>Окно на оплату, дней<input type="number" value={r.windowDays} onChange={e => setR(p => ({ ...p, windowDays: Number(e.target.value) || 0 }))} /></label>
        {r.retention.map((t, i) => (
          <label key={i}>Удержание от {t.min}%, $<span style={{ display: "flex", gap: 6 }}>
            <input type="number" value={t.min} style={{ width: 64 }} onChange={e => setR(p => ({ ...p, retention: p.retention.map((x, j) => j === i ? { ...x, min: Number(e.target.value) || 0 } : x) }))} />
            <input type="number" value={t.bonus} style={{ width: 80 }} onChange={e => setR(p => ({ ...p, retention: p.retention.map((x, j) => j === i ? { ...x, bonus: Number(e.target.value) || 0 } : x) }))} /></span></label>
        ))}
        <label>Удержание ниже порога, $<input type="number" value={r.retLow} onChange={e => setR(p => ({ ...p, retLow: Number(e.target.value) || 0 }))} /></label>
        <label>Считать с месяца<input type="month" value={r.startYm} style={{ colorScheme: "dark" }} onChange={e => setR(p => ({ ...p, startYm: e.target.value }))} /></label>
        {r.services.map((s, i) => (
          <label key={s.id}>{s.name}, ${s.recurring ? "/мес" : ""}<input type="number" value={s.price} onChange={e => setR(p => ({ ...p, services: p.services.map((x, j) => j === i ? { ...x, price: Number(e.target.value) || 0 } : x) }))} /></label>
        ))}
      </div>
      <div style={{ marginTop: 14 }}><button className="btn pri" onClick={() => onSave(r)}>Сохранить ставки</button></div>
    </div>
  );
}
