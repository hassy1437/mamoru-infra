/**
 * 圏外でも画面を開けるように、端末に写しを残す部品（Service Worker）。
 *
 * ■ 残すもの
 *   ・部品（/_next/static の下。プログラムと書式だけ）と「オフラインです」の画面 … STATIC_CACHE
 *   ・ログイン後の画面の写し … PAGES_PREFIX + 利用者の印。★入れ物を利用者ごとに分ける
 *     残すのは KEEP に挙げた画面だけ（招待・ログイン・公開ページは残さない）
 *     ★画面の中のリンクで移ったときに届くのは、続きを描く材料だけ。それだけでは、圏外での読み直しに答えられない。
 *       点検票とその一覧（WHOLE）は、移ったあとに丸ごとの画面も取っておく
 *   ・点検票の一覧を開いたら、まだ開いていない点検票も 1 枚ずつ取っておく（一覧からの頼み keep-form。頼む側は src/lib/offline-ready.ts）
 *
 * ■ 画面の写しを消すとき
 *   ・ログアウト（画面から forget-pages の知らせが来る。src/lib/device-copies.ts）
 *   ・ログインの画面が出たとき（＝ログインが切れている）
 *   ・別の人の画面が来たとき（利用者の印 OWNER_HEADER が違う。付けるのは src/lib/supabase/middleware.ts）
 *   ・端末に入れてから 24 時間（過ぎたものは出さない。片付けは画面を開いたとき）
 *
 * ★動きの決まりは src/lib/sw.test.ts が見張る。画面を足して圏外でも開きたいときは KEEP に足す
 */
const STATIC_CACHE = 'mamoru-static-v2'
const PAGES_PREFIX = 'mamoru-pages-v2:'
const OWNER_HEADER = 'x-mamoru-user'
const KEPT_AT_HEADER = 'x-kept-at'
/** 取り始めた時刻。★あとから届いた古い返事で、新しい写しを上書きしないため */
const STARTED_AT_HEADER = 'x-started-at'
/** 点検票の中身の版（一覧が知っているもの。src/lib/inspection-progress.ts の version）。頭が - なら、まだ保存したことがない */
const VERSION_HEADER = 'x-form-version'
const MAX_AGE_MS = 24 * 60 * 60 * 1000
/** 版が同じでも、これを過ぎたら取り直す（24 時間で消えるので、朝に一覧を開いたら新しくする） */
const READY_MS = 12 * 60 * 60 * 1000
/** ★電波が弱いと、返事が来ないまま待ち続けることがある */
const GIVE_UP_MS = 20 * 1000
const SWEEP_EVERY_MS = 10 * 60 * 1000
const HOME = '/tool'
const OFFLINE = '/offline'
const KEEP = ['/tool', '/properties', '/inspection', '/inspectors', '/instruments', '/reports', '/company']
/** 点検票の一覧と、1 枚ずつの点検票。★現場で開いたまま、iPhone が勝手に読み直すことがある */
const WHOLE = /^\/inspection\/[^/]+\/itiran\/[^/]+(\/(?!(?:edit|output)$)[^/]+)?$/
const FORM = /^\/inspection\/[^/]+\/itiran\/[^/]+\/(?!(?:edit|output)$)[^/]+$/
/** 画面の材料は、いくつもの script に分けて届く */
const PIECE = /self\.__next_f\.push\(\[1,"([^"\\]*(?:\\.[^"\\]*)*)"\]\)/g
/** 画面の字。★材料は字の途中でも切れるので、つないでから読む（部品の名前や印が、継ぎ目で割れていることがある） */
async function readPage(body) {
  let joined = ''
  const rest = (await body.text()).replace(PIECE, (_, text) => {
    joined += text
    return ''
  })
  return `${rest}\n${joined}`
}
/** 点検票の画面の印（null … 保存した中身が入っていない）。★「見つかりません」の画面も、正常（200）で来る */
const FORM_MARK = /savedUpdatedAt\\*":(null)?/
const SIGNED_OUT_PAGES = ['/login', '/signup']

const isKeptPage = (path) => KEEP.some((p) => path === p || path.startsWith(p + '/'))
const isAsset = (path) => path.startsWith('/_next/static/')

// ---- 書く・消すの順番 ----
// ★消したあとに、読み込み中だった画面が書き込まれないようにする。
//   消すたびに generation を進め、書く前に「読み込みを始めたときの番号」と比べる。書く・消すは 1 つずつ行う。
let generation = 0
/** 読み込みを始めたとき */
const begin = () => ({ generation, at: Date.now() })
let queue = Promise.resolve()
function inOrder(work) {
  const next = queue.then(work)
  queue = next.catch(() => {})
  return next
}

async function pageCacheNames() {
  return (await caches.keys()).filter((name) => name.startsWith(PAGES_PREFIX))
}

function forgetPages() {
  generation += 1
  return inOrder(async () => {
    for (const name of await pageCacheNames()) await caches.delete(name)
  })
}

const isFresh = (response) => {
  const age = Date.now() - Number(response.headers.get(KEPT_AT_HEADER) || 0)
  // ★端末の時計が戻されたとき（負の値）も、長く残さない
  return Math.abs(age) < MAX_AGE_MS
}

let lastSweep = 0
/** 24 時間を過ぎた写しを片付ける */
async function sweep(force) {
  if (!force && Date.now() - lastSweep < SWEEP_EVERY_MS) return
  lastSweep = Date.now()
  await inOrder(async () => {
    for (const name of await pageCacheNames()) {
      const cache = await caches.open(name)
      for (const request of await cache.keys()) {
        const kept = await cache.match(request)
        if (!kept || !isFresh(kept)) await cache.delete(request)
      }
    }
  })
}

const startedAt = (kept) => Number(kept.headers.get(STARTED_AT_HEADER) || 0)
/** ★サーバーの一時的な失敗で、「見つかりません」や、保存したはずの中身が入っていない画面が来ることがある。その写しに版を付けない */
function fits(version, html) {
  const mark = html.match(FORM_MARK)
  return !!mark && (version.startsWith('-') || !mark[1])
}

/**
 * @param begun 読み込みを始めたとき（begin）
 * @param version 点検票の中身の版（一覧からの頼みで取ったときだけ）
 * @param since これより前に取った、続きを描く材料を消す
 * @returns 残した画面の持ち主（残さなければ null）
 */
async function keepPage(request, response, begun, { version, since = begun.at } = {}) {
  const owner = response.headers.get(OWNER_HEADER)
  if (!owner) return null // だれの画面か分からないものは残さない
  const path = new URL(request.url || request, self.location.origin).pathname
  const whole = WHOLE.test(path) && !(request.headers && request.headers.has('rsc'))
  const body = await response.blob()
  const isForm = FORM.test(path) && (whole || isMove(request.headers))
  const html = whole || isForm ? await readPage(body) : ''
  return inOrder(async () => {
    if (begun.generation !== generation) return null
    const mine = PAGES_PREFIX + owner
    for (const name of await pageCacheNames()) {
      if (name === mine) continue
      generation += 1
      await caches.delete(name)
    }
    // 「見つかりません」で、前に入れた点検票の写しを上書きしない
    if (isForm && !FORM_MARK.test(html)) return owner
    const cache = await caches.open(mine)
    const before = await cache.match(request, { ignoreVary: true })
    const beforeAt = before ? startedAt(before) : 0
    // ★端末の時計が戻されて、いまの写しが未来のものになっていたら、入れ替える
    if (beforeAt > begun.at && beforeAt <= Date.now()) return owner

    const headers = new Headers(response.headers)
    headers.delete('content-encoding')
    headers.delete('content-length')
    headers.set(KEPT_AT_HEADER, String(Date.now()))
    headers.set(STARTED_AT_HEADER, String(begun.at))
    // あとから取り始めた画面の中身は、前の写しの版と同じか、それより新しい
    const known = version || (beforeAt < begun.at && before && before.headers.get(VERSION_HEADER))
    if (known && whole && fits(known, html)) headers.set(VERSION_HEADER, known)
    // ★同じ画面の写しを 1 つにする（移った・読み直した・先に取った、で見出しが違い、別の写しとして並ぶ。古いほうが出てしまう）
    await cache.delete(request, { ignoreVary: true })
    try {
      await cache.put(request, new Response(body, { status: response.status, headers }))
    } catch (error) {
      // 端末がいっぱいのときに、前の写しまで失わない
      if (before) await cache.put(request, before).catch(() => {})
      throw error
    }
    if (whole) await forgetMaterials(cache, path, since)
    return owner
  })
}

/** ★丸ごとの画面より前に取った「続きを描く材料」を消す。残っていると、圏外でリンクを押したときに、古い中身が先に出る */
async function forgetMaterials(cache, path, since) {
  for (const request of await cache.keys(path, { ignoreSearch: true, ignoreVary: true })) {
    if (!new URL(request.url).searchParams.has('_rsc')) continue
    const kept = await cache.match(request, { ignoreVary: true })
    if (kept && startedAt(kept) < since) await cache.delete(request, { ignoreVary: true })
  }
}

const assetsIn = (html) => [...new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) || [])]

/** 取れなかったわけ */
const whyOf = (error) =>
  error === 'stopped' ? 'stopped' : error && error.name === 'QuotaExceededError' ? 'refused' : 'unreachable'

/**
 * 画面が使う部品のうち、まだ無いものを残す（画面だけ残っていて動かない、を避ける）
 * @returns 取れなかったわけ（全部そろったら undefined）
 */
async function keepAssets(paths, signal) {
  const cache = await caches.open(STATIC_CACHE)
  const failed = await Promise.all(paths.map(async (path) => {
    try {
      if (await cache.match(path)) return undefined
      const response = await fetch(path, { signal })
      if (!response.ok) return 'refused'
      await cache.put(path, response)
      return undefined
    } catch (error) {
      return whyOf(error)
    }
  }))
  return failed.find((why) => why && why !== 'refused') || failed.find(Boolean)
}

/** いま取っている画面 */
const copying = new Map()
/** 一覧からの頼みで取っている通信（ログアウトなどで切る） */
const stops = new Set()
let stopped = 0
function stopForms() {
  stopped += 1
  stops.forEach((stop) => stop.abort('stopped'))
}

/** 画面を丸ごと取って残す。@returns できなかったわけ（できたら undefined） */
function keepWhole(path, options = {}) {
  if (!copying.has(path)) copying.set(path, copyWhole(path, options).finally(() => copying.delete(path)))
  return copying.get(path)
}

async function copyWhole(path, { version, since }) {
  const begun = begin()
  const stop = new AbortController()
  if (version) stops.add(stop)
  let timer = setTimeout(() => stop.abort(), GIVE_UP_MS)
  try {
    const response = await fetch(path, { credentials: 'same-origin', signal: stop.signal })
    if (response.redirected && SIGNED_OUT_PAGES.includes(new URL(response.url).pathname)) return 'signed-out'
    if (!response.ok || response.redirected) return 'refused'
    const html = await readPage(response.clone())
    if (FORM.test(path) && !fits(version || '-', html)) return 'refused'
    if (!(await keepPage(path, response, begun, { version, since }))) return 'refused'
    clearTimeout(timer)
    timer = setTimeout(() => stop.abort(), GIVE_UP_MS)
    return await keepAssets(assetsIn(html), stop.signal)
  } catch (error) {
    return whyOf(error)
  } finally {
    clearTimeout(timer)
    stops.delete(stop)
  }
}

// ---- 点検票の一覧からの頼み（src/lib/offline-ready.ts） ----
const assetsOnDevice = async () => {
  const requests = await (await caches.open(STATIC_CACHE)).keys()
  return new Set(requests.map((request) => request.url.slice(self.location.origin.length)))
}

/**
 * 圏外で開けるか。ready … 新しい写しがある／old … 開けるが、少し前の中身／none … 開けない
 * ★画面だけあって部品が足りないものは none（開いても動かず、書いたものが残らない）
 */
async function stateOf({ path, version }, onDevice) {
  for (const name of await pageCacheNames()) {
    const kept = await (await caches.open(name)).match(path, { ignoreVary: true })
    if (!kept || !isFresh(kept)) continue
    const age = Date.now() - startedAt(kept)
    const isNew = kept.headers.get(VERSION_HEADER) === version && age >= 0 && age < READY_MS
    const html = await readPage(kept)
    if (!FORM_MARK.test(html) || !assetsIn(html).every((asset) => onDevice.has(asset))) return 'none'
    return isNew ? 'ready' : 'old'
  }
  return 'none'
}

async function lookForms(forms) {
  const onDevice = await assetsOnDevice()
  return Promise.all(forms.map((form) => stateOf(form, onDevice)))
}

async function keepForm(form) {
  if (!FORM.test(form.path)) return { state: 'none', why: 'refused' }
  // ★取っている途中のもの（リンクで開いた、など）は、版が分からない。終わってから見る
  const asked = stopped
  while (copying.has(form.path)) await copying.get(form.path)
  if (asked !== stopped) return { state: 'none', why: 'stopped' }
  if ((await lookForms([form]))[0] === 'ready') return { state: 'ready' }
  const why = await keepWhole(form.path, { version: form.version })
  return { state: (await lookForms([form]))[0], why }
}

/** ホームは、圏外でもアイコンから開けるように先に取っておく */
async function keepHome(owner) {
  const kept = await (await caches.open(PAGES_PREFIX + owner)).match(HOME, { ignoreVary: true })
  if (kept && Date.now() - Number(kept.headers.get(KEPT_AT_HEADER) || 0) < MAX_AGE_MS / 2) return
  await keepWhole(HOME)
}

/** リンクで移ったときの材料か（先読みは数えない。まだ開いていない点検票は、一覧からの頼み〈keepForm〉で 1 枚ずつ取る） */
const isMove = (headers) =>
  headers.has('rsc') && !headers.has('next-router-prefetch') && !headers.has('next-router-segment-prefetch')

/** 画面の応答が来たあとの仕事（表示は待たせない） */
async function afterPage(request, response, begun) {
  if (!response.ok || response.type !== 'basic') return
  if (SIGNED_OUT_PAGES.includes(new URL(response.url || request.url).pathname)) {
    await forgetPages()
    return
  }
  const path = new URL(request.url).pathname
  if (response.redirected || !isKeptPage(path)) return
  const owner = await keepPage(request, response, begun)
  await sweep(request.mode === 'navigate')
  if (!owner) return
  if (WHOLE.test(path) && isMove(request.headers)) await keepWhole(path, { since: begun.at })
  await keepHome(owner)
}

async function offlinePage() {
  return (await (await caches.open(STATIC_CACHE)).match(OFFLINE)) || Response.error()
}

async function fromDevice(request, path) {
  if (isKeptPage(path)) {
    await sweep(true)
    for (const name of await pageCacheNames()) {
      const kept = await (await caches.open(name)).match(request, { ignoreVary: request.mode === 'navigate' })
      if (kept) return kept
    }
  }
  return request.mode === 'navigate' ? offlinePage() : new Response('Offline', { status: 503 })
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // ★ログインの印を付けずに取る（この画面は、ログアウトしても消さないため）
    const response = await fetch(OFFLINE, { credentials: 'omit', cache: 'reload' })
    if (!response.ok) throw new Error('offline page')
    const html = await readPage(response.clone())
    await (await caches.open(STATIC_CACHE)).put(OFFLINE, response)
    await keepAssets(assetsIn(html))
  })())
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name !== STATIC_CACHE && !name.startsWith(PAGES_PREFIX)) await caches.delete(name)
    }
  })())
  self.clients.claim()
})

self.addEventListener('message', (event) => {
  const { type, forms, form } = event.data || {}
  const answer = (value) => { if (event.ports[0]) event.ports[0].postMessage(value) }
  if (type === 'forget-pages') {
    stopForms()
    event.waitUntil(forgetPages().then(() => answer('done')))
  }
  if (type === 'stop-forms') stopForms()
  // ★先に「いる」とだけ答える（答えるまでの長さで、前の版の部品と間違えないように）
  if (type === 'look-forms') {
    answer('here')
    event.waitUntil(lookForms(forms).then(answer))
  }
  if (type === 'keep-form') {
    answer('here')
    event.waitUntil(keepForm(form).then(answer))
  }
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  const path = url.pathname
  if (path.startsWith('/api/') || path.startsWith('/auth/')) return

  if (isAsset(path)) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC_CACHE)
      try {
        const response = await fetch(request)
        if (response.ok && response.type === 'basic') event.waitUntil(cache.put(request, response.clone()))
        return response
      } catch {
        return (await cache.match(request)) || Response.error()
      }
    })())
    return
  }

  if (request.mode !== 'navigate' && !isKeptPage(path) && !SIGNED_OUT_PAGES.includes(path)) return
  const begun = begin()
  event.respondWith((async () => {
    let response
    try {
      response = await fetch(request)
    } catch {
      return fromDevice(request, path)
    }
    event.waitUntil(afterPage(request, response.clone(), begun).catch(() => {}))
    return response
  })())
})
