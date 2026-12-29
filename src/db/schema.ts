import { boolean, date, index, integer, pgTable, primaryKey, serial, text, timestamp } from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true });

export const departments = pgTable("departments", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  short: text("short").notNull(),
  code: text("code").notNull(),
  deputyId: integer("deputy_id"),
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  login: text("login").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  fullName: text("full_name").notNull(),
  position: text("position").notNull(),
  role: text("role").notNull(),
  departmentId: integer("department_id").references(() => departments.id),
  email: text("email").notNull().default(""),
  phone: text("phone").notNull().default(""),
  certThumbprint: text("cert_thumbprint").notNull().default(""),
  active: boolean("active").notNull().default(true),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: ts("expires_at").notNull(),
});

export const documents = pgTable(
  "documents",
  {
    id: serial("id").primaryKey(),
    kind: text("kind").notNull(),
    status: text("status").notNull(),
    regNumber: text("reg_number"),
    regDate: date("reg_date"),
    title: text("title").notNull(),
    content: text("content").notNull().default(""),
    correspondent: text("correspondent").notNull().default(""),
    externalNumber: text("external_number").notNull().default(""),
    externalDate: date("external_date"),
    delivery: text("delivery").notNull().default(""),
    priority: text("priority").notNull().default("normal"),
    caseIndex: text("case_index").notNull().default(""),
    authorId: integer("author_id").notNull().references(() => users.id),
    departmentId: integer("department_id").references(() => departments.id),
    signerId: integer("signer_id").references(() => users.id),
    dueDate: date("due_date"),
    controlled: boolean("controlled").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("documents_kind_idx").on(t.kind, t.status)],
);

const docRef = () => integer("document_id").notNull().references(() => documents.id, { onDelete: "cascade" });
const userRef = (name: string) => integer(name).notNull().references(() => users.id);

export const files = pgTable("files", {
  id: serial("id").primaryKey(),
  documentId: docRef(),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  sha256: text("sha256").notNull(),
  data: text("data").notNull(),
  uploadedBy: userRef("uploaded_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const approvals = pgTable("approvals", {
  id: serial("id").primaryKey(),
  documentId: docRef(),
  userId: userRef("user_id"),
  position: integer("position").notNull(),
  status: text("status").notNull().default("waiting"),
  comment: text("comment").notNull().default(""),
  decidedAt: ts("decided_at"),
});

export const signatures = pgTable("signatures", {
  id: serial("id").primaryKey(),
  documentId: docRef(),
  userId: userRef("user_id"),
  type: text("type").notNull(),
  signature: text("signature").notNull().default(""),
  payload: text("payload").notNull(),
  digest: text("digest").notNull(),
  certSubject: text("cert_subject").notNull().default(""),
  certIssuer: text("cert_issuer").notNull().default(""),
  certSerial: text("cert_serial").notNull().default(""),
  thumbprint: text("thumbprint").notNull().default(""),
  validFrom: text("valid_from").notNull().default(""),
  validTo: text("valid_to").notNull().default(""),
  warning: text("warning").notNull().default(""),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const assignments = pgTable(
  "assignments",
  {
    id: serial("id").primaryKey(),
    documentId: docRef(),
    authorId: userRef("author_id"),
    assigneeId: userRef("assignee_id"),
    parentId: integer("parent_id"),
    text: text("text").notNull(),
    dueDate: date("due_date").notNull(),
    status: text("status").notNull().default("new"),
    report: text("report").notNull().default(""),
    createdAt: ts("created_at").notNull().defaultNow(),
    completedAt: ts("completed_at"),
  },
  (t) => [index("assignments_assignee_idx").on(t.assigneeId), index("assignments_doc_idx").on(t.documentId)],
);

export const acquaintances = pgTable(
  "acquaintances",
  { documentId: docRef(), userId: userRef("user_id"), readAt: ts("read_at") },
  (t) => [primaryKey({ columns: [t.documentId, t.userId] })],
);

export const history = pgTable("history", {
  id: serial("id").primaryKey(),
  documentId: docRef(),
  userId: userRef("user_id"),
  action: text("action").notNull(),
  details: text("details").notNull().default(""),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    userId: userRef("user_id"),
    documentId: integer("document_id").references(() => documents.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    read: boolean("read").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.read)],
);

export const counters = pgTable(
  "counters",
  { kind: text("kind").notNull(), year: integer("year").notNull(), value: integer("value").notNull().default(0) },
  (t) => [primaryKey({ columns: [t.kind, t.year] })],
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
