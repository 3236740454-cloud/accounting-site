#!/usr/bin/env node
/**
 * apps/api 全链路 e2e（对一个「正在运行且有真实 Neon 数据库」的 API 服务器发 fetch 请求）。
 *
 * 用法（仓库根）：
 *   1) 终端 A（服务端必须带 DATABASE_URL；端口 8788 避免与占用 8787 的本机其它服务冲突）：
 *        DATABASE_URL='postgresql://...' CRON_SECRET='dev-secret' PORT=8788 npm run dev:api
 *   2) 终端 B：
 *        DATABASE_URL='postgresql://...' CRON_SECRET='dev-secret' node apps/api/test/e2e.mjs
 *      可选：E2E_BASE_URL=http://localhost:8788（默认即此值）
 *      可选：E2E_ACCEPT_RUNNING_SERVER=1  —— 本机没配 DATABASE_URL、但服务器已经连好库时仍强制跑。
 *
 * 无 DATABASE_URL 时：打印「如何跑」并作为 SKIP 退出（exit 0），不向服务器发任何请求。
 * 可重复执行：每次用唯一 email（e2e+<时间戳随机>@example.com）注册，不依赖上次遗留数据；
 * 队列为空时用 POST /api/queue/add 选一道 e2e 自身的题再作答，不依赖内容仓库是否可访问。
 * 流程：health → register(201) → login(200) → me → queue today → queue add → review(含幂等重放)
 *       → stats today/week/mistakes → settings GET/PATCH → pins POST/GET/DELETE → logout(204) → me 401
 *       → insights overview/forgetting/forget(422 NO_LEARNING) → feynman notes POST/GET + review(200|502 LLM_UNAVAILABLE)
 *       →（若给了 CRON_SECRET）cron 错/对 secret。
 */

const baseUrl = (process.env.E2E_BASE_URL ?? process.env.BASE_URL ?? 'http://localhost:8788').replace(/\/$/, '');
const hasDb = Boolean(process.env.DATABASE_URL);
const force = process.env.E2E_ACCEPT_RUNNING_SERVER === '1';

if (!hasDb && !force) {
  console.log('[e2e] SKIP：未设置 DATABASE_URL。');
  console.log('[e2e] 如何跑：');
  console.log('[e2e]   终端 A：DATABASE_URL=\'postgresql://<user>:<pass>@<host>/<db>?sslmode=require\' CRON_SECRET=dev-secret PORT=8788 npm run dev:api');
  console.log('[e2e]   终端 B：DATABASE_URL=\'...\' CRON_SECRET=dev-secret node apps/api/test/e2e.mjs');
  console.log('[e2e]   （服务器已在别的端口/已配库时：E2E_BASE_URL=http://localhost:<port> E2E_ACCEPT_RUNNING_SERVER=1 node apps/api/test/e2e.mjs）');
  process.exit(0);
}

let passed = 0;
function ok(cond, label) {
  if (!cond) {
    console.error(`[e2e] FAIL ✗ ${label}`);
    process.exit(1);
  }
  passed += 1;
  console.log(`[e2e] ok ✓ ${label}`);
}

async function call(method, path, { cookie, body, headers } = {}) {
  const h = { accept: 'application/json', ...(headers ?? {}) };
  if (cookie) h.cookie = cookie;
  if (body !== undefined) h['content-type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let text = '';
  try {
    text = await res.text();
  } catch {
    /* ignore */
  }
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { res, status: res.status, json, text, headers: res.headers };
}

function sidCookieOf(headers) {
  const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [headers.get('set-cookie') ?? ''];
  for (const raw of list) {
    const m = /(?:^|[,\s])sid=([^;,\s]+)/.exec(raw ?? '');
    if (m) return { cookie: `sid=${m[1]}`, raw };
  }
  return { cookie: '', raw: '' };
}

const uniq = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const email = `e2e+${uniq}@example.com`;
const password = 'e2e-password-123';
const displayName = 'E2E 测试';

async function main() {
  console.log(`[e2e] target=${baseUrl} email=${email}`);

  // 0) health
  const health = await call('GET', '/api/health');
  ok(health.status === 200, `GET /api/health → 200（实际 ${health.status} ${health.text.slice(0, 120)}）`);
  ok(health.json && health.json.ok === true && typeof health.json.time === 'string', 'health 体 {ok:true,time}');
  ok((health.headers.get('cache-control') ?? '').includes('no-store'), 'health Cache-Control: no-store');

  // 1) register（201 + sid cookie）
  const reg = await call('POST', '/api/auth/register', { body: { email, password, displayName } });
  ok(reg.status === 201, `POST /api/auth/register → 201（实际 ${reg.status} ${reg.text.slice(0, 200)}）`);
  ok(reg.json?.user?.email === email, 'register 返回 user.email === 注册邮箱');
  const regSid = sidCookieOf(reg.headers);
  ok(Boolean(regSid.cookie), 'register Set-Cookie 含 sid');
  ok(/HttpOnly/i.test(regSid.raw) && /Secure/i.test(regSid.raw) && /SameSite=Lax/i.test(regSid.raw), 'sid cookie 属性 HttpOnly/Secure/SameSite=Lax');

  // 重复注册同邮箱 → 409 EMAIL_TAKEN
  const dup = await call('POST', '/api/auth/register', { body: { email, password, displayName } });
  ok(dup.status === 409 && dup.json?.error?.code === 'EMAIL_TAKEN', `重复注册 → 409 EMAIL_TAKEN（实际 ${dup.status} ${dup.json?.error?.code}）`);

  // 2) login（200 + 新 sid）
  const login = await call('POST', '/api/auth/login', { body: { email, password } });
  ok(login.status === 200, `POST /api/auth/login → 200（实际 ${login.status} ${login.text.slice(0, 200)}）`);
  const loginSid = sidCookieOf(login.headers);
  ok(Boolean(loginSid.cookie), 'login Set-Cookie 含 sid');
  const cookie = loginSid.cookie;

  // 3) me
  const me = await call('GET', '/api/me', { cookie });
  ok(me.status === 200 && me.json?.user?.email === email, 'GET /api/me → 200 且是本人');
  ok(!('passwordHash' in (me.json?.user ?? {})), 'me 不回传 passwordHash');

  // 未登录访问受保护端点 → 401
  const unauth = await call('GET', '/api/queue/today');
  ok(unauth.status === 401, '未带 sid 访问 /api/queue/today → 401');

  // 4) queue today（隐式 ensure）
  const today = await call('GET', '/api/queue/today', { cookie });
  ok(today.status === 200, `GET /api/queue/today → 200（实际 ${today.status} ${today.text.slice(0, 200)}）`);
  ok(today.json && Array.isArray(today.json.items) && typeof today.json.dayKey === 'string', 'today 体含 dayKey/items');
  const today2 = await call('GET', '/api/queue/today', { cookie });
  ok(today2.status === 200 && today2.json?.dayKey === today.json?.dayKey && JSON.stringify(today2.json?.items) === JSON.stringify(today.json?.items), '连续两次 GET today 的 items 完全一致（幂等）');

  // 5) queue add（e2e 自己的题，queueItemId 由服务端生成）
  const questionId = `e2e.q.${uniq}`;
  const add = await call('POST', '/api/queue/add', { cookie, body: { questionId, origin: 'pin' } });
  ok(add.status === 200 && add.json?.item?.queueItemId, `POST /api/queue/add → 200（实际 ${add.status} ${add.text.slice(0, 200)}）`);
  const queueItemId = add.json.item.queueItemId;
  ok(add.json.item.questionId === questionId && add.json.item.origin === 'pin' && add.json.item.status === 'pending', 'add 返回 pin/pending 的 queue item');
  const addDup = await call('POST', '/api/queue/add', { cookie, body: { questionId, origin: 'pin' } });
  ok(addDup.status === 200 && addDup.json?.item?.queueItemId === queueItemId, '重复 add 同题返回同一 queueItemId');

  // 6) review（正常 + 幂等重放 + 已 done 冲突）
  const idemKey = `e2e-key-${uniq}`;
  const reviewBody = { questionId, queueItemId, rating: 3, correct: true, elapsedMs: 12000, idempotencyKey: idemKey };
  const review = await call('POST', '/api/review', { cookie, body: reviewBody });
  ok(review.status === 200 && review.json?.ok === true && review.json?.replayed === false, `POST /api/review → 200 ok replayed:false（实际 ${review.status} ${review.text.slice(0, 200)}）`);
  ok(typeof review.json?.nextDueAt === 'string' && review.json?.state?.reps === 1, 'review 返回 state.reps=1 与 nextDueAt');
  ok(review.json?.today?.answered === 1, 'review 返回 today.answered === 1');

  const replay = await call('POST', '/api/review', { cookie, body: reviewBody });
  ok(replay.status === 200 && replay.json?.replayed === true, '相同 idempotencyKey 重放 → 200 replayed:true');
  ok(replay.json?.state?.reps === review.json.state.reps && replay.json?.nextDueAt === review.json.nextDueAt && JSON.stringify(replay.json?.today) === JSON.stringify(review.json.today), '重放响应与首次结果一致');

  const doneAgain = await call('POST', '/api/review', { cookie, body: { ...reviewBody, idempotencyKey: `${idemKey}-2` } });
  ok(doneAgain.status === 409, `队列项已 done 再提交（新 key）→ 409（实际 ${doneAgain.status} ${doneAgain.text.slice(0, 200)}）`);

  const badRating = await call('POST', '/api/review', { cookie, body: { ...reviewBody, rating: 5, idempotencyKey: `${idemKey}-3` } });
  ok(badRating.status === 400 && badRating.json?.error?.code === 'VALIDATION', 'rating=5 越界 → 400 VALIDATION');

  // 7) stats
  const statsToday = await call('GET', '/api/stats/today', { cookie });
  ok(statsToday.status === 200 && statsToday.json?.answered === 1 && statsToday.json?.questionMs >= 12000, `GET /api/stats/today → 200 answered=1（实际 ${statsToday.status} ${statsToday.text.slice(0, 200)}）`);
  ok(statsToday.json?.streakDays === 1, 'stats/today streakDays === 1');
  const statsWeek = await call('GET', '/api/stats/week', { cookie });
  ok(statsWeek.status === 200 && Array.isArray(statsWeek.json?.days) && statsWeek.json.days.length === 7 && statsWeek.json.totals?.answered === 1, 'GET /api/stats/week → 200（7 天、totals.answered=1）');
  const questions = await call('GET', '/api/stats/questions', { cookie });
  ok(questions.status === 200 && Array.isArray(questions.json) && questions.json.some((q) => q.questionId === questionId && q.attempts === 1 && q.wrong === 0), 'GET /api/stats/questions → 200 含本题统计');
  const mistakes = await call('GET', '/api/mistakes', { cookie });
  ok(mistakes.status === 200 && Array.isArray(mistakes.json), 'GET /api/mistakes → 200 数组');

  // search log + recent
  const searchLog = await call('POST', '/api/search/log', { cookie, body: { query: `  E2E  Search ${uniq}  ` } });
  ok(searchLog.status === 200 && searchLog.json?.ok === true, 'POST /api/search/log → 200');
  await call('POST', '/api/search/log', { cookie, body: { query: `e2e search ${uniq}` } });
  const recent = await call('GET', '/api/search/recent', { cookie });
  ok(recent.status === 200 && Array.isArray(recent.json) && recent.json.some((r) => r.count >= 2), 'GET /api/search/recent → 200 且同一 normalized 计数 ≥2');

  // 8) settings GET/PATCH
  const settingsGet = await call('GET', '/api/settings', { cookie });
  ok(settingsGet.status === 200 && settingsGet.json?.theme === 'system' && settingsGet.json?.dailyCap === 150, 'GET /api/settings → 200 默认值');
  const settingsPatch = await call('PATCH', '/api/settings', { cookie, body: { theme: 'dark', recallMode: false } });
  ok(settingsPatch.status === 200 && settingsPatch.json?.theme === 'dark' && settingsPatch.json?.recallMode === false, 'PATCH /api/settings → 200 生效');
  const settingsBad = await call('PATCH', '/api/settings', { cookie, body: { dailyCap: 999 } });
  ok(settingsBad.status === 400 && settingsBad.json?.error?.code === 'VALIDATION', 'PATCH /api/settings 子集外字段 → 400 VALIDATION');

  // 9) pins
  const pinTarget = `e2e.pin.${uniq}`;
  const pinCreate = await call('POST', '/api/pins', { cookie, body: { targetType: 'question', targetId: pinTarget } });
  ok(pinCreate.status === 200 && pinCreate.json?.pin?.id, 'POST /api/pins → 200 返回 pin');
  const pinId = pinCreate.json.pin.id;
  const pins = await call('GET', '/api/pins', { cookie });
  ok(pins.status === 200 && Array.isArray(pins.json) && pins.json.some((p) => p.id === pinId), 'GET /api/pins 含刚创建的 pin');
  const pinDel = await call('DELETE', `/api/pins/${pinId}`, { cookie });
  ok(pinDel.status === 204, `DELETE /api/pins/:id → 204（实际 ${pinDel.status}）`);

  // 9b) v2：insights（08 §4）
  const overview = await call('GET', '/api/insights/overview?days=30', { cookie });
  ok(overview.status === 200 && typeof overview.json?.dayKey === 'string' && typeof overview.json?.streakDays === 'number' && typeof overview.json?.learnedKpCount === 'number', `GET /api/insights/overview → 200（实际 ${overview.status} ${overview.text.slice(0, 200)}）`);
  ok(Array.isArray(overview.json?.daily) && overview.json.daily.length === 30, 'overview.daily 长度 = days(30)');
  ok(Array.isArray(overview.json?.dueForecast) && overview.json.dueForecast.length === 30, 'overview.dueForecast 长度 = days(30)');
  const forgetting = await call('GET', '/api/insights/forgetting?days=30&limit=20', { cookie });
  ok(forgetting.status === 200 && typeof forgetting.json?.dayKey === 'string' && Array.isArray(forgetting.json?.items), 'GET /api/insights/forgetting → 200 dayKey/items');
  const forgetNone = await call('POST', '/api/insights/forget', { cookie, body: { kpId: `e2e.kp.${uniq}`, kind: 'forgot' } });
  ok(forgetNone.status === 422 && forgetNone.json?.error?.code === 'NO_LEARNING', `对未学 KP 标记遗忘 → 422 NO_LEARNING（实际 ${forgetNone.status} ${forgetNone.json?.error?.code}）`);

  // 9c) v2：feynman（08 §4）
  const feyText = `E2E 费曼讲解 ${uniq}：会计基本假设包括会计主体、持续经营、会计分期和货币计量。`;
  const feyCreate = await call('POST', '/api/feynman/notes', { cookie, body: { kpId: `e2e.kp.${uniq}`, text: feyText } });
  ok(feyCreate.status === 201 && typeof feyCreate.json?.id === 'string', `POST /api/feynman/notes → 201 {id}（实际 ${feyCreate.status} ${feyCreate.text.slice(0, 200)}）`);
  const feyList = await call('GET', `/api/feynman/notes?kpId=e2e.kp.${uniq}&limit=10`, { cookie });
  ok(feyList.status === 200 && Array.isArray(feyList.json?.items) && feyList.json.items.some((n) => n.text === feyText && n.kpId === `e2e.kp.${uniq}`), 'GET /api/feynman/notes → 200 含刚写的笔记');
  const feyReview = await call('POST', '/api/feynman/review', { cookie, body: { kpId: `e2e.kp.${uniq}`, kpTitle: '会计基本假设', kpSummary: '', text: feyText } });
  ok(
    (feyReview.status === 200 && feyReview.json && typeof feyReview.json.score === 'number' && typeof feyReview.json.verdict === 'string' && Array.isArray(feyReview.json.strengths)) ||
      (feyReview.status === 502 && feyReview.json?.error?.code === 'LLM_UNAVAILABLE'),
    `POST /api/feynman/review → 200 点评 或 502 LLM_UNAVAILABLE（实际 ${feyReview.status} ${feyReview.json?.error?.code ?? ''}）`,
  );

  // 10) cron（可选）
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const badCron = await call('POST', '/api/internal/cron/daily-roll', { headers: { authorization: 'Bearer wrong-secret' } });
    ok(badCron.status === 401, 'cron 错误 secret → 401');
    const goodCron = await call('POST', '/api/internal/cron/daily-roll', { headers: { authorization: `Bearer ${cronSecret}` } });
    ok(goodCron.status === 200 && typeof goodCron.json?.users === 'number' && typeof goodCron.json?.added === 'number' && typeof goodCron.json?.evicted === 'number', `cron 正确 secret → 200（实际 ${goodCron.status} ${goodCron.text.slice(0, 200)}）`);
  } else {
    console.log('[e2e] （跳过 cron 校验：未提供 CRON_SECRET 环境变量）');
  }

  // 11) logout → 旧 cookie 失效
  const logout = await call('POST', '/api/auth/logout', { cookie });
  ok(logout.status === 204, `POST /api/auth/logout → 204（实际 ${logout.status}）`);
  const meAfter = await call('GET', '/api/me', { cookie });
  ok(meAfter.status === 401, 'logout 后旧 sid 访问 /api/me → 401');

  console.log(`[e2e] PASS：${passed} 项断言全部通过（email=${email}）`);
}

main().catch((err) => {
  console.error('[e2e] ERROR：', err);
  process.exit(1);
});
