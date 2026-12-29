import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db } from "@/db";
import { acquaintances, approvals, assignments, counters, departments, documents, history, notifications, settings, signatures, users } from "@/db/schema";
import { addDays, KINDS, type Kind, todayISO } from "@/lib/shared";
import { hashPassword } from "./api";
import { gostDigest } from "./cms";
import { signedPayload } from "./docs";

export const demoEnabled = () => process.env.SEED_DEMO !== "false";

const DEPTS = [
  ["Отдел общего образования", "Общее обр.", "02"],
  ["Отдел дошкольного образования", "Дошкольное", "03"],
  ["Отдел дополнительного образования и воспитательной работы", "Доп. обр.", "04"],
  ["Планово-экономический отдел", "Экономика", "05"],
  ["Отдел кадров и правовой работы", "Кадры", "06"],
  ["Общий отдел (канцелярия)", "Канцелярия", "01"],
];

// Все лица вымышленные. [логин, ФИО, должность, роль, номер отдела]
const PEOPLE: [string, string, string, string, number | null][] = [
  ["predsedatel", "Хакунова Марина Аслановна", "Председатель Комитета по образованию", "chairman", null],
  ["zam1", "Петров Сергей Николаевич", "Заместитель председателя", "deputy", null],
  ["zam2", "Тлехурай Зарема Юрьевна", "Заместитель председателя", "deputy", null],
  ["nach1", "Ковалева Ирина Викторовна", "Начальник отдела общего образования", "head", 0],
  ["nach2", "Шхалахова Фатима Руслановна", "Начальник отдела дошкольного образования", "head", 1],
  ["nach3", "Мельников Андрей Павлович", "Начальник отдела дополнительного образования", "head", 2],
  ["nach4", "Григорьева Ольга Сергеевна", "Начальник планово-экономического отдела", "head", 3],
  ["nach5", "Ачмиз Руслан Казбекович", "Начальник отдела кадров", "head", 4],
  ["sotr1", "Иванова Анна Дмитриевна", "Главный специалист", "employee", 0],
  ["sotr2", "Беданоков Азамат Муратович", "Ведущий специалист", "employee", 0],
  ["sotr3", "Соколова Елена Игоревна", "Главный специалист", "employee", 1],
  ["sotr4", "Кравченко Денис Олегович", "Ведущий специалист", "employee", 2],
  ["sotr5", "Хут Саида Нурбиевна", "Экономист", "employee", 3],
  ["sotr6", "Орлова Татьяна Андреевна", "Специалист по кадрам", "employee", 4],
  ["kanc", "Морозова Наталья Петровна", "Делопроизводитель", "clerk", 5],
  ["admin", "Васильев Игорь Александрович", "Системный администратор", "admin", 5],
];

const TITLES: Record<Kind, string[]> = {
  incoming: [
    "О проведении муниципального этапа олимпиады школьников",
    "О предоставлении сведений о готовности школ к отопительному сезону",
    "Обращение родителей о зачислении ребёнка в детский сад",
    "О мониторинге организации горячего питания",
    "Об антитеррористической защищённости образовательных организаций",
    "О направлении методических рекомендаций по ГИА",
    "Представление прокуратуры о соблюдении санитарных норм",
  ],
  outgoing: [
    "О направлении отчёта по охвату дополнительным образованием",
    "Ответ на обращение гражданина",
    "О предоставлении информации об очередности в ДОУ",
    "О согласовании сметы на капитальный ремонт",
    "О кандидатурах на присвоение почётных званий",
  ],
  internal: [
    "О выделении транспорта для участников соревнований",
    "О закупке оборудования для пунктов проведения экзаменов",
    "О графике отпусков специалистов отдела",
    "О необходимости командировки в Министерство образования",
  ],
  order: [
    "Об организации летней оздоровительной кампании",
    "О проведении августовской педагогической конференции",
    "О создании комиссии по приёмке образовательных организаций",
    "Об утверждении плана мероприятий по профилактике детского травматизма",
  ],
};
const CORRESPONDENTS = [
  "Министерство образования и науки Республики Адыгея",
  "Администрация МО «Город Майкоп»",
  "Прокуратура города Майкопа",
  "МБОУ «Средняя школа № 2»",
  "МБДОУ «Детский сад № 17»",
  "Управление Роспотребнадзора по Республике Адыгея",
  "Гражданин (обращение)",
  "Финансовое управление Администрации",
];

let ready: Promise<void> | null = null;
export function ensureSeed() {
  ready ??= createSchema().then(seed).catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

/** На пустой базе таблицы создаются из миграций в папке drizzle. */
async function createSchema() {
  const { rows } = await db.execute(sql`select to_regclass('public.users') as t`);
  if (!rows[0].t) await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
}

async function seed() {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(778899)`);
    if ((await tx.select({ id: users.id }).from(users).limit(1)).length) return;
    const demo = demoEnabled();
    const adminPassword = process.env.ADMIN_PASSWORD;
    if (!demo && (!adminPassword || adminPassword.length < 8)) throw new Error("При SEED_DEMO=false задайте ADMIN_PASSWORD (от 8 символов)");

    const deps = await tx.insert(departments).values(DEPTS.map(([name, short, code]) => ({ name, short, code }))).returning();
    await tx.insert(settings).values({ key: "allowDemoSign", value: demo ? "1" : "0" });
    const password = hashPassword(demo ? "demo123" : adminPassword!);
    const list = demo ? PEOPLE : PEOPLE.filter((p) => p[0] === "admin");
    const people = await tx
      .insert(users)
      .values(
        list.map(([login, fullName, position, role, d], i) => ({
          login,
          fullName: demo ? fullName : "Администратор системы",
          position,
          role,
          passwordHash: password,
          departmentId: d === null ? null : deps[d].id,
          email: demo ? `${login}@edu.example.ru` : "",
          phone: demo ? `8 (8772) 52-${String(10 + i).padStart(2, "0")}-00` : "",
        })),
      )
      .returning();
    if (!demo) return;

    const by = (login: string) => people.find((p) => p.login === login)!;
    const chair = by("predsedatel"), z1 = by("zam1"), z2 = by("zam2"), clerk = by("kanc");
    const curators = [z1, z1, z2, chair, chair, chair];
    for (let i = 0; i < deps.length; i++)
      if (curators[i].role === "deputy") await tx.update(departments).set({ deputyId: curators[i].id }).where(eq(departments.id, deps[i].id));

    let s = 42;
    const rnd = (n: number) => {
      s = (s * 48271) % 2147483647;
      return s % n;
    };
    const pick = <T,>(a: T[]) => a[rnd(a.length)];
    const numbers: Record<string, number> = {};
    const year = todayISO().slice(0, 4);
    const kinds: Kind[] = ["incoming", "incoming", "incoming", "outgoing", "outgoing", "internal", "order"];
    const COUNT = 170;

    for (let i = 0; i < COUNT; i++) {
      // Даты идут по возрастанию за последние 11 месяцев, чтобы нумерация шла по порядку.
      const ago = Math.floor(((COUNT - 1 - i) / COUNT) ** 1.3 * 330);
      const created = new Date(Date.now() - ago * 86400000 - rnd(3600) * 1000);
      const day = addDays(-ago);
      const kind = pick(kinds);
      const dep = rnd(5);
      const staff = people.filter((p) => p.departmentId === deps[dep].id);
      const head = staff.find((p) => p.role === "head")!;
      const executor = pick(staff.filter((p) => p.role === "employee"));
      const signer = dep < 3 ? curators[dep] : pick([chair, z1]);
      const old = ago > 25;
      let status: string;
      if (kind === "incoming") status = old ? pick(["executed", "executed", "executed", "archived", ago < 60 ? "execution" : "executed"]) : pick(["registered", "execution", "execution", "executed"]);
      else if (kind === "outgoing") status = old ? pick(["sent", "sent", "sent", "archived"]) : pick(["draft", "approval", "signing", "signing", "signed", "sent"]);
      else if (kind === "order") status = old ? pick(["executed", "executed", "archived"]) : pick(["draft", "approval", "signing", "signed", "execution"]);
      else status = old ? pick(["executed", "archived"]) : pick(["draft", "approval", "registered", "execution"]);
      const numbered = !["draft", "approval", "signing", "signed"].includes(status);
      let regNumber: string | null = null;
      if (numbered) {
        const y = day.slice(0, 4);
        const key = `${kind}:${y}`;
        numbers[key] = (numbers[key] ?? 0) + 1;
        regNumber = `${KINDS[kind].prefix}-${String(numbers[key]).padStart(4, "0")}${KINDS[kind].suffix}/${y || year}`;
      }
      const title = pick(TITLES[kind]);
      const due = kind === "incoming" || kind === "order" ? addDays(-ago + 10 + rnd(20)) : null;
      const [doc] = await tx
        .insert(documents)
        .values({
          kind,
          status,
          regNumber,
          regDate: numbered ? day : null,
          title,
          content: `${title}.\n\nВ соответствии с планом работы Комитета по образованию просим рассмотреть настоящий документ и принять необходимые меры в установленный срок.\n\n(Демонстрационный текст.)`,
          correspondent: kind === "incoming" || kind === "outgoing" ? pick(CORRESPONDENTS) : "",
          externalNumber: kind === "incoming" ? `${rnd(40) + 1}-${rnd(900) + 100}` : "",
          externalDate: kind === "incoming" ? addDays(-ago - rnd(5)) : null,
          delivery: kind === "incoming" || kind === "outgoing" ? pick(["СЭД / МЭДО", "Электронная почта", "Почта России"]) : "",
          priority: rnd(9) === 0 ? "urgent" : "normal",
          caseIndex: { incoming: "01-05", outgoing: "01-07", internal: "01-09", order: "01-02" }[kind],
          authorId: kind === "incoming" ? clerk.id : executor.id,
          departmentId: deps[dep].id,
          signerId: signer.id,
          dueDate: due,
          controlled: !!due && rnd(3) === 0,
          createdAt: created,
          updatedAt: created,
        })
        .returning();
      await tx.insert(history).values({ documentId: doc.id, userId: doc.authorId, action: kind === "incoming" ? "Зарегистрирован" : "Создан проект", createdAt: created });

      if (status === "approval") await tx.insert(approvals).values({ documentId: doc.id, userId: head.id, position: 1, status: "pending" });
      if ((kind === "outgoing" || kind === "order") && !["draft", "approval", "signing"].includes(status)) {
        const payload = await signedPayload(tx, doc);
        await tx.insert(signatures).values({
          documentId: doc.id,
          userId: signer.id,
          type: "demo",
          payload: payload.toString("base64"),
          digest: gostDigest(payload),
          certSubject: `CN=${signer.fullName} (демо)`,
          createdAt: created,
        });
      }
      if (["execution", "executed", "archived"].includes(status) && due) {
        const finished = status !== "execution";
        const late = rnd(7) === 0;
        const completedAt = finished ? new Date(Math.min(Date.now(), Date.parse(due) + (late ? 3 : -2) * 86400000)) : null;
        const [top] = await tx
          .insert(assignments)
          .values({ documentId: doc.id, authorId: signer.id, assigneeId: head.id, text: "Прошу рассмотреть и организовать исполнение.", dueDate: due, status: finished ? "accepted" : "in_progress", createdAt: created, completedAt, report: finished ? "Исполнено в полном объёме." : "" })
          .returning();
        await tx.insert(assignments).values({ documentId: doc.id, authorId: head.id, assigneeId: executor.id, parentId: top.id, text: "Подготовить информацию по существу вопроса.", dueDate: due, status: finished ? "accepted" : pick(["new", "in_progress", "done"]), createdAt: created, completedAt, report: finished ? "Информация подготовлена и направлена." : "" });
      }
      if (kind === "order" && status === "execution") await tx.insert(acquaintances).values(staff.map((p) => ({ documentId: doc.id, userId: p.id })));
      if (status === "signing") await tx.insert(notifications).values({ userId: signer.id, documentId: doc.id, text: `Документ на подпись: ${title}` });
      if (status === "approval") await tx.insert(notifications).values({ userId: head.id, documentId: doc.id, text: `Документ на согласование: ${title}` });
    }
    for (const [key, value] of Object.entries(numbers)) {
      const [kind, y] = key.split(":");
      await tx.insert(counters).values({ kind, year: Number(y), value });
    }
  });
}
