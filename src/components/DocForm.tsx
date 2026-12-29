"use client";
import { type FormEvent, useState } from "react";
import { addDays, CASES, DELIVERY, KINDS, type Kind, PRIORITIES, shortName } from "@/lib/shared";
import type { Detail } from "./DocView";
import { api, Card, Field, Loading, PeoplePicker, useApp, useData } from "./ui";

const DEFAULT_CASE: Record<Kind, string> = { incoming: "01-05", outgoing: "01-07", internal: "01-09", order: "01-02" };

export function EditDoc({ id }: { id: number }) {
  const { data, error } = useData<Detail>(`/api/documents/${id}`);
  return data ? <DocForm kind={data.doc.kind} existing={data} /> : <Loading error={error} />;
}

export function DocForm({ kind, existing }: { kind: Kind; existing?: Detail }) {
  const { users, user, departments, correspondents, toast, reload } = useApp();
  const d = existing?.doc;
  const chiefs = users.filter((u) => u.active && ["chairman", "deputy"].includes(u.role));
  const [f, setF] = useState({
    title: d?.title ?? "",
    content: d?.content ?? "",
    correspondent: d?.correspondent ?? "",
    externalNumber: d?.externalNumber ?? "",
    externalDate: d?.externalDate ?? "",
    delivery: d?.delivery ?? (kind === "incoming" || kind === "outgoing" ? DELIVERY[0] : ""),
    priority: d?.priority ?? "normal",
    caseIndex: d?.caseIndex ?? DEFAULT_CASE[kind],
    signerId: String(d?.signerId ?? chiefs.find((c) => c.role === "chairman")?.id ?? ""),
    departmentId: String(d?.departmentId ?? user.departmentId ?? ""),
    dueDate: d?.dueDate ?? (kind === "incoming" ? addDays(30) : ""),
    controlled: d?.controlled ?? false,
  });
  const [approvers, setApprovers] = useState<number[]>(existing?.approvals.map((a) => a.userId) ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const external = kind === "incoming" || kind === "outgoing";

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    let id = d?.id;
    try {
      const body = { ...f, kind, approverIds: approvers };
      if (id) await api(`/api/documents/${id}`, "PATCH", body);
      else id = (await api<{ id: number }>("/api/documents", "POST", body)).id;
      for (const file of files) {
        const form = new FormData();
        form.set("file", file);
        await api(`/api/documents/${id}/files`, "POST", form);
      }
      toast(d ? "Изменения сохранены" : kind === "incoming" ? "Документ зарегистрирован" : "Проект создан");
      await reload();
      location.hash = `#/doc/${id}`;
    } catch (err) {
      toast((err as Error).message, true);
      // Карточка уже создана, но файл не загрузился — открываем её, чтобы не создать дубль.
      if (id && !d) location.hash = `#/doc/${id}`;
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="mx-auto max-w-4xl space-y-4">
      <h1 className="text-2xl font-bold">{d ? "Редактирование" : kind === "incoming" ? "Регистрация входящего" : "Новый документ"}: {KINDS[kind].one.toLowerCase()}</h1>
      <Card title="Реквизиты">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Краткое содержание *" wide><input className="input" required minLength={3} maxLength={300} value={f.title} onChange={set("title")} /></Field>
          {external && (
            <Field label={kind === "incoming" ? "Корреспондент (от кого) *" : "Адресат (кому)"} wide>
              <input className="input" list="corr" required={kind === "incoming"} value={f.correspondent} onChange={set("correspondent")} />
              <datalist id="corr">{correspondents.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
          )}
          {kind === "incoming" && (
            <>
              <Field label="Исходящий № корреспондента"><input className="input" value={f.externalNumber} onChange={set("externalNumber")} /></Field>
              <Field label="Дата документа корреспондента"><input type="date" className="input" value={f.externalDate} onChange={set("externalDate")} /></Field>
            </>
          )}
          {external && (
            <Field label="Способ доставки">
              <select className="input" value={f.delivery} onChange={set("delivery")}>{DELIVERY.map((x) => <option key={x}>{x}</option>)}</select>
            </Field>
          )}
          <Field label={kind === "outgoing" || kind === "order" ? "Подписант (ЭП) *" : kind === "incoming" ? "На рассмотрение *" : "Адресат записки *"}>
            <select className="input" required value={f.signerId} onChange={set("signerId")}>
              {chiefs.map((u) => <option key={u.id} value={u.id}>{shortName(u.fullName)} — {u.position}</option>)}
            </select>
          </Field>
          {kind === "incoming" && (
            <Field label="Профильный отдел">
              <select className="input" value={f.departmentId} onChange={set("departmentId")}>
                <option value="">— не указан —</option>
                {departments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Срочность">
            <select className="input" value={f.priority} onChange={set("priority")}>{Object.entries(PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </Field>
          <Field label="Дело по номенклатуре">
            <select className="input" value={f.caseIndex} onChange={set("caseIndex")}>{Object.entries(CASES).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</select>
          </Field>
          <Field label="Срок исполнения"><input type="date" className="input" value={f.dueDate} onChange={set("dueDate")} /></Field>
          <label className="flex items-center gap-2 self-end py-2 text-sm">
            <input type="checkbox" checked={f.controlled} onChange={(e) => setF({ ...f, controlled: e.target.checked })} /> 🚩 Поставить на контроль
          </label>
          <Field label="Текст документа" wide><textarea className="input min-h-52" value={f.content} onChange={set("content")} /></Field>
          <Field label="Вложения (до 10 МБ каждое)" wide>
            <input type="file" multiple className="input" onChange={(e) => setFiles([...(e.target.files ?? [])])} />
          </Field>
        </div>
      </Card>
      {kind !== "incoming" && (
        <Card title="Лист согласования (в порядке выбора)">
          <PeoplePicker value={approvers} onChange={setApprovers} ordered />
        </Card>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={() => history.back()}>Отмена</button>
        <button className="btn" disabled={busy}>{busy ? "Сохранение…" : kind === "incoming" && !d ? "Зарегистрировать" : "Сохранить"}</button>
      </div>
    </form>
  );
}
