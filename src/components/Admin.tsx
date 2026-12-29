"use client";
import { type FormEvent, useState } from "react";
import { type Cert, cryptoError, listCertificates, pluginInfo } from "@/lib/client/cryptopro";
import { fmtDate, ROLES, shortName } from "@/lib/shared";
import { api, Card, Field, Modal, type Person, useApp } from "./ui";

export function Staff() {
  const { users, departments } = useApp();
  const chief = users.find((u) => u.role === "chairman" && u.active);
  const card = (u: Person) => (
    <div key={u.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <p className="font-medium">{u.fullName}</p>
      <p className="text-xs text-slate-400">{u.position}</p>
      <p className="text-xs text-slate-600">{[u.phone, u.email].filter(Boolean).join(" · ")}</p>
    </div>
  );
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Структура и сотрудники</h1>
      {chief && <div className="mx-auto max-w-sm text-center">{card(chief)}</div>}
      <div className="grid gap-3 sm:grid-cols-2">{users.filter((u) => u.role === "deputy" && u.active).map(card)}</div>
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {departments.map((d) => {
          const curator = users.find((u) => u.id === d.deputyId);
          return (
            <Card key={d.id} title={d.name}>
              <p className="mb-2 text-xs text-slate-500">Курирует: {curator ? shortName(curator.fullName) : "Председатель"}</p>
              <div className="space-y-2">
                {users.filter((u) => u.departmentId === d.id && u.active).sort((a, b) => Number(b.role === "head") - Number(a.role === "head")).map(card)}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

export function Profile() {
  const { user, departments, toast } = useApp();
  const [diag, setDiag] = useState<{ text: string; certs: Cert[]; ok?: boolean } | null>(null);
  const [pass, setPass] = useState({ oldPassword: "", newPassword: "" });
  async function check() {
    setDiag({ text: "Подключение к плагину…", certs: [] });
    try {
      const info = await pluginInfo();
      setDiag({ text: `Плагин ${info.plugin}, КриптоПро CSP ${info.csp}`, certs: await listCertificates(), ok: true });
    } catch (e) {
      setDiag({ text: cryptoError(e), certs: [], ok: false });
    }
  }
  async function change(e: FormEvent) {
    e.preventDefault();
    try {
      await api("/api/auth", "PATCH", pass);
      setPass({ oldPassword: "", newPassword: "" });
      toast("Пароль изменён");
    } catch (err) {
      toast((err as Error).message, true);
    }
  }
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold">Личный кабинет</h1>
      <Card title="Профиль">
        <p className="text-lg font-semibold">{user.fullName}</p>
        <p className="text-slate-400">{user.position} · {ROLES[user.role]}</p>
        <p className="text-sm text-slate-500">{departments.find((d) => d.id === user.departmentId)?.name}</p>
        <p className="text-sm text-slate-500">{[user.phone, user.email].filter(Boolean).join(" · ")}</p>
        {user.certThumbprint && <p className="mt-2 break-all text-xs text-slate-500">Закреплённый сертификат: {user.certThumbprint}</p>}
      </Card>
      <Card title="Электронная подпись (КриптоПро)">
        <p className="mb-3 text-sm text-slate-400">Нужны КриптоПро CSP, КриптоПро ЭЦП Browser plug-in, расширение браузера и сертификат в хранилище «Личное». Если система открыта во встроенном окне, откройте её в отдельной вкладке.</p>
        <button className="btn" onClick={check}>Проверить плагин и сертификаты</button>
        {diag && (
          <div className="mt-3 space-y-2 text-sm">
            <p className={diag.ok === false ? "text-rose-300" : "text-emerald-300"}>{diag.text}</p>
            {diag.certs.map((c) => (
              <div key={c.thumbprint} className="rounded-xl border border-white/10 p-3">
                <b>{c.owner}</b>
                <p className="break-all text-xs text-slate-500">{c.issuer} · до {fmtDate(c.validTo)} · отпечаток {c.thumbprint}</p>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="Смена пароля">
        <form onSubmit={change} className="grid gap-3 sm:grid-cols-2">
          <Field label="Текущий пароль"><input type="password" autoComplete="current-password" className="input" required value={pass.oldPassword} onChange={(e) => setPass({ ...pass, oldPassword: e.target.value })} /></Field>
          <Field label="Новый пароль (от 8 символов)"><input type="password" autoComplete="new-password" className="input" required minLength={8} value={pass.newPassword} onChange={(e) => setPass({ ...pass, newPassword: e.target.value })} /></Field>
          <button className="btn w-fit">Изменить</button>
        </form>
      </Card>
    </div>
  );
}

export function Admin() {
  const { users, departments, allowDemoSign, reload, toast, user } = useApp();
  const [edit, setEdit] = useState<(Partial<Person> & { password?: string }) | null>(null);
  if (user.role !== "admin") return <p className="card">Доступ только для администратора.</p>;
  async function post(body: object) {
    try {
      await api("/api/admin", "POST", body);
      await reload();
      toast("Сохранено");
      setEdit(null);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }
  const input = (k: "login" | "fullName" | "position" | "email" | "phone" | "certThumbprint" | "password", label: string, type = "text") => (
    <Field label={label}>
      <input className="input" type={type} autoComplete={type === "password" ? "new-password" : "off"} value={edit?.[k] ?? ""} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
    </Field>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Администрирование</h1>
        <button className="btn" onClick={() => setEdit({ role: "employee", active: true })}>＋ Пользователь</button>
      </div>
      <Card title="Настройки">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={allowDemoSign} onChange={(e) => post({ action: "settings", allowDemoSign: e.target.checked })} />
          Разрешить демонстрационную подпись (выключите перед промышленной эксплуатацией)
        </label>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {departments.map((d) => (
            <Field key={d.id} label={`Куратор: ${d.name}`}>
              <select className="input" value={d.deputyId ?? ""} onChange={(e) => post({ action: "curator", departmentId: d.id, deputyId: e.target.value })}>
                <option value="">Председатель</option>
                {users.filter((u) => u.role === "deputy" && u.active).map((u) => <option key={u.id} value={u.id}>{shortName(u.fullName)}</option>)}
              </select>
            </Field>
          ))}
        </div>
      </Card>
      <Card title={`Пользователи (${users.length})`} className="overflow-x-auto">
        <table className="table">
          <thead><tr><th>ФИО</th><th>Логин</th><th>Роль</th><th>Отдел</th><th>Статус</th><th /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.fullName}<div className="text-xs text-slate-500">{u.position}</div></td>
                <td>{u.login}</td>
                <td>{ROLES[u.role]}</td>
                <td>{departments.find((d) => d.id === u.departmentId)?.short ?? "—"}</td>
                <td className={u.active ? "text-emerald-300" : "text-rose-300"}>{u.active ? "активен" : "заблокирован"}</td>
                <td><button className="btn-ghost" onClick={() => setEdit({ ...u })}>✎</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {edit && (
        <Modal title={edit.id ? "Пользователь" : "Новый пользователь"} onClose={() => setEdit(null)}>
          <div className="grid gap-3 sm:grid-cols-2">
            {input("fullName", "ФИО")}
            {input("position", "Должность")}
            {input("login", "Логин")}
            {input("password", edit.id ? "Новый пароль (если менять)" : "Пароль", "password")}
            <Field label="Роль">
              <select className="input" value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value as Person["role"] })}>
                {Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Отдел">
              <select className="input" value={edit.departmentId ?? ""} onChange={(e) => setEdit({ ...edit, departmentId: Number(e.target.value) || null })}>
                <option value="">— руководство —</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
            {input("email", "E-mail")}
            {input("phone", "Телефон")}
            <div className="sm:col-span-2">{input("certThumbprint", "Отпечаток сертификата ЭП (привязка)")}</div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Учётная запись активна</label>
          </div>
          <button className="btn mt-4" onClick={() => post(edit)}>Сохранить</button>
        </Modal>
      )}
    </div>
  );
}
