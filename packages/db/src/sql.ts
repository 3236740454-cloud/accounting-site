/**
 * 全部 SQL 语句集中在此（每条以 `/* <op> *​/` 标签开头）：
 * - 真实执行器下标签只是 SQL 注释；
 * - 内存执行器（./fake.ts）按标签分派到等价的内存实现，便于无真实 DB 的单元/集成测试。
 *
 * 列名一律 snake_case；repo 层（./repos/*）负责映射到 camelCase 领域对象。
 */

export const DAY_MS = 86_400_000;
/** 单日 activeMs 上限：16h（03 §8）。 */
export const MAX_DAILY_ACTIVE_MS = 16 * 60 * 60 * 1000;

/** review.commit 的参数位置（SQL 的 $1..$13 与内存执行器共用同一顺序）。 */
export const REVIEW_COMMIT_PARAMS = {
  userId: 0,
  questionId: 1,
  queueItemId: 2,
  rating: 3,
  correct: 4,
  elapsedMs: 5,
  dayKey: 6,
  reviewedAt: 7,
  idempotencyKey: 8,
  stateBefore: 9,
  stateAfter: 10,
  nextDueAt: 11,
  cap: 12,
} as const;

const REVIEW_COMMIT_SQL = `/* review.commit */
WITH prior AS (
  SELECT id, user_id, result
  FROM review_logs
  WHERE idempotency_key = $9
),
gate AS (
  SELECT 1 AS ok
  WHERE NOT EXISTS (SELECT 1 FROM prior)
    AND ($3::uuid IS NULL OR EXISTS (
      SELECT 1 FROM daily_queue_items
      WHERE id = $3::uuid AND user_id = $1::uuid AND question_id = $2 AND status = 'pending'
    ))
    AND NOT EXISTS (
      SELECT 1 FROM review_logs
      WHERE user_id = $1::uuid AND question_id = $2 AND day_key = $7::date
    )
),
logged AS (
  INSERT INTO review_logs (
    user_id, question_id, queue_item_id, rating, correct, elapsed_ms, day_key, reviewed_at,
    idempotency_key, state_before, state_after, result
  )
  SELECT
    $1::uuid, $2, $3::uuid, $4::smallint, $5::boolean, $6::int, $7::date, $8::timestamptz,
    $9, $10::jsonb, $11::jsonb,
    jsonb_build_object(
      'ok', true,
      'replayed', false,
      'state', $11::jsonb,
      'nextDueAt', $12::text,
      'today', jsonb_build_object(
        'dayKey', $7::text,
        'answered', (SELECT count(*) FROM review_logs WHERE user_id = $1::uuid AND day_key = $7::date) + 1,
        'cap', $13::int
      )
    )
  FROM gate
  ON CONFLICT DO NOTHING
  RETURNING id, result
),
state_upsert AS (
  INSERT INTO question_state (
    user_id, question_id, state, stability, difficulty, reps, lapses,
    last_review_at, next_due_at, elapsed_days, scheduled_days, last_rating, updated_at
  )
  SELECT
    $1::uuid, $2,
    ($11::jsonb->>'state')::smallint,
    ($11::jsonb->>'stability')::real,
    ($11::jsonb->>'difficulty')::real,
    ($11::jsonb->>'reps')::int,
    ($11::jsonb->>'lapses')::int,
    $8::timestamptz,
    $12::timestamptz,
    ($11::jsonb->>'elapsedDays')::int,
    ($11::jsonb->>'scheduledDays')::int,
    ($11::jsonb->>'lastRating')::smallint,
    $8::timestamptz
  FROM logged
  ON CONFLICT (user_id, question_id) DO UPDATE SET
    state = EXCLUDED.state,
    stability = EXCLUDED.stability,
    difficulty = EXCLUDED.difficulty,
    reps = EXCLUDED.reps,
    lapses = EXCLUDED.lapses,
    last_review_at = EXCLUDED.last_review_at,
    next_due_at = EXCLUDED.next_due_at,
    elapsed_days = EXCLUDED.elapsed_days,
    scheduled_days = EXCLUDED.scheduled_days,
    last_rating = EXCLUDED.last_rating,
    updated_at = EXCLUDED.updated_at
  RETURNING user_id
),
queue_done AS (
  UPDATE daily_queue_items
  SET status = 'done', done_at = $8::timestamptz
  WHERE id = $3::uuid AND user_id = $1::uuid AND status = 'pending'
    AND EXISTS (SELECT 1 FROM logged)
  RETURNING id
),
daily_upsert AS (
  INSERT INTO study_time_daily (user_id, day_key, question_ms, questions_answered, questions_correct)
  SELECT $1::uuid, $7::date, $6::int, 1, CASE WHEN $5::boolean THEN 1 ELSE 0 END
  FROM logged
  ON CONFLICT (user_id, day_key) DO UPDATE SET
    question_ms = study_time_daily.question_ms + EXCLUDED.question_ms,
    questions_answered = study_time_daily.questions_answered + 1,
    questions_correct = study_time_daily.questions_correct + EXCLUDED.questions_correct
  RETURNING user_id
)
SELECT
  (SELECT id FROM logged) AS log_id,
  (SELECT result FROM logged) AS result,
  (SELECT id FROM queue_done) AS done_id,
  (SELECT count(*) FROM gate) AS gate_ok,
  (SELECT result FROM prior) AS prior_result,
  (SELECT user_id FROM prior) AS prior_user_id`;

const QUEUE_JOINED_COLUMNS = `d.id, d.user_id, d.question_id, d.day_key, d.origin, d.status, d.position,
  d.created_at, d.done_at, d.skipped_at, d.evicted_at,
  q.state AS qs_state, q.stability AS qs_stability, q.difficulty AS qs_difficulty,
  q.reps AS qs_reps, q.lapses AS qs_lapses, q.next_due_at AS qs_next_due_at,
  q.last_review_at AS qs_last_review_at, q.elapsed_days AS qs_elapsed_days,
  q.scheduled_days AS qs_scheduled_days, q.last_rating AS qs_last_rating`;

export const SQL = {
  /* ---------------- users ---------------- */
  usersByEmail: `/* users.by_email */
SELECT * FROM users WHERE lower(email) = lower($1) LIMIT 1`,
  usersById: `/* users.by_id */
SELECT * FROM users WHERE id = $1::uuid LIMIT 1`,
  usersInsert: `/* users.insert */
INSERT INTO users (email, display_name, password_hash, settings, created_at, updated_at)
VALUES ($1, $2, $3, $4::jsonb, $5::timestamptz, $5::timestamptz)
RETURNING *`,
  usersUpdateSettings: `/* users.update_settings */
UPDATE users SET settings = $2::jsonb, updated_at = $3::timestamptz
WHERE id = $1::uuid
RETURNING *`,
  usersList: `/* users.list */
SELECT id, settings FROM users ORDER BY created_at ASC, id ASC`,

  /* ---------------- sessions ---------------- */
  sessionsInsert: `/* sessions.insert */
INSERT INTO sessions (user_id, token_hash, expires_at, created_at)
VALUES ($1::uuid, $2, $3::timestamptz, $4::timestamptz)
RETURNING id`,
  sessionsResolve: `/* sessions.resolve */
SELECT
  s.id AS session_id,
  u.id AS user_id, u.email, u.display_name, u.password_hash, u.settings,
  u.created_at, u.updated_at
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = $1
  AND s.revoked_at IS NULL
  AND s.expires_at > $2::timestamptz
LIMIT 1`,
  sessionsRevoke: `/* sessions.revoke */
UPDATE sessions SET revoked_at = $2::timestamptz
WHERE token_hash = $1 AND revoked_at IS NULL
RETURNING id`,

  /* ---------------- study sessions / daily time ---------------- */
  studySessionInsert: `/* study.session.insert */
INSERT INTO study_sessions (user_id, started_at, last_seen_at, day_key)
VALUES ($1::uuid, $2::timestamptz, $2::timestamptz, $3::date)
RETURNING id, started_at, day_key`,
  studySessionGet: `/* study.session.get */
SELECT * FROM study_sessions WHERE id = $1::uuid AND user_id = $2::uuid LIMIT 1`,
  studySessionHeartbeat: `/* study.session.heartbeat */
UPDATE study_sessions
SET active_ms = active_ms + $3::bigint, last_seen_at = $4::timestamptz
WHERE id = $1::uuid AND user_id = $2::uuid
RETURNING id, active_ms`,
  studySessionTouch: `/* study.session.touch */
UPDATE study_sessions SET last_seen_at = $3::timestamptz
WHERE id = $1::uuid AND user_id = $2::uuid
RETURNING id`,
  studySessionEnd: `/* study.session.end */
UPDATE study_sessions
SET ended_at = COALESCE(ended_at, $3::timestamptz),
    last_seen_at = $3::timestamptz,
    active_ms = GREATEST(active_ms, $4::bigint)
WHERE id = $1::uuid AND user_id = $2::uuid
RETURNING id, active_ms, ended_at`,
  studyDailyAddActive: `/* study.daily.add_active */
INSERT INTO study_time_daily (user_id, day_key, active_ms)
VALUES ($1::uuid, $2::date, LEAST($3::bigint, ${MAX_DAILY_ACTIVE_MS}))
ON CONFLICT (user_id, day_key) DO UPDATE SET
  active_ms = LEAST(study_time_daily.active_ms + EXCLUDED.active_ms, ${MAX_DAILY_ACTIVE_MS})
RETURNING active_ms`,
  studyDailyAddSession: `/* study.daily.add_session */
INSERT INTO study_time_daily (user_id, day_key, sessions_count)
VALUES ($1::uuid, $2::date, 1)
ON CONFLICT (user_id, day_key) DO UPDATE SET
  sessions_count = study_time_daily.sessions_count + 1
RETURNING sessions_count`,
  studyDailyGet: `/* study.daily.get */
SELECT * FROM study_time_daily WHERE user_id = $1::uuid AND day_key = $2::date LIMIT 1`,
  studyDailyRange: `/* study.daily.range */
SELECT * FROM study_time_daily
WHERE user_id = $1::uuid AND day_key >= $2::date AND day_key <= $3::date
ORDER BY day_key ASC`,

  /* ---------------- daily queue ---------------- */
  queuePending: `/* queue.pending */
SELECT * FROM daily_queue_items
WHERE user_id = $1::uuid AND status = 'pending'
ORDER BY created_at ASC, id ASC`,
  queueTodayAll: `/* queue.today_all */
SELECT * FROM daily_queue_items
WHERE user_id = $1::uuid AND day_key = $2::date
ORDER BY created_at ASC, id ASC`,
  queueTodayView: `/* queue.today_view */
SELECT ${QUEUE_JOINED_COLUMNS}
FROM daily_queue_items d
LEFT JOIN question_state q ON q.user_id = d.user_id AND q.question_id = d.question_id
WHERE d.user_id = $1::uuid AND (d.status = 'pending' OR d.day_key = $2::date)
ORDER BY d.created_at ASC, d.id ASC`,
  queuePendingByQuestion: `/* queue.pending_by_question */
SELECT ${QUEUE_JOINED_COLUMNS}
FROM daily_queue_items d
LEFT JOIN question_state q ON q.user_id = d.user_id AND q.question_id = d.question_id
WHERE d.user_id = $1::uuid AND d.question_id = $2 AND d.status = 'pending'
LIMIT 1`,
  queueAnsweredToday: `/* queue.answered_today */
SELECT DISTINCT question_id FROM review_logs
WHERE user_id = $1::uuid AND day_key = $2::date`,
  queueStatesAll: `/* queue.states_all */
SELECT * FROM question_state WHERE user_id = $1::uuid`,
  queueStateForQuestion: `/* queue.state_for_question */
SELECT * FROM question_state WHERE user_id = $1::uuid AND question_id = $2 LIMIT 1`,
  queueById: `/* queue.by_id */
SELECT * FROM daily_queue_items WHERE id = $1::uuid AND user_id = $2::uuid LIMIT 1`,
  queueInsertPending: `/* queue.insert_pending */
INSERT INTO daily_queue_items (user_id, question_id, day_key, origin, position, created_at)
VALUES ($1::uuid, $2, $3::date, $4, $5::int, $6::timestamptz)
ON CONFLICT (user_id, question_id) WHERE status = 'pending' DO NOTHING
RETURNING id, question_id`,
  queueEvict: `/* queue.evict */
UPDATE daily_queue_items SET status = 'evicted', evicted_at = $3::timestamptz
WHERE id = $2::uuid AND user_id = $1::uuid AND status = 'pending'
RETURNING id`,
  queueSkip: `/* queue.skip */
UPDATE daily_queue_items SET status = 'skipped', skipped_at = $3::timestamptz
WHERE id = $1::uuid AND user_id = $2::uuid AND status = 'pending'
RETURNING id`,

  /* ---------------- review ---------------- */
  reviewGetByIdem: `/* review.get_by_idem */
SELECT id, user_id, question_id, queue_item_id, rating, correct, elapsed_ms, day_key, reviewed_at,
       idempotency_key, state_before, state_after, result
FROM review_logs WHERE idempotency_key = $1 LIMIT 1`,
  reviewExistsToday: `/* review.exists_today */
SELECT 1 AS found FROM review_logs
WHERE user_id = $1::uuid AND question_id = $2 AND day_key = $3::date
LIMIT 1`,
  reviewCommit: REVIEW_COMMIT_SQL,

  /* ---------------- stats ---------------- */
  statsDayCounts: `/* stats.day_counts */
SELECT count(*)::int AS answered, count(*) FILTER (WHERE correct)::int AS correct
FROM review_logs WHERE user_id = $1::uuid AND day_key = $2::date`,
  statsAnsweredDayKeys: `/* stats.answered_day_keys */
SELECT DISTINCT day_key FROM review_logs WHERE user_id = $1::uuid ORDER BY day_key ASC`,
  statsWeekReviewCounts: `/* stats.week_review_counts */
SELECT day_key, count(*)::int AS answered, count(*) FILTER (WHERE correct)::int AS correct
FROM review_logs
WHERE user_id = $1::uuid AND day_key >= $2::date AND day_key <= $3::date
GROUP BY day_key`,
  statsQuestionAgg: `/* stats.question_agg */
SELECT question_id,
       count(*)::int AS attempts,
       count(*) FILTER (WHERE rating = 1)::int AS wrong,
       max(reviewed_at) FILTER (WHERE rating = 1) AS last_wrong_at
FROM review_logs WHERE user_id = $1::uuid
GROUP BY question_id`,
  statsMistakes: `/* stats.mistakes */
SELECT question_id,
       count(*) FILTER (WHERE rating = 1)::int AS wrong_count,
       max(reviewed_at) FILTER (WHERE rating = 1) AS last_wrong_at
FROM review_logs WHERE user_id = $1::uuid
GROUP BY question_id
HAVING count(*) FILTER (WHERE rating = 1) > 0
ORDER BY wrong_count DESC, last_wrong_at DESC NULLS LAST, question_id ASC
LIMIT $2::int`,

  /* ---------------- search ---------------- */
  searchInsert: `/* search.insert */
INSERT INTO search_logs (user_id, query, normalized, day_key, created_at)
VALUES ($1::uuid, $2, $3, $4::date, $5::timestamptz)
RETURNING id`,
  searchRecentAgg: `/* search.recent_agg */
SELECT normalized,
       (array_agg(query ORDER BY created_at DESC, id DESC))[1] AS query,
       count(*)::int AS count,
       max(created_at) AS last_at
FROM search_logs
WHERE user_id = $1::uuid AND day_key >= $2::date AND day_key <= $3::date
GROUP BY normalized
HAVING count(*) >= 2
ORDER BY count DESC, last_at DESC, query ASC
LIMIT $4::int`,

  /* ---------------- pins ---------------- */
  pinsList: `/* pins.list */
SELECT * FROM pins WHERE user_id = $1::uuid ORDER BY created_at DESC, id ASC`,
  pinsInsert: `/* pins.insert */
INSERT INTO pins (user_id, target_type, target_id, created_at)
VALUES ($1::uuid, $2, $3, $4::timestamptz)
ON CONFLICT (user_id, target_type, target_id) DO NOTHING
RETURNING *`,
  pinsByTarget: `/* pins.by_target */
SELECT * FROM pins WHERE user_id = $1::uuid AND target_type = $2 AND target_id = $3 LIMIT 1`,
  pinsDelete: `/* pins.delete */
DELETE FROM pins WHERE id = $1::uuid AND user_id = $2::uuid RETURNING id`,

  /* ---------------- feed events ---------------- */
  feedInsert: `/* feed.insert */
INSERT INTO feed_events (user_id, question_id, queue_item_id, event_type, dwell_ms, day_key, created_at)
VALUES ($1::uuid, $2, $3::uuid, $4, $5::int, $6::date, $7::timestamptz)
RETURNING id`,

  /* ---------------- insights / forget_events（第二轮 08 §4） ---------------- */
  insightsStateUpdate: `/* insights.state_update */
UPDATE question_state
SET stability = $3::real, next_due_at = $4::timestamptz, lapses = $5::int, updated_at = $6::timestamptz
WHERE user_id = $1::uuid AND question_id = $2 AND state > 0
RETURNING question_id, stability, next_due_at, lapses`,
  insightsStateRestore: `/* insights.state_restore */
UPDATE question_state
SET stability = $3::real, next_due_at = $4::timestamptz, lapses = $5::int, updated_at = $6::timestamptz
WHERE user_id = $1::uuid AND question_id = $2
RETURNING question_id, stability, next_due_at, lapses`,
  insightsForgetInsert: `/* insights.forget_insert */
INSERT INTO forget_events (user_id, kp_id, kind, created_at, adjustments)
VALUES ($1::uuid, $2, $3, $4::timestamptz, $5::jsonb)
RETURNING id, created_at`,
  insightsForgetGet: `/* insights.forget_get */
SELECT * FROM forget_events WHERE id = $1::uuid AND user_id = $2::uuid LIMIT 1`,
  insightsForgetRevoke: `/* insights.forget_revoke */
UPDATE forget_events SET revoked_at = $3::timestamptz
WHERE id = $1::uuid AND user_id = $2::uuid AND revoked_at IS NULL
RETURNING id, kp_id, adjustments`,
  insightsForgetActive: `/* insights.forget_active */
SELECT * FROM forget_events WHERE user_id = $1::uuid AND revoked_at IS NULL ORDER BY created_at ASC, id ASC`,

  /* ---------------- feynman_notes（第二轮 08 §4） ---------------- */
  feynmanNoteInsert: `/* feynman.note_insert */
INSERT INTO feynman_notes (user_id, kp_id, text, score, review, created_at)
VALUES ($1::uuid, $2, $3, $4::int, $5::jsonb, $6::timestamptz)
RETURNING id, created_at`,
  feynmanNoteList: `/* feynman.note_list */
SELECT * FROM feynman_notes
WHERE user_id = $1::uuid AND ($2::text IS NULL OR kp_id = $2)
ORDER BY created_at DESC, id DESC
LIMIT $3::int`,
} as const;
