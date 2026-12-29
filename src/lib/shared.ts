export type Role = "chairman" | "deputy" | "head" | "employee" | "clerk" | "admin";
export type Kind = "incoming" | "outgoing" | "internal" | "order";

export const ROLES: Record<Role, string> = {
  chairman: "Председатель",
  deputy: "Заместитель председателя",
  head: "Начальник отдела",
  employee: "Сотрудник отдела",
  clerk: "Делопроизводитель",
  admin: "Администратор",
};

export const KINDS: Record<Kind, { one: string; many: string; prefix: string; suffix: string; color: string }> = {
  incoming: { one: "Входящий", many: "Входящие", prefix: "ВХ", suffix: "", color: "#38bdf8" },
  outgoing: { one: "Исходящий", many: "Исходящие", prefix: "ИСХ", suffix: "", color: "#a78bfa" },
  internal: { one: "Служебная записка", many: "Служебные записки", prefix: "СЗ", suffix: "", color: "#34d399" },
  order: { one: "Приказ", many: "Приказы", prefix: "ПР", suffix: "-од", color: "#fbbf24" },
};

export const STATUSES: Record<string, { label: string; color: string }> = {
  draft: { label: "Проект", color: "#94a3b8" },
  revision: { label: "На доработке", color: "#f87171" },
  approval: { label: "Согласование", color: "#fbbf24" },
  signing: { label: "На подписи", color: "#f472b6" },
  signed: { label: "Подписан", color: "#2dd4bf" },
  registered: { label: "Зарегистрирован", color: "#38bdf8" },
  execution: { label: "На исполнении", color: "#818cf8" },
  executed: { label: "Исполнен", color: "#4ade80" },
  sent: { label: "Отправлен", color: "#a3e635" },
  archived: { label: "В архиве", color: "#64748b" },
};

export const ASSIGNMENT_STATUSES: Record<string, { label: string; color: string }> = {
  new: { label: "Новое", color: "#38bdf8" },
  in_progress: { label: "В работе", color: "#818cf8" },
  done: { label: "На проверке", color: "#fbbf24" },
  returned: { label: "Возвращено", color: "#f87171" },
  accepted: { label: "Исполнено", color: "#4ade80" },
};

export const PRIORITIES: Record<string, string> = { normal: "Обычный", urgent: "Срочно", very_urgent: "Весьма срочно" };
export const DELIVERY = ["СЭД / МЭДО", "Электронная почта", "Почта России", "Нарочным", "Факс", "Личный приём"];
export const CASES: Record<string, string> = {
  "01-01": "Нормативные документы вышестоящих органов",
  "01-02": "Приказы по основной деятельности",
  "01-05": "Переписка с Министерством образования и науки РА",
  "01-07": "Переписка с общеобразовательными организациями",
  "01-09": "Служебные и докладные записки",
  "01-12": "Обращения граждан",
  "02-03": "Финансовые и плановые документы",
};

export const TZ = "Europe/Moscow";
export const todayISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
export const addDays = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() + days * 86400000));
export const fmtDate = (v?: string | Date | null) => (v ? new Date(v).toLocaleDateString("ru-RU", { timeZone: TZ }) : "—");
export const fmtDateTime = (v?: string | Date | null) =>
  v ? new Date(v).toLocaleString("ru-RU", { timeZone: TZ, dateStyle: "short", timeStyle: "short" }) : "—";
export const shortName = (full: string) => {
  const [l, f, m] = full.split(" ");
  return `${l}${f ? ` ${f[0]}.` : ""}${m ? `${m[0]}.` : ""}`;
};
export const isOverdue = (due: string | null | undefined, status: string) =>
  !!due && due < todayISO() && !["accepted", "done", "executed", "sent", "archived"].includes(status);
