export type FieldErrorItem = { field: string; code: string; message: string };

export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, string>;
  constructor(status: number, code: string, message: string, errors: FieldErrorItem[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = Object.fromEntries(errors.map((e) => [e.field, e.message]));
  }
}

export async function api<T = unknown>(path: string, options: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = options.method ?? "GET";
  const resp = await fetch(path, {
    method,
    signal: options.signal,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      // Без этого заголовка backend отклоняет изменяющие запросы (защита от CSRF)
      "X-Requested-With": "portal",
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  let data: any = null;
  try {
    data = await resp.json();
  } catch {
    data = null;
  }
  if (!resp.ok) {
    const d = data?.detail ?? {};
    throw new ApiError(resp.status, d.code ?? "error", d.message ?? "Ошибка сервера", d.errors ?? []);
  }
  return data as T;
}

export type Competition = {
  phase: "before" | "running" | "after";
  start: string | null;
  end: string | null;
  profile_locked: boolean;
  teams_locked: boolean;
  tasks_visible: boolean;
  task_start: string | null;
  registration_end: string;
  server_time: string;
};

export type Profile = {
  last_name: string | null;
  first_name: string | null;
  middle_name: string | null;
  nickname: string | null;
  phone: string | null;
  phone_display: string | null;
  edu_type: "school" | "college" | null;
  region: string | null;
  city: string | null;
  institution: string | null;
  grade: number | null;
  pd_consent: boolean;
};

export type Me = {
  email: string;
  role: "participant" | "organizer" | "admin";
  must_change_password: boolean;
  profile: Profile | null;
  profile_status: "incomplete" | "review" | "ready" | null;
  profile_missing: string[];
  profile_progress: number;
  team_size: number;
  task_access_ready: boolean;
  ctfd_ready: boolean;
  competition: Competition;
};

export type Medal = { place: number; name: string; solver: string; bonus: number; mine: boolean };
type TeamPoints = { initial: number; minimum: number; bonus: number; podium: Medal[]; solver: string | null };
export type TaskSummary = TeamPoints & {
  id: number;
  name: string;
  category: string;
  value: number;
  solves: number | null;
  solved: boolean;
  locked: boolean;
};

export type Hint = { id: number; cost: number; title: string | null; content?: string; unlocked: boolean };

export type TaskDetail = TeamPoints & {
  has_team: boolean;
  rates: number[];
  id: number;
  name: string;
  category: string;
  value: number;
  description_html: string;
  connection_info: string | null;
  attribution: string | null;
  max_attempts: number;
  attempts: number;
  solves: number | null;
  solved: boolean;
  type: string;
  files: { index: number; name: string }[];
  hints: Hint[];
  can_submit: boolean;
};
