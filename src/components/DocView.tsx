"use client";
import { useEffect, useState } from "react";
import { type Cert, cryptoError, listCertificates, signDetached, verifyDetached } from "@/lib/client/cryptopro";
import { addDays, CASES, fmtDate, fmtDateTime, isOverdue, KINDS, type Kind, PRIORITIES, todayISO } from "@/lib/shared";
import { api, Card, Field, Loading, Modal, PeoplePicker, Status, TaskStatus, useApp, useData } from "./ui";

export type Task = { id: number; documentId: number; authorId: number; assigneeId: number; parentId: number | null; text: string; dueDate: string; status: string; report: string };
export type Detail = {
  doc: { id: number; kind: Kind; status: string; regNumber: string | null; regDate: string | null; title: string; content: string; correspondent: string; externalNumber: string; externalDate: string | null; delivery: string; priority: string; caseIndex: string; authorId: number; departmentId: number | null; signerId: number | null; dueDate: string | null; controlled: boolean; createdAt: string };
  canEdit: boolean;
  files: { id: number; name: string; size: number; sha256: string }[];
  approvals: { id: number; userId: number; position: number; status: string; comment: string; decidedAt: string | null }[];
  signatures: { id: number; userId: number; type: string; hasFile: boolean; intact: boolean; certSubject: string; certIssuer: string; certSerial: string; thumbprint: string; validFrom: string; validTo: string; warning: string; createdAt: string }[];
  assignments: Task[];
  acquaintances: { userId: number; readAt: string | null }[];
  history: { id: number; userId: number; action: string; details: string; createdAt: string }[];
};

/** Кнопки по поручению: принять в работу, отчитаться, проверить отчёт. */
export function TaskActions({ task, onDone }: { task: Task; onDone: () => void }) {
  const { user, toast } = useApp();
  const [mode, setMode] = useState<"report" | "return" | null>(null);
  const [text, setText] = useState("");
  const mine = task.assigneeId === user.id;
  const author = task.authorId === user.id || user.role === "chairman";
  async function run(action: string) {
    try {
      await api("/api/assignments", "POST", { id: task.id, action, report: text });
      setMode(null);
      setText("");
      toast("Готово");
      onDone();
    } catch (e) {
      toast((e as Error).message, true);
    }
  }
  return (
    <div className="no-print flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
      {mine && ["new", "returned"].includes(task.status) && <button className="btn-ghost" onClick={() => run("start")}>В работу</button>}
      {mine && ["new", "in_progress", "returned"].includes(task.status) && <button className="btn" onClick={() => setMode("report")}>Отчитаться</button>}
      {author && task.status === "done" && (
        <>
          <button className="btn" onClick={() => run("accept")}>Принять</button>
          <button className="btn-danger" onClick={() => setMode("return")}>Вернуть</button>
        </>
      )}
      {mode && (
        <Modal title={mode === "report" ? "Отчёт об исполнении" : "Причина возврата"} onClose={() => setMode(null)}>
          <textarea className="input min-h-32" autoFocus value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn mt-3" disabled={!text.trim()} onClick={() => run(mode)}>Отправить</button>
        </Modal>
      )}
    </div>
  );
}

function SignModal({ id, onClose, onSigned }: { id: number; onClose: () => void; onSigned: () => void }) {
  const { allowDemoSign, user, toast } = useApp();
  const [certs, setCerts] = useState<Cert[] | null>(null);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    listCertificates().then(
      (list) => {
        setCerts(list);
        const usable = list.filter((c) => !c.expired);
        setSelected((usable.find((c) => c.thumbprint === user.certThumbprint) ?? usable[0])?.thumbprint ?? "");
      },
      (e) => setError(cryptoError(e)),
    );
  }, [user.certThumbprint]);

  async function sign(demo: boolean) {
    setBusy(true);
    setError("");
    try {
      let signature = "";
      if (!demo) {
        const { base64 } = await api<{ base64: string }>(`/api/documents/${id}/signed-data`);
        signature = await signDetached(selected, base64);
      }
      await api(`/api/documents/${id}/action`, "POST", { action: "sign", demo, signature });
      toast("Документ подписан");
      onSigned();
    } catch (e) {
      setError(cryptoError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Подписание электронной подписью" onClose={onClose}>
      <p className="mb-3 text-sm text-slate-400">Подписываются реквизиты, текст и контрольные суммы всех вложений (CAdES-BES, отсоединённая подпись).</p>
      {!certs && !error && <p className="animate-pulse text-sm text-sky-300">Подключение к КриптоПро ЭЦП Browser plug-in… Разрешите доступ во всплывающем окне.</p>}
      {certs && (
        <div className="max-h-64 space-y-2 overflow-y-auto">
          {certs.map((c) => (
            <label key={c.thumbprint} className={`flex gap-3 rounded-xl border p-3 text-sm ${selected === c.thumbprint ? "border-sky-400" : "border-white/10"} ${c.expired ? "opacity-40" : "cursor-pointer"}`}>
              <input type="radio" name="cert" disabled={c.expired} checked={selected === c.thumbprint} onChange={() => setSelected(c.thumbprint)} />
              <span>
                <b>{c.owner}</b>
                <span className="block text-xs text-slate-500">Издатель: {c.issuer}</span>
                <span className="block text-xs text-slate-500">Действует до {fmtDate(c.validTo)}{c.expired && " — истёк"}</span>
              </span>
            </label>
          ))}
          {!certs.length && <p className="text-sm text-amber-300">В хранилище «Личное» нет сертификатов с закрытым ключом.</p>}
        </div>
      )}
      {error && <p className="mt-3 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</p>}
      <div className="mt-4 flex flex-wrap justify-between gap-2">
        <button className="btn" disabled={!selected || busy} onClick={() => sign(false)}>✍️ Подписать</button>
        {allowDemoSign && <button className="btn-ghost" disabled={busy} onClick={() => sign(true)}>Демо-подпись (без юридической силы)</button>}
      </div>
    </Modal>
  );
}

function Signature({ s, docId, person }: { s: Detail["signatures"][number]; docId: number; person: string }) {
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const demo = s.type === "demo";
  async function verify() {
    setBusy(true);
    setResult(null);
    try {
      const { signature, data } = await api<{ signature: string; data: string }>(`/api/signatures/${s.id}?json=1`);
      await verifyDetached(signature, data);
      setResult({ ok: true, text: "Подпись математически верна, цепочка сертификата доверенная (проверено КриптоПро)." });
    } catch (e) {
      setResult({ ok: false, text: cryptoError(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`rounded-xl border-2 p-4 text-sm ${demo ? "border-amber-400/50" : "border-sky-400/60"}`}>
      <p className={`font-bold uppercase ${demo ? "text-amber-300" : "text-sky-300"}`}>{demo ? "Демонстрационная подпись — не имеет юридической силы" : "Документ подписан электронной подписью"}</p>
      <p className="mt-1">Подписал: <b>{person}</b>, {fmtDateTime(s.createdAt)}</p>
      {!demo && (
        <dl className="mt-1 space-y-0.5 break-all text-xs text-slate-400">
          <div>Владелец: {s.certSubject}</div>
          <div>Издатель: {s.certIssuer}</div>
          <div>Сертификат: {s.certSerial} · отпечаток {s.thumbprint}</div>
          <div>Действителен: {fmtDate(s.validFrom)} — {fmtDate(s.validTo)}</div>
        </dl>
      )}
      <p className={`mt-2 text-xs ${s.intact ? "text-emerald-300" : "text-rose-300"}`}>{s.intact ? "✓ Содержимое не изменялось после подписания" : "✗ Содержимое документа отличается от подписанного"}</p>
      {s.warning && <p className="text-xs text-amber-300">⚠ {s.warning}</p>}
      {result && <p className={`mt-2 text-xs ${result.ok ? "text-emerald-300" : "text-rose-300"}`}>{result.text}</p>}
      {s.hasFile && (
        <div className="no-print mt-3 flex flex-wrap gap-2">
          <button className="btn-ghost" disabled={busy} onClick={verify}>{busy ? "Проверка…" : "Проверить подпись"}</button>
          <a className="btn-ghost" href={`/api/signatures/${s.id}`} download>⬇ Файл подписи .sig</a>
          <a className="btn-ghost" href={`/api/documents/${docId}/signed-data?download=1`} download>⬇ Подписанные данные</a>
        </div>
      )}
    </div>
  );
}

type Dialog = "sign" | "resolve" | "ack" | "reject" | null;

export function DocView({ id }: { id: number }) {
  const { user, users, person, toast, reload: reloadApp, departments } = useApp();
  const { data, error, refresh } = useData<Detail>(`/api/documents/${id}`, 20000);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [text, setText] = useState("");
  const [people, setPeople] = useState<number[]>([]);
  const [due, setDue] = useState(addDays(10));
  const [control, setControl] = useState(false);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading error={error} />;
  const { doc } = data;

  const manager = ["chairman", "deputy", "head"].includes(user.role);
  const office = ["clerk", "chairman"].includes(user.role);
  const published = ["registered", "execution", "executed", "sent"].includes(doc.status);
  const step = doc.status === "approval" && data.approvals.find((a) => a.userId === user.id && a.status === "pending");
  const signer = doc.status === "signing" && doc.signerId === user.id;
  const myOpen = data.assignments.some((a) => a.assigneeId === user.id && a.status !== "accepted");
  const unread = data.acquaintances.some((a) => a.userId === user.id && !a.readAt);
  const own = doc.authorId === user.id;

  const close = () => {
    setDialog(null);
    setText("");
    setPeople([]);
  };
  async function act(action: string, extra: object = {}, ok = "Готово") {
    setBusy(true);
    try {
      await api(`/api/documents/${id}/action`, "POST", { action, ...extra });
      toast(ok);
      close();
      setComment("");
      refresh();
      reloadApp();
      return true;
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  async function guarded(run: () => Promise<unknown>) {
    try {
      await run();
      refresh();
    } catch (e) {
      toast((e as Error).message, true);
    }
  }
  const upload = (list: FileList | null) =>
    guarded(async () => {
      for (const file of list ?? []) {
        const form = new FormData();
        form.set("file", file);
        await api(`/api/documents/${id}/files`, "POST", form);
      }
    });

  const route = [
    { label: doc.kind === "incoming" ? "Регистрация" : "Проект", on: ["draft", "revision"] },
    ...(doc.kind !== "incoming" ? [{ label: "Согласование", on: ["approval"] }] : []),
    ...(doc.kind === "outgoing" || doc.kind === "order" ? [{ label: "Подписание ЭП", on: ["signing"] }, { label: "Регистрация", on: ["signed"] }] : []),
    { label: doc.kind === "outgoing" ? "Отправка" : "Резолюция", on: ["registered"] },
    { label: "Исполнение", on: ["execution", "sent", "executed"] },
    { label: "В деле", on: ["archived"] },
  ];
  const current = route.findIndex((r) => r.on.includes(doc.status));

  const tree = (parent: number | null, depth = 0): React.ReactNode =>
    data.assignments
      .filter((a) => a.parentId === parent)
      .map((a) => (
        <div key={a.id} style={{ marginLeft: depth * 20 }}>
          <div className="mb-2 rounded-xl border border-white/10 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span><b>{person(a.authorId)}</b> → <b>{person(a.assigneeId)}</b></span>
              <TaskStatus value={a.status} />
            </div>
            <p className="mt-1 text-sm">{a.text}</p>
            <p className={`text-xs ${isOverdue(a.dueDate, a.status) ? "text-rose-300" : "text-slate-500"}`}>Срок: {fmtDate(a.dueDate)}</p>
            {a.report && <p className="mt-1 rounded-lg bg-white/5 p-2 text-xs text-slate-300">Отчёт: {a.report}</p>}
            <div className="mt-2"><TaskActions task={a} onDone={refresh} /></div>
          </div>
          {tree(a.id, depth + 1)}
        </div>
      ));

  const req: [string, string][] = [
    ["Регистрационный номер", doc.regNumber ?? "присваивается при регистрации"],
    ["Дата регистрации", fmtDate(doc.regDate)],
    ["Корреспондент", doc.correspondent],
    ["№ и дата корреспондента", doc.externalNumber ? `${doc.externalNumber} от ${fmtDate(doc.externalDate)}` : ""],
    ["Доставка", doc.delivery],
    ["Автор", person(doc.authorId)],
    [doc.kind === "outgoing" || doc.kind === "order" ? "Подписант" : "Адресат", person(doc.signerId)],
    ["Отдел", departments.find((d) => d.id === doc.departmentId)?.name ?? ""],
    ["Срочность", PRIORITIES[doc.priority]],
    ["Срок исполнения", doc.dueDate ? fmtDate(doc.dueDate) : ""],
    ["Дело", doc.caseIndex ? `${doc.caseIndex} · ${CASES[doc.caseIndex] ?? ""}` : ""],
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm" style={{ color: KINDS[doc.kind].color }}>{KINDS[doc.kind].one} {doc.regNumber ?? "(проект)"} {doc.controlled && "· 🚩 на контроле"}</p>
          <h1 className="text-2xl font-bold">{doc.title}</h1>
        </div>
        <Status value={doc.status} />
      </div>

      <ol className="no-print flex flex-wrap gap-1 text-xs">
        {route.map((r, i) => (
          <li key={r.label} className={`flex-1 rounded-lg border-b-2 px-2 py-1.5 text-center ${i < current ? "border-emerald-400 text-emerald-300" : i === current ? "border-sky-400 bg-sky-400/10 text-sky-200" : "border-white/10 text-slate-600"}`}>{r.label}</li>
        ))}
      </ol>

      <div className="no-print flex flex-wrap gap-2">
        {own && ["draft", "revision"].includes(doc.status) && <button className="btn" disabled={busy} onClick={() => act("submit", {}, "Отправлено по маршруту")}>➤ Отправить по маршруту</button>}
        {step && <button className="btn" disabled={busy} onClick={() => act("approve", {}, "Согласовано")}>✓ Согласовать</button>}
        {signer && <button className="btn" onClick={() => setDialog("sign")}>✍️ Подписать (КриптоПро)</button>}
        {(step || signer) && <button className="btn-danger" onClick={() => setDialog("reject")}>↩ Вернуть на доработку</button>}
        {office && doc.status === "signed" && <button className="btn" disabled={busy} onClick={() => act("register", {}, "Номер присвоен")}>🗂 Зарегистрировать</button>}
        {office && doc.kind === "outgoing" && doc.status === "registered" && <button className="btn" disabled={busy} onClick={() => act("send", {}, "Отмечено как отправленное")}>📤 Отметить отправку</button>}
        {published && (manager || myOpen) && <button className="btn" onClick={() => setDialog("resolve")}>📌 {myOpen && data.assignments.length ? "Поручить дальше" : "Резолюция"}</button>}
        {published && (manager || office || own) && <button className="btn-ghost" onClick={() => setDialog("ack")}>👁 На ознакомление</button>}
        {unread && <button className="btn" disabled={busy} onClick={() => act("ack")}>✓ Ознакомлен(а)</button>}
        {data.canEdit && <a className="btn-ghost" href={`#/edit/${doc.id}`}>✎ Редактировать</a>}
        {(office || user.role === "deputy") && doc.status !== "archived" && <button className="btn-ghost" disabled={busy} onClick={() => act("control")}>🚩 {doc.controlled ? "Снять с контроля" : "На контроль"}</button>}
        {office && published && <button className="btn-ghost" disabled={busy} onClick={() => act("archive", {}, "Документ списан в дело")}>🗄 В архив</button>}
        <button className="btn-ghost" onClick={() => window.print()}>🖨 Печать карточки</button>
        {own && doc.status === "draft" && !doc.regNumber && (
          <button className="btn-danger" onClick={() => confirm("Удалить проект документа?") && api(`/api/documents/${id}`, "DELETE").then(() => (location.hash = `#/docs/${doc.kind}`), (e) => toast(e.message, true))}>Удалить</button>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title="Текст документа">
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{doc.content || "Без текста"}</p>
          </Card>
          <Card title={`Вложения (${data.files.length})`} extra={data.canEdit && <input type="file" multiple className="no-print text-xs" onChange={(e) => upload(e.target.files)} aria-label="Добавить файл" />}>
            {data.files.map((f) => (
              <div key={f.id} className="flex items-center gap-3 border-b border-white/5 py-2 text-sm last:border-0">
                <span>📎</span>
                <a className="min-w-0 flex-1 truncate text-sky-300" href={`/api/files/${f.id}`} download title={`SHA-256: ${f.sha256}`}>{f.name}</a>
                <span className="text-xs text-slate-500">{Math.ceil(f.size / 1024)} КБ</span>
                {data.canEdit && <button className="btn-ghost !py-0.5" onClick={() => guarded(() => api(`/api/files/${f.id}`, "DELETE"))} aria-label="Удалить файл">✕</button>}
              </div>
            ))}
            {!data.files.length && <p className="text-sm text-slate-500">Нет вложений</p>}
          </Card>
          {!!data.signatures.length && (
            <Card title="Электронная подпись">
              {data.signatures.map((s) => <Signature key={s.id} s={s} docId={doc.id} person={person(s.userId)} />)}
            </Card>
          )}
          {!!data.assignments.length && <Card title="Резолюции и поручения">{tree(null)}</Card>}
        </div>

        <div className="space-y-4">
          <Card title="Регистрационная карточка">
            <dl className="space-y-2 text-sm">
              {req.filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="text-right">{v}</dd></div>
              ))}
            </dl>
          </Card>
          {!!data.approvals.length && (
            <Card title="Согласование">
              {data.approvals.map((a) => (
                <div key={a.id} className="mb-2 text-sm">
                  {{ approved: "✅", rejected: "❌", pending: "⏳", waiting: "○" }[a.status]} {a.position}. {person(a.userId)}
                  {a.decidedAt && <span className="text-xs text-slate-500"> · {fmtDateTime(a.decidedAt)}</span>}
                  {a.comment && <p className="ml-6 text-xs text-slate-400">{a.comment}</p>}
                </div>
              ))}
            </Card>
          )}
          {!!data.acquaintances.length && (
            <Card title={`Ознакомление ${data.acquaintances.filter((a) => a.readAt).length}/${data.acquaintances.length}`}>
              {data.acquaintances.map((a) => (
                <div key={a.userId} className="flex justify-between py-0.5 text-sm">
                  <span>{person(a.userId)}</span>
                  <span className={`text-xs ${a.readAt ? "text-emerald-300" : "text-slate-500"}`}>{a.readAt ? fmtDateTime(a.readAt) : "не ознакомлен(а)"}</span>
                </div>
              ))}
            </Card>
          )}
          <Card title="История и комментарии">
            <ol className="max-h-96 space-y-2 overflow-y-auto border-l border-white/10 pl-3">
              {data.history.map((h) => (
                <li key={h.id} className="text-sm">
                  <b>{h.action}</b>
                  {h.details && <p className="text-xs text-slate-300">{h.details}</p>}
                  <p className="text-xs text-slate-500">{person(h.userId)} · {fmtDateTime(h.createdAt)}</p>
                </li>
              ))}
            </ol>
            <form className="no-print mt-3 flex gap-2" onSubmit={(e) => (e.preventDefault(), act("comment", { comment }, "Комментарий добавлен"))}>
              <input className="input" placeholder="Комментарий…" value={comment} onChange={(e) => setComment(e.target.value)} />
              <button className="btn" disabled={!comment.trim() || busy} aria-label="Отправить">➤</button>
            </form>
          </Card>
        </div>
      </div>

      {dialog === "sign" && <SignModal id={id} onClose={close} onSigned={() => (close(), refresh(), reloadApp())} />}
      {dialog === "reject" && (
        <Modal title="Замечания" onClose={close}>
          <textarea className="input min-h-28" autoFocus value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn-danger mt-3" disabled={!text.trim() || busy} onClick={() => act("reject", { comment: text }, "Возвращено на доработку").then((ok) => ok && data.doc.authorId !== user.id && (location.hash = "#/dashboard"))}>Вернуть</button>
        </Modal>
      )}
      {dialog === "resolve" && (
        <Modal title="Резолюция / поручение" onClose={close}>
          <div className="space-y-3">
            <PeoplePicker
              value={people}
              onChange={setPeople}
              filter={(p) => user.role === "chairman" || (user.role === "deputy" && p.role !== "chairman") || (!!user.departmentId && p.departmentId === user.departmentId && p.role === "employee")}
            />
            <Field label="Текст поручения">
              <textarea className="input min-h-24" value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-1">
              {["Прошу рассмотреть и подготовить ответ.", "Для исполнения.", "Подготовить информацию.", "Организовать работу."].map((t) => (
                <button key={t} className="badge cursor-pointer border-white/15 text-slate-400" onClick={() => setText(t)}>{t}</button>
              ))}
            </div>
            <Field label="Срок исполнения"><input type="date" className="input" min={todayISO()} value={due} onChange={(e) => setDue(e.target.value)} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={control} onChange={(e) => setControl(e.target.checked)} /> Поставить на контроль</label>
            <button className="btn" disabled={busy || !people.length || !text.trim()} onClick={() => act("resolve", { assigneeIds: people, comment: text, dueDate: due, controlled: control }, "Поручение направлено")}>Направить</button>
          </div>
        </Modal>
      )}
      {dialog === "ack" && (
        <Modal title="Лист ознакомления" onClose={close}>
          <div className="mb-2 flex gap-2">
            <button className="btn-ghost" onClick={() => setPeople(users.filter((u) => u.active && u.role !== "admin" && u.id !== user.id).map((u) => u.id))}>Выбрать всех</button>
            <button className="btn-ghost" onClick={() => setPeople([])}>Сбросить</button>
          </div>
          <PeoplePicker value={people} onChange={setPeople} />
          <button className="btn mt-3" disabled={!people.length || busy} onClick={() => act("ack_add", { userIds: people }, "Направлено")}>Направить ({people.length})</button>
        </Modal>
      )}
    </div>
  );
}
