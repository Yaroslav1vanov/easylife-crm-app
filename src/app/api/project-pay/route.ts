import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase-server";
import { createAdmin } from "@/lib/supabase-admin";
import { computeProjectPay, normRates, DEFAULT_RATES, addYm } from "@/lib/projectPay";

/* «Моя ЗП» проджекта.
   Доступ: владелец/админ — любой проджект (?project=ID), проджект — только себя (параметр игнорируется).
   Платежи финмонитора проджект напрямую не читает: их читает сервер и отдаёт только посчитанное
   по её клиентам. Ставки, допродажи и отметки — таблицы только для владельца, тоже через сервер.
   GET  /api/project-pay?ym=2026-12[&project=ID]
   POST /api/project-pay  { action, ... } — см. ниже */

export const dynamic = "force-dynamic";

type Who = { role: string; userId: string; selfProjectId: number | null };

async function whoAmI(): Promise<Who | NextResponse> {
  const sb = createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Нужно войти в CRM" }, { status: 401 });
  const { data: profile } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const role = profile?.role || "";
  if (role === "owner" || role === "admin") return { role, userId: user.id, selfProjectId: null };
  if (role === "project") {
    const db = adminOrNull();
    if (!db) return NextResponse.json({ error: "Сервер не настроен" }, { status: 500 });
    const { data: tm } = await db.from("team_members").select("id").eq("profile_id", user.id).eq("member_type", "project").maybeSingle();
    if (!tm) return NextResponse.json({ error: "Вы не заведены в «Команде» как проджект" }, { status: 403 });
    return { role, userId: user.id, selfProjectId: tm.id };
  }
  return NextResponse.json({ error: "Раздел только для проджекта" }, { status: 403 });
}
const isOwnerRole = (r: string) => r === "owner" || r === "admin";

function adminOrNull() {
  try { return createAdmin(); } catch { return null; }
}
/** Чем читать базу: служебным ключом; если его нет (локальный запуск) — сессией владельца (её пускают правила базы). */
function dbFor(who: Who) {
  const a = adminOrNull();
  if (a) return a;
  return isOwnerRole(who.role) ? createClient() : null;
}

const baliToday = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);

export async function GET(req: Request) {
  const who = await whoAmI();
  if (who instanceof NextResponse) return who;
  const db: any = dbFor(who);
  if (!db) return NextResponse.json({ error: "Сервер не настроен" }, { status: 500 });

  const url = new URL(req.url);
  const today = baliToday();
  const ym = url.searchParams.get("ym") || today.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(ym)) return NextResponse.json({ error: "bad ym" }, { status: 400 });

  const { data: projects } = await db.from("team_members").select("id,name,profile_id").eq("member_type", "project").order("id");
  let projectId: number | null = who.selfProjectId;
  if (isOwnerRole(who.role)) {
    const q = Number(url.searchParams.get("project"));
    projectId = q && (projects || []).some((p: any) => p.id === q) ? q : (projects?.[0]?.id ?? null);
  }
  if (!projectId) return NextResponse.json({ projects: projects || [], projectId: null, empty: "Проджектов в «Команде» пока нет" });

  const { data: st } = await db.from("project_pay_settings").select("rates").eq("id", 1).maybeSingle();
  const rates = normRates(st?.rates || DEFAULT_RATES);
  const setupNeeded = !st;

  const { data: clients } = await db.from("clients").select("id,name,surname,teamlead_id,stage,package,is_internal").eq("project_id", projectId).order("id");
  const cl = (clients || []).filter((c: any) => !c.is_internal);
  const ids = cl.map((c: any) => c.id);
  const [{ data: months }, { data: payments }, { data: upsells }, { data: marks }, { data: team }] = await Promise.all([
    ids.length ? db.from("client_months").select("client_id,month_number,start_date,end_date,status").in("client_id", ids) : { data: [] },
    ids.length ? db.from("payments").select("id,date,descr,amount,status,client_id,type,cat").in("client_id", ids).eq("type", "Приход") : { data: [] },
    db.from("project_upsells").select("*").eq("project_id", projectId),
    ids.length ? db.from("project_pay_marks").select("client_id,month_number,kind,note").in("client_id", ids) : { data: [] },
    db.from("team_members").select("id,name"),
  ]);
  const teamNames: Record<number, string> = {};
  (team || []).forEach((t: any) => { teamNames[t.id] = t.name; });

  const result = computeProjectPay({
    ym, today, rates, clients: cl, months: months || [], payments: payments || [],
    upsells: upsells || [], marks: marks || [], teamNames,
  });

  // История: итог по прошлым месяцам с начала мотивации
  const history: { ym: string; total: number; final: boolean }[] = [];
  for (let k = rates.startYm; k <= today.slice(0, 7) && history.length < 24; k = addYm(k, 1)) {
    if (k === ym) { history.push({ ym: k, total: result.totals.total, final: result.final }); continue; }
    const r = computeProjectPay({ ym: k, today, rates, clients: cl, months: months || [], payments: payments || [], upsells: upsells || [], marks: marks || [], teamNames });
    history.push({ ym: k, total: r.totals.total, final: r.final });
  }

  const owner = isOwnerRole(who.role);
  // Владельцу — все клиенты в работе, чтобы отмечать, кто идёт к проджекту
  let allClients: any[] = [];
  if (owner) {
    const { data: ac } = await db.from("clients").select("id,name,surname,stage,project_id,is_internal").order("name");
    allClients = (ac || []).filter((c: any) => !c.is_internal && c.stage !== "churned")
      .map((c: any) => ({ id: c.id, name: `${c.name || ""} ${c.surname || ""}`.trim(), stage: c.stage, project_id: c.project_id ?? null }));
  }
  return NextResponse.json({
    allClients,
    owner, projectId, setupNeeded,
    projects: owner ? (projects || []).map((p: any) => ({ id: p.id, name: p.name, hasAccess: !!p.profile_id })) : [],
    clients: cl.map((c: any) => ({ id: c.id, name: `${c.name || ""} ${c.surname || ""}`.trim() })),
    marks: owner ? marks || [] : [],
    ...result,
    issues: owner ? result.issues : [],
    history,
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const who = await whoAmI();
  if (who instanceof NextResponse) return who;
  const owner = isOwnerRole(who.role);
  let b: any;
  try { b = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }

  // Владелец пишет от своего имени (правила базы его пускают), проджект — служебным ключом с проверками ниже
  const db: any = owner ? createClient() : adminOrNull();
  if (!db) return NextResponse.json({ error: "Сервер не настроен" }, { status: 500 });

  const projectId = owner ? Number(b.project_id) : who.selfProjectId;

  switch (b.action) {
    case "upsell_add": {
      const client_id = Number(b.client_id), amount = Number(b.amount);
      if (!projectId || !client_id || !(amount > 0) || !b.service || !/^\d{4}-\d{2}-\d{2}$/.test(b.paid_date || ""))
        return NextResponse.json({ error: "Заполните клиента, услугу, сумму и дату оплаты" }, { status: 400 });
      const { data: c } = await db.from("clients").select("id,project_id").eq("id", client_id).maybeSingle();
      if (!c || c.project_id !== projectId) return NextResponse.json({ error: "Это не ваш клиент" }, { status: 403 });
      const row = {
        project_id: projectId, client_id, service: String(b.service).slice(0, 120), amount,
        paid_date: b.paid_date, first: b.first !== false, note: b.note ? String(b.note).slice(0, 500) : null,
        status: owner ? (b.status === "draft" ? "draft" : "confirmed") : "draft", created_by: who.userId,
      };
      const { error } = await db.from("project_upsells").insert(row);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true });
    }
    case "upsell_status": {
      if (!owner) return NextResponse.json({ error: "Подтверждает только Ярослав" }, { status: 403 });
      if (!["draft", "confirmed", "rejected"].includes(b.status)) return NextResponse.json({ error: "bad status" }, { status: 400 });
      const { error } = await db.from("project_upsells").update({ status: b.status }).eq("id", Number(b.id));
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true });
    }
    case "upsell_delete": {
      const id = Number(b.id);
      if (!owner) {
        const { data: u } = await db.from("project_upsells").select("project_id,status").eq("id", id).maybeSingle();
        if (!u || u.project_id !== projectId || u.status !== "draft")
          return NextResponse.json({ error: "Удалить можно только свой неподтверждённый черновик" }, { status: 403 });
      }
      const { error } = await db.from("project_upsells").delete().eq("id", id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true });
    }
    case "mark_set": {
      if (!owner) return NextResponse.json({ error: "Только для Ярослава" }, { status: 403 });
      const client_id = Number(b.client_id), month_number = Number(b.month_number);
      if (!client_id || !month_number) return NextResponse.json({ error: "bad mark" }, { status: 400 });
      if (!b.kind) {
        const { error } = await db.from("project_pay_marks").delete().eq("client_id", client_id).eq("month_number", month_number);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      } else {
        if (!["trial", "pause", "closed"].includes(b.kind)) return NextResponse.json({ error: "bad kind" }, { status: 400 });
        const { error } = await db.from("project_pay_marks").upsert({ client_id, month_number, kind: b.kind, note: b.note || null }, { onConflict: "client_id,month_number" });
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ ok: true });
    }
    case "assign": {
      if (!owner) return NextResponse.json({ error: "Клиентов закрепляет только Ярослав" }, { status: 403 });
      const client_id = Number(b.client_id);
      if (!client_id || !projectId) return NextResponse.json({ error: "bad assign" }, { status: 400 });
      const { error } = await db.from("clients").update({ project_id: b.on ? projectId : null }).eq("id", client_id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true });
    }
    case "rates": {
      if (!owner) return NextResponse.json({ error: "Ставки меняет только Ярослав" }, { status: 403 });
      const rates = normRates(b.rates);
      const { error } = await db.from("project_pay_settings").upsert({ id: 1, rates, updated_at: new Date().toISOString() });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true });
    }
  }
  return NextResponse.json({ error: "unknown action" }, { status: 400 });
}
