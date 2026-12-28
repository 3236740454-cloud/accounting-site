/**
 * 内存执行器：无真实数据库时测试 packages/db 与 apps/api 的完整语义。
 *
 * - 按 sql.ts 的 `/* tag *​/` 标签分派，语义与对应 SQL 语句一致（特别是 review.commit 的
 *   gate/ON CONFLICT/CTE 顺序，与真实 Postgres 行为对齐）。
 * - query 与 transaction 都在同一个同步临界区内完成（模拟 DB 端串行提交），因此
 *   Promise.all 并发请求等价于靠唯一约束/串行化保证不变量。
 * - transaction 失败时整批回滚。
 * - 记录全部调用（calls）供测试断言写库顺序。
 */
import type { SqlExecutor, SqlQuery } from './executor';
import { MAX_DAILY_ACTIVE_MS, REVIEW_COMMIT_PARAMS } from './sql';
import { dayKeyOf, toIsoRequired, type CardState } from './types';

interface MemoryState {
  users: Array<Record<string, unknown>>;
  sessions: Array<Record<string, unknown>>;
  study_sessions: Array<Record<string, unknown>>;
  study_time_daily: Array<Record<string, unknown>>;
  question_state: Array<Record<string, unknown>>;
  review_logs: Array<Record<string, unknown>>;
  daily_queue_items: Array<Record<string, unknown>>;
  search_logs: Array<Record<string, unknown>>;
  pins: Array<Record<string, unknown>>;
  feed_events: Array<Record<string, unknown>>;
  user_systems: Array<Record<string, unknown>>;
  forget_events: Array<Record<string, unknown>>;
  feynman_notes: Array<Record<string, unknown>>;
  tables: Set<string>;
  indexes: Set<string>;
}

export interface MemoryCall {
  mode: 'query' | 'transaction';
  tag: string;
  params: readonly unknown[];
}

export interface MemoryExecutor extends SqlExecutor {
  calls: MemoryCall[];
  state: MemoryState;
  /** 复位数据但保留表结构。 */
  reset(): void;
}

class SqlError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'SqlError';
    this.code = code;
  }
}

function emptyState(): MemoryState {
  return {
    users: [],
    sessions: [],
    study_sessions: [],
    study_time_daily: [],
    question_state: [],
    review_logs: [],
    daily_queue_items: [],
    search_logs: [],
    pins: [],
    feed_events: [],
    user_systems: [],
    forget_events: [],
    feynman_notes: [],
    tables: new Set<string>(),
    indexes: new Set<string>(),
  };
}

const DDL_RE = /^\s*CREATE\s+(TABLE|UNIQUE\s+INDEX|INDEX)\s+(IF\s+NOT\s+EXISTS\s+)?(\w+)/i;
const TAG_RE = /^\s*\/\*\s*([A-Za-z0-9_.]+)\s*\*\//;

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

function asString(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

function asJson(v: unknown): unknown {
  if (typeof v === 'string') {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  return v;
}

export function createMemoryExecutor(): MemoryExecutor {
  const state = emptyState();
  const calls: MemoryCall[] = [];
  let counter = 0;
  const uuid = () =>
    `00000000-0000-4000-8000-${(++counter).toString(16).padStart(12, '0')}`;

  const dayOf = (v: unknown) => dayKeyOf(v as string | Date);

  function mistakesForUser(userId: string) {
    const map = new Map<string, { question_id: string; wrong: number; last_wrong_at: string | null }>();
    for (const l of state.review_logs) {
      if (l.user_id !== userId || Number(l.rating) !== 1) continue;
      const q = asString(l.question_id);
      const cur = map.get(q) ?? { question_id: q, wrong: 0, last_wrong_at: null };
      cur.wrong += 1;
      const at = toIsoRequired(l.reviewed_at as string);
      if (!cur.last_wrong_at || at > cur.last_wrong_at) cur.last_wrong_at = at;
      map.set(q, cur);
    }
    return [...map.values()].sort(
      (a, b) =>
        b.wrong - a.wrong ||
        (a.last_wrong_at === b.last_wrong_at
          ? a.question_id.localeCompare(b.question_id)
          : a.last_wrong_at === null
            ? 1
            : b.last_wrong_at === null
              ? -1
              : a.last_wrong_at < b.last_wrong_at
                ? 1
                : -1),
    );
  }

  function handle(text: string, params: readonly unknown[]): unknown[] {
    const ddl = DDL_RE.exec(text);
    if (ddl) {
      const kind = ddl[1].toUpperCase().replace(/\s+/g, ' ');
      const ifNotExists = Boolean(ddl[2]);
      const name = ddl[3];
      if (!ifNotExists) {
        throw new SqlError('DDL', `non-idempotent DDL: ${kind} ${name}`);
      }
      if (kind === 'TABLE') state.tables.add(name);
      else state.indexes.add(name);
      return [];
    }

    const tagMatch = TAG_RE.exec(text);
    if (!tagMatch) {
      throw new SqlError('UNSUPPORTED_SQL', `unsupported SQL in memory executor: ${text.slice(0, 80)}`);
    }
    const tag = tagMatch[1];
    const p = params;

    switch (tag) {
      /* ------------------------------ users ------------------------------ */
      case 'users.by_email': {
        const email = asString(p[0]).toLowerCase();
        return state.users
          .filter((u) => asString(u.email).toLowerCase() === email)
          .slice(0, 1)
          .map(clone);
      }
      case 'users.by_id':
        return state.users.filter((u) => u.id === p[0]).slice(0, 1).map(clone);
      case 'users.insert': {
        const email = asString(p[0]);
        if (state.users.some((u) => asString(u.email).toLowerCase() === email.toLowerCase())) {
          throw new SqlError('23505', 'users_email_lower_uq violation');
        }
        const row = {
          id: uuid(),
          email,
          display_name: p[1],
          password_hash: p[2],
          settings: asJson(p[3]),
          created_at: p[4],
          updated_at: p[4],
        };
        state.users.push(row);
        return [clone(row)];
      }
      case 'users.update_settings': {
        const user = state.users.find((u) => u.id === p[0]);
        if (!user) return [];
        user.settings = asJson(p[1]);
        user.updated_at = p[2];
        return [clone(user)];
      }
      case 'users.list':
        return state.users
          .slice()
          .sort((a, b) => {
            const ta = Date.parse(asString(a.created_at));
            const tb = Date.parse(asString(b.created_at));
            return ta - tb || asString(a.id).localeCompare(asString(b.id));
          })
          .map((u) => ({ id: u.id, settings: clone(u.settings) }));

      /* ---------------------------- sessions ----------------------------- */
      case 'sessions.insert': {
        if (state.sessions.some((s) => s.token_hash === p[1])) {
          throw new SqlError('23505', 'sessions_token_hash_key violation');
        }
        const row = {
          id: uuid(),
          user_id: p[0],
          token_hash: p[1],
          expires_at: p[2],
          created_at: p[3],
          revoked_at: null,
        };
        state.sessions.push(row);
        return [{ id: row.id }];
      }
      case 'sessions.resolve': {
        const now = Date.parse(asString(p[1]));
        const s = state.sessions.find(
          (x) =>
            x.token_hash === p[0] &&
            x.revoked_at === null &&
            Date.parse(asString(x.expires_at)) > now,
        );
        if (!s) return [];
        const u = state.users.find((x) => x.id === s.user_id);
        if (!u) return [];
        return [
          {
            session_id: s.id,
            user_id: u.id,
            email: u.email,
            display_name: u.display_name,
            password_hash: u.password_hash,
            settings: clone(u.settings),
            created_at: u.created_at,
            updated_at: u.updated_at,
          },
        ];
      }
      case 'sessions.revoke': {
        const s = state.sessions.find((x) => x.token_hash === p[0] && x.revoked_at === null);
        if (!s) return [];
        s.revoked_at = p[1];
        return [{ id: s.id }];
      }

      /* ------------------------- study sessions -------------------------- */
      case 'study.session.insert': {
        const row = {
          id: uuid(),
          user_id: p[0],
          started_at: p[1],
          last_seen_at: p[1],
          ended_at: null,
          active_ms: 0,
          day_key: p[2],
        };
        state.study_sessions.push(row);
        return [{ id: row.id, started_at: row.started_at, day_key: row.day_key }];
      }
      case 'study.session.get':
        return state.study_sessions
          .filter((s) => s.id === p[0] && s.user_id === p[1])
          .slice(0, 1)
          .map(clone);
      case 'study.session.heartbeat': {
        const s = state.study_sessions.find((x) => x.id === p[0] && x.user_id === p[1]);
        if (!s) return [];
        s.active_ms = Number(s.active_ms) + Number(p[2]);
        s.last_seen_at = p[3];
        return [{ id: s.id, active_ms: s.active_ms }];
      }
      case 'study.session.touch': {
        const s = state.study_sessions.find((x) => x.id === p[0] && x.user_id === p[1]);
        if (!s) return [];
        s.last_seen_at = p[2];
        return [{ id: s.id }];
      }
      case 'study.session.end': {
        const s = state.study_sessions.find((x) => x.id === p[0] && x.user_id === p[1]);
        if (!s) return [];
        s.ended_at = s.ended_at ?? p[2];
        s.last_seen_at = p[2];
        s.active_ms = Math.max(Number(s.active_ms), Number(p[3]));
        return [{ id: s.id, active_ms: s.active_ms, ended_at: s.ended_at }];
      }
      case 'study.daily.add_active': {
        const delta = Math.min(Number(p[2]), MAX_DAILY_ACTIVE_MS);
        let row = state.study_time_daily.find((d) => d.user_id === p[0] && d.day_key === p[1]);
        if (!row) {
          row = {
            user_id: p[0],
            day_key: p[1],
            active_ms: 0,
            question_ms: 0,
            sessions_count: 0,
            questions_answered: 0,
            questions_correct: 0,
          };
          state.study_time_daily.push(row);
        }
        row.active_ms = Math.min(Number(row.active_ms) + delta, MAX_DAILY_ACTIVE_MS);
        return [{ active_ms: row.active_ms }];
      }
      case 'study.daily.add_session': {
        let row = state.study_time_daily.find((d) => d.user_id === p[0] && d.day_key === p[1]);
        if (!row) {
          row = {
            user_id: p[0],
            day_key: p[1],
            active_ms: 0,
            question_ms: 0,
            sessions_count: 0,
            questions_answered: 0,
            questions_correct: 0,
          };
          state.study_time_daily.push(row);
        }
        row.sessions_count = Number(row.sessions_count) + 1;
        return [{ sessions_count: row.sessions_count }];
      }
      case 'study.daily.get':
        return state.study_time_daily
          .filter((d) => d.user_id === p[0] && d.day_key === p[1])
          .slice(0, 1)
          .map(clone);
      case 'study.daily.range':
        return state.study_time_daily
          .filter((d) => d.user_id === p[0] && (d.day_key as string) >= asString(p[1]) && (d.day_key as string) <= asString(p[2]))
          .sort((a, b) => asString(a.day_key).localeCompare(asString(b.day_key)))
          .map(clone);

      /* --------------------------- daily queue --------------------------- */
      case 'queue.pending':
        return state.daily_queue_items
          .filter((d) => d.user_id === p[0] && d.status === 'pending')
          .sort((a, b) => cmpCreated(a, b))
          .map(clone);
      case 'queue.today_all':
        return state.daily_queue_items
          .filter((d) => d.user_id === p[0] && dayOf(d.day_key) === p[1])
          .sort(cmpCreated)
          .map(clone);
      case 'queue.today_view': {
        return state.daily_queue_items
          .filter((d) => d.user_id === p[0] && (d.status === 'pending' || dayOf(d.day_key) === p[1]))
          .sort(cmpCreated)
          .map((d) => joined(d));
      }
      case 'queue.pending_by_question': {
        const d = state.daily_queue_items
          .filter((x) => x.user_id === p[0] && x.question_id === p[1] && x.status === 'pending')
          .sort(cmpCreated)[0];
        return d ? [joined(d)] : [];
      }
      case 'queue.answered_today': {
        const seen = new Set<string>();
        for (const l of state.review_logs) {
          if (l.user_id === p[0] && dayOf(l.day_key) === p[1]) seen.add(asString(l.question_id));
        }
        return [...seen].map((question_id) => ({ question_id }));
      }
      case 'queue.states_all':
        return state.question_state.filter((s) => s.user_id === p[0]).map(clone);
      case 'queue.state_for_question':
        return state.question_state
          .filter((s) => s.user_id === p[0] && s.question_id === p[1])
          .slice(0, 1)
          .map(clone);
      case 'queue.by_id':
        return state.daily_queue_items
          .filter((d) => d.id === p[0] && d.user_id === p[1])
          .slice(0, 1)
          .map(clone);
      case 'queue.insert_pending': {
        if (state.daily_queue_items.some((d) => d.user_id === p[0] && d.question_id === p[1] && d.status === 'pending')) {
          return []; // ON CONFLICT DO NOTHING
        }
        const row = {
          id: uuid(),
          user_id: p[0],
          question_id: p[1],
          day_key: p[2],
          origin: p[3],
          status: 'pending',
          position: Number(p[4]),
          created_at: p[5],
          done_at: null,
          skipped_at: null,
          evicted_at: null,
        };
        state.daily_queue_items.push(row);
        return [{ id: row.id, question_id: row.question_id }];
      }
      case 'queue.evict': {
        const d = state.daily_queue_items.find((x) => x.id === p[1] && x.user_id === p[0] && x.status === 'pending');
        if (!d) return [];
        d.status = 'evicted';
        d.evicted_at = p[2];
        return [{ id: d.id }];
      }
      case 'queue.skip': {
        const d = state.daily_queue_items.find((x) => x.id === p[0] && x.user_id === p[1] && x.status === 'pending');
        if (!d) return [];
        d.status = 'skipped';
        d.skipped_at = p[2];
        return [{ id: d.id }];
      }

      /* ------------------------------ review ----------------------------- */
      case 'review.get_by_idem':
        return state.review_logs
          .filter((l) => l.idempotency_key === p[0])
          .slice(0, 1)
          .map(clone);
      case 'review.exists_today':
        return state.review_logs.some(
          (l) => l.user_id === p[0] && l.question_id === p[1] && dayOf(l.day_key) === p[2],
        )
          ? [{ found: 1 }]
          : [];
      case 'review.commit': {
        const K = REVIEW_COMMIT_PARAMS;
        const [userId, questionId, queueItemId, rating, correct, elapsedMs, dayKey, reviewedAt, idemKey, stateBeforeRaw, stateAfterRaw, nextDueAt, cap] = [
          p[K.userId],
          p[K.questionId],
          p[K.queueItemId],
          p[K.rating],
          p[K.correct],
          p[K.elapsedMs],
          p[K.dayKey],
          p[K.reviewedAt],
          p[K.idempotencyKey],
          p[K.stateBefore],
          p[K.stateAfter],
          p[K.nextDueAt],
          p[K.cap],
        ];
        calls.push({ mode: 'transaction', tag: 'review.step.gate', params: [userId, questionId, idemKey] });
        const prior = state.review_logs.find((l) => l.idempotency_key === idemKey);
        const itemOk =
          queueItemId === null ||
          queueItemId === undefined ||
          state.daily_queue_items.some(
            (d) =>
              d.id === queueItemId &&
              d.user_id === userId &&
              d.question_id === questionId &&
              d.status === 'pending',
          );
        const dayDup = state.review_logs.some(
          (l) => l.user_id === userId && l.question_id === questionId && dayOf(l.day_key) === dayKey,
        );
        const gateOk = !prior && itemOk && !dayDup;
        if (!gateOk) {
          return [
            {
              log_id: null,
              result: null,
              done_id: null,
              gate_ok: 0,
              prior_result: prior ? clone(prior.result) : null,
              prior_user_id: prior ? prior.user_id : null,
            },
          ];
        }
        const stateAfter = asJson(stateAfterRaw) as CardState;
        const stateBefore = stateBeforeRaw === null || stateBeforeRaw === undefined ? null : asJson(stateBeforeRaw);
        const answeredBefore = state.review_logs.filter(
          (l) => l.user_id === userId && dayOf(l.day_key) === dayKey,
        ).length;
        const result = {
          ok: true,
          replayed: false,
          state: stateAfter,
          nextDueAt,
          today: { dayKey, answered: answeredBefore + 1, cap },
        };
        const logId = uuid();
        state.review_logs.push({
          id: logId,
          user_id: userId,
          question_id: questionId,
          queue_item_id: queueItemId ?? null,
          rating,
          correct,
          elapsed_ms: elapsedMs,
          day_key: dayKey,
          reviewed_at: reviewedAt,
          idempotency_key: idemKey,
          state_before: stateBefore,
          state_after: stateAfter,
          result,
        });
        calls.push({ mode: 'transaction', tag: 'review.step.insert_log', params: [logId] });
        // state_upsert（INSERT ... ON CONFLICT (user_id, question_id) DO UPDATE）
        const existing = state.question_state.find((s) => s.user_id === userId && s.question_id === questionId);
        const mapped = {
          user_id: userId,
          question_id: questionId,
          state: stateAfter.state,
          stability: stateAfter.stability,
          difficulty: stateAfter.difficulty,
          reps: stateAfter.reps,
          lapses: stateAfter.lapses,
          last_review_at: reviewedAt,
          next_due_at: nextDueAt,
          elapsed_days: stateAfter.elapsedDays,
          scheduled_days: stateAfter.scheduledDays,
          last_rating: stateAfter.lastRating,
          updated_at: reviewedAt,
        };
        if (existing) Object.assign(existing, mapped);
        else state.question_state.push(mapped);
        calls.push({ mode: 'transaction', tag: 'review.step.upsert_question_state', params: [userId, questionId] });
        // queue_done
        let doneId: string | null = null;
        if (queueItemId !== null && queueItemId !== undefined) {
          const d = state.daily_queue_items.find(
            (x) => x.id === queueItemId && x.user_id === userId && x.status === 'pending',
          );
          if (d) {
            d.status = 'done';
            d.done_at = reviewedAt;
            doneId = asString(d.id);
          }
        }
        if (doneId !== null) {
          calls.push({ mode: 'transaction', tag: 'review.step.mark_queue_item_done', params: [doneId] });
        }
        // daily_upsert
        let daily = state.study_time_daily.find((d) => d.user_id === userId && d.day_key === dayKey);
        if (!daily) {
          daily = {
            user_id: userId,
            day_key: dayKey,
            active_ms: 0,
            question_ms: 0,
            sessions_count: 0,
            questions_answered: 0,
            questions_correct: 0,
          };
          state.study_time_daily.push(daily);
        }
        daily.question_ms = Number(daily.question_ms) + Number(elapsedMs);
        daily.questions_answered = Number(daily.questions_answered) + 1;
        daily.questions_correct = Number(daily.questions_correct) + (correct ? 1 : 0);
        calls.push({ mode: 'transaction', tag: 'review.step.upsert_study_time_daily', params: [userId, dayKey] });
        return [
          {
            log_id: logId,
            result,
            done_id: doneId,
            gate_ok: 1,
            prior_result: null,
            prior_user_id: null,
          },
        ];
      }

      /* ------------------------------ stats ------------------------------ */
      case 'stats.day_counts': {
        const rows = state.review_logs.filter((l) => l.user_id === p[0] && dayOf(l.day_key) === p[1]);
        return [{ answered: rows.length, correct: rows.filter((l) => l.correct === true).length }];
      }
      case 'stats.answered_day_keys': {
        const keys = new Set<string>();
        for (const l of state.review_logs) if (l.user_id === p[0]) keys.add(dayOf(l.day_key));
        return [...keys].sort().map((day_key) => ({ day_key }));
      }
      case 'stats.week_review_counts': {
        const byDay = new Map<string, { day_key: string; answered: number; correct: number }>();
        for (const l of state.review_logs) {
          if (l.user_id !== p[0]) continue;
          const dk = dayOf(l.day_key);
          if (dk < asString(p[1]) || dk > asString(p[2])) continue;
          const cur = byDay.get(dk) ?? { day_key: dk, answered: 0, correct: 0 };
          cur.answered += 1;
          if (l.correct === true) cur.correct += 1;
          byDay.set(dk, cur);
        }
        return [...byDay.values()];
      }
      case 'stats.question_agg': {
        const byQ = new Map<string, { question_id: string; attempts: number; wrong: number; last_wrong_at: string | null }>();
        for (const l of state.review_logs) {
          if (l.user_id !== p[0]) continue;
          const q = asString(l.question_id);
          const cur = byQ.get(q) ?? { question_id: q, attempts: 0, wrong: 0, last_wrong_at: null };
          cur.attempts += 1;
          if (Number(l.rating) === 1) {
            cur.wrong += 1;
            const at = toIsoRequired(l.reviewed_at as string);
            if (!cur.last_wrong_at || at > cur.last_wrong_at) cur.last_wrong_at = at;
          }
          byQ.set(q, cur);
        }
        return [...byQ.values()];
      }
      case 'stats.mistakes': {
        const map = mistakesForUser(asString(p[0]));
        return map.slice(0, Number(p[1])).map((m) => ({
          question_id: m.question_id,
          wrong_count: m.wrong,
          last_wrong_at: m.last_wrong_at,
        }));
      }

      /* ----------------------------- search ------------------------------ */
      case 'search.insert': {
        const row = {
          id: uuid(),
          user_id: p[0],
          query: p[1],
          normalized: p[2],
          day_key: p[3],
          created_at: p[4],
        };
        state.search_logs.push(row);
        return [{ id: row.id }];
      }
      case 'search.recent_agg': {
        const groups = new Map<string, { query: string; last_at: string; last_id: string; count: number }>();
        for (const l of state.search_logs) {
          if (l.user_id !== p[0]) continue;
          const dk = dayOf(l.day_key);
          if (dk < asString(p[1]) || dk > asString(p[2])) continue;
          const norm = asString(l.normalized);
          const cur = groups.get(norm);
          const at = toIsoRequired(l.created_at as string);
          const id = asString(l.id);
          if (!cur) {
            groups.set(norm, { query: asString(l.query), last_at: at, last_id: id, count: 1 });
          } else {
            cur.count += 1;
            if (at > cur.last_at || (at === cur.last_at && id > cur.last_id)) {
              cur.query = asString(l.query);
              cur.last_at = at;
              cur.last_id = id;
            }
          }
        }
        const rows = [...groups.values()].filter((g) => g.count >= 2);
        rows.sort((a, b) => b.count - a.count || (a.last_at < b.last_at ? 1 : a.last_at > b.last_at ? -1 : a.query.localeCompare(b.query)));
        return rows.slice(0, Number(p[3])).map((g) => ({
          normalized: undefined,
          query: g.query,
          count: g.count,
          last_at: g.last_at,
        }));
      }

      /* ------------------------------ pins ------------------------------- */
      case 'pins.list':
        return state.pins
          .filter((x) => x.user_id === p[0])
          .sort((a, b) => {
            const ta = Date.parse(asString(a.created_at));
            const tb = Date.parse(asString(b.created_at));
            return tb - ta || asString(a.id).localeCompare(asString(b.id));
          })
          .map(clone);
      case 'pins.insert': {
        if (state.pins.some((x) => x.user_id === p[0] && x.target_type === p[1] && x.target_id === p[2])) {
          return []; // ON CONFLICT DO NOTHING
        }
        const row = {
          id: uuid(),
          user_id: p[0],
          target_type: p[1],
          target_id: p[2],
          created_at: p[3],
        };
        state.pins.push(row);
        return [clone(row)];
      }
      case 'pins.by_target':
        return state.pins
          .filter((x) => x.user_id === p[0] && x.target_type === p[1] && x.target_id === p[2])
          .slice(0, 1)
          .map(clone);
      case 'pins.delete': {
        const idx = state.pins.findIndex((x) => x.id === p[0] && x.user_id === p[1]);
        if (idx < 0) return [];
        const [removed] = state.pins.splice(idx, 1);
        return [{ id: removed.id }];
      }

      /* --------------------------- feed events --------------------------- */
      case 'feed.insert': {
        const row = {
          id: uuid(),
          user_id: p[0],
          question_id: p[1],
          queue_item_id: p[2] ?? null,
          event_type: p[3],
          dwell_ms: p[4] ?? null,
          day_key: p[5],
          created_at: p[6],
        };
        state.feed_events.push(row);
        return [{ id: row.id }];
      }

      /* ---------------------- insights / forget events ------------------- */
      case 'insights.state_update': {
        // [user_id, question_id, stability, next_due_at, lapses, updated_at]；仅 state > 0 的行。
        const row = state.question_state.find(
          (x) => x.user_id === p[0] && x.question_id === p[1] && Number(x.state) > 0,
        );
        if (!row) return [];
        row.stability = p[2];
        row.next_due_at = p[3] ?? null;
        row.lapses = p[4];
        row.updated_at = p[5];
        return [
          {
            question_id: row.question_id,
            stability: row.stability,
            next_due_at: row.next_due_at,
            lapses: row.lapses,
          },
        ];
      }
      case 'insights.state_restore': {
        const row = state.question_state.find((x) => x.user_id === p[0] && x.question_id === p[1]);
        if (!row) return [];
        row.stability = p[2];
        row.next_due_at = p[3] ?? null;
        row.lapses = p[4];
        row.updated_at = p[5];
        return [
          {
            question_id: row.question_id,
            stability: row.stability,
            next_due_at: row.next_due_at,
            lapses: row.lapses,
          },
        ];
      }
      case 'insights.forget_insert': {
        // [user_id, kp_id, kind, created_at, adjustments(jsonb)]
        const row = {
          id: uuid(),
          user_id: p[0],
          kp_id: p[1],
          kind: p[2],
          created_at: p[3],
          adjustments: clone(asJson(p[4]) ?? []),
          revoked_at: null,
        };
        state.forget_events.push(row);
        return [{ id: row.id, created_at: row.created_at }];
      }
      case 'insights.forget_get':
        return state.forget_events
          .filter((x) => x.id === p[0] && x.user_id === p[1])
          .slice(0, 1)
          .map(clone);
      case 'insights.forget_revoke': {
        const row = state.forget_events.find(
          (x) =>
            x.id === p[0] &&
            x.user_id === p[1] &&
            (x.revoked_at === null || x.revoked_at === undefined),
        );
        if (!row) return [];
        row.revoked_at = p[2];
        return [{ id: row.id, kp_id: row.kp_id, adjustments: clone(row.adjustments) }];
      }
      case 'insights.forget_active':
        return state.forget_events
          .filter(
            (x) =>
              x.user_id === p[0] && (x.revoked_at === null || x.revoked_at === undefined),
          )
          .sort(cmpCreated)
          .map(clone);

      /* --------------------------- feynman notes ------------------------- */
      case 'feynman.note_insert': {
        // [user_id, kp_id, text, score, review(jsonb|null), created_at]
        const row = {
          id: uuid(),
          user_id: p[0],
          kp_id: p[1],
          text: p[2],
          score: p[3] ?? null,
          review: p[4] === null || p[4] === undefined ? null : clone(asJson(p[4])),
          created_at: p[5],
        };
        state.feynman_notes.push(row);
        return [{ id: row.id, created_at: row.created_at }];
      }
      case 'feynman.note_list':
        return state.feynman_notes
          .filter(
            (x) =>
              x.user_id === p[0] &&
              (p[1] === null || p[1] === undefined || x.kp_id === p[1]),
          )
          .sort((a, b) => {
            const ta = Date.parse(asString(a.created_at));
            const tb = Date.parse(asString(b.created_at));
            return tb - ta || asString(b.id).localeCompare(asString(a.id));
          })
          .slice(0, Number(p[2]))
          .map(clone);

      default:
        throw new SqlError('UNSUPPORTED_SQL', `unsupported SQL tag in memory executor: ${tag}`);
    }
  }

  function cmpCreated(a: Record<string, unknown>, b: Record<string, unknown>): number {
    const ta = Date.parse(asString(a.created_at));
    const tb = Date.parse(asString(b.created_at));
    return ta - tb || asString(a.id).localeCompare(asString(b.id));
  }

  function joined(d: Record<string, unknown>): Record<string, unknown> {
    const qs = state.question_state.find((s) => s.user_id === d.user_id && s.question_id === d.question_id);
    return {
      ...clone(d),
      qs_state: qs ? qs.state : null,
      qs_stability: qs ? qs.stability : null,
      qs_difficulty: qs ? qs.difficulty : null,
      qs_reps: qs ? qs.reps : null,
      qs_lapses: qs ? qs.lapses : null,
      qs_next_due_at: qs ? qs.next_due_at : null,
      qs_last_review_at: qs ? qs.last_review_at : null,
      qs_elapsed_days: qs ? qs.elapsed_days : null,
      qs_scheduled_days: qs ? qs.scheduled_days : null,
      qs_last_rating: qs ? qs.last_rating : null,
    };
  }

  function tagOf(text: string): string {
    const m = TAG_RE.exec(text);
    if (m) return m[1];
    const d = DDL_RE.exec(text);
    if (d) return `DDL:${d[1].toUpperCase().replace(/\s+/g, ' ')}:${d[3]}`;
    return text.slice(0, 40);
  }

  function snapshot(): MemoryState {
    return clone(state);
  }

  function restore(snap: MemoryState): void {
    const sets = { tables: state.tables, indexes: state.indexes };
    Object.assign(state, snap);
    state.tables = sets.tables;
    state.indexes = sets.indexes;
  }

  const executor: MemoryExecutor = {
    calls,
    state,
    reset() {
      const fresh = emptyState();
      Object.assign(state, fresh);
      state.tables = fresh.tables;
      state.indexes = fresh.indexes;
      calls.length = 0;
      counter = 0;
    },
    async query<T = Record<string, unknown>>(text: string, params: readonly unknown[] = []): Promise<T[]> {
      calls.push({ mode: 'query', tag: tagOf(text), params: [...params] });
      const before = snapshot();
      try {
        return handle(text, params) as T[];
      } catch (err) {
        restore(before);
        throw err;
      }
    },
    async transaction<T = Record<string, unknown>>(queries: readonly SqlQuery[]): Promise<T[][]> {
      const before = snapshot();
      const out: T[][] = [];
      try {
        for (const q of queries) {
          calls.push({ mode: 'transaction', tag: tagOf(q.text), params: [...q.params] });
          out.push(handle(q.text, q.params) as T[]);
        }
        return out;
      } catch (err) {
        restore(before);
        throw err;
      }
    },
  };

  return executor;
}
