/**
 * 圏外でも画面を開けるように、端末に写しを残す部品（Service Worker）。
 *
 * ■ 残すもの
 *   ・部品（/_next/static の下。プログラムと書式だけ）と「オフラインです」の画面 … STATIC_CACHE
 *   ・ログイン後の画面の写し … PAGES_PREFIX + 利用者の印。★入れ物を利用者ごとに分ける
 *     残すのは KEEP に挙げた画面だけ（招待・ログイン・公開ページは残さない）
 *     ★画面の中のリンクで移ったときに届くのは、続きを描く材料だけ。それだけでは、圏外での読み直しに答えられない。
 *       点検票とその一覧（WHOLE）は、移ったあとに丸ごとの画面も取っておく
 *
 * ■ 画面の写しを消すとき
 *   ・ログアウト（画面から forget-pages の知らせが来る。src/lib/device-copies.ts）
 *   ・ログインの画面が出たとき（＝ログインが切れている）
 *   ・別の人の画面が来たとき（利用者の印 OWNER_HEADER が違う。付けるのは src/lib/supabase/middleware.ts）
 *   ・開いてから 24 時間（過ぎたものは出さない。片付けは画面を開いたとき）
 *
 * ★動きの決まりは src/lib/sw.test.ts が見張る。画面を足して圏外でも開きたいときは KEEP に足す
 */
const STATIC_CACHE = 'mamoru-static-v2'
const PAGES_PREFIX = 'mamoru-pages-v2:'
const OWNER_HEADER = 'x-mamoru-user'
const KEPT_AT_HEADER = 'x-kept-at'
const MAX_AGE_MS = 24 * 60 * 60 * 1000
const SWEEP_EVERY_MS = 10 * 60 * 1000
const HOME = '/tool'
const OFFLINE = '/offline'
const KEEP = ['/tool', '/properties', '/inspection', '/inspectors', '/instruments', '/reports', '/company']
/** 点検票の一覧と、1 枚ずつの点検票。★現場で開いたまま、iPhone が勝手に読み直すことがある */
const WHOLE = /^\/inspection\/[^/]+\/itiran\/[^/]+(\/(?!(?:edit|output)$)[^/]+)?$/
const SIGNED_OUT_PAGES = ['/login', '/signup']

const isKeptPage = (path) => KEEP.some((p) => path === p || path.startsWith(p + '/'))
const isAsset = (path) => path.startsWith('/_next/static/')

// ---- 書く・消すの順番 ----
// ★消したあとに、読み込み中だった画面が書き込まれないようにする。
//   消すたびに generation を進め、書く前に「読み込みを始めたときの番号」と比べる。書く・消すは 1 つずつ行う。
let generation = 0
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

/** 残した時刻を付けた写し */
async function stamped(response) {
  const headers = new Headers(response.headers)
  headers.delete('content-encoding')
  headers.delete('content-length')
  headers.set(KEPT_AT_HEADER, String(Date.now()))
  return new Response(await response.blob(), { status: response.status, headers })
}

async function keepPage(request, response, startedIn) {
  const owner = response.headers.get(OWNER_HEADER)
  if (!owner) return null // だれの画面か分からないものは残さない
  const copy = await stamped(response)
  return inOrder(async () => {
    if (startedIn !== generation) return null
    const mine = PAGES_PREFIX + owner
    for (const name of await pageCacheNames()) {
      if (name === mine) continue
      generation += 1
      await caches.delete(name)
    }
    const cache = await caches.open(mine)
    // ★同じ画面の写しを 1 つにする（移った・読み直した・先に取った、で見出しが違い、別の写しとして並ぶ。古いほうが出てしまう）
    await cache.delete(request, { ignoreVary: true })
    await cache.put(request, copy)
    return owner
  })
}

/** 画面が使う部品のうち、まだ無いものを残す（画面だけ残っていて動かない、を避ける） */
async function keepAssetsOf(html) {
  const cache = await caches.open(STATIC_CACHE)
  const paths = new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) || [])
  await Promise.all([...paths].map(async (path) => {
    try {
      if (await cache.match(path)) return
      const response = await fetch(path)
      if (response.ok) await cache.put(path, response)
    } catch {
      // 取れなかった部品は、次に画面が読むときに残る
    }
  }))
}

const copying = new Set()
/** 画面を丸ごと取って残す */
async function keepWhole(path) {
  if (copying.has(path)) return
  copying.add(path)
  try {
    const startedIn = generation
    const response = await fetch(path, { credentials: 'same-origin' })
    if (!response.ok || response.redirected) return
    const html = await response.clone().text()
    if (await keepPage(path, response, startedIn)) await keepAssetsOf(html)
  } catch {
    // 取れなければ、次の機会に
  } finally {
    copying.delete(path)
  }
}

/** ホームは、圏外でもアイコンから開けるように先に取っておく */
async function keepHome(owner) {
  const kept = await (await caches.open(PAGES_PREFIX + owner)).match(HOME, { ignoreVary: true })
  if (kept && Date.now() - Number(kept.headers.get(KEPT_AT_HEADER) || 0) < MAX_AGE_MS / 2) return
  await keepWhole(HOME)
}

/** リンクで移ったときの材料か（先読みは数えない。一覧を開いただけで、全部の点検票を取りに行かないように） */
const isMove = (headers) =>
  headers.has('rsc') && !headers.has('next-router-prefetch') && !headers.has('next-router-segment-prefetch')

/** 画面の応答が来たあとの仕事（表示は待たせない） */
async function afterPage(request, response, startedIn) {
  if (!response.ok || response.type !== 'basic') return
  if (SIGNED_OUT_PAGES.includes(new URL(response.url || request.url).pathname)) {
    await forgetPages()
    return
  }
  const path = new URL(request.url).pathname
  if (response.redirected || !isKeptPage(path)) return
  const owner = await keepPage(request, response, startedIn)
  await sweep(request.mode === 'navigate')
  if (!owner) return
  if (WHOLE.test(path) && isMove(request.headers)) await keepWhole(path)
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
    const html = await response.clone().text()
    await (await caches.open(STATIC_CACHE)).put(OFFLINE, response)
    await keepAssetsOf(html)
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
  if (!event.data || event.data.type !== 'forget-pages') return
  event.waitUntil(forgetPages().then(() => {
    if (event.ports[0]) event.ports[0].postMessage('done')
  }))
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
  const startedIn = generation
  event.respondWith((async () => {
    let response
    try {
      response = await fetch(request)
    } catch {
      return fromDevice(request, path)
    }
    event.waitUntil(afterPage(request, response.clone(), startedIn).catch(() => {}))
    return response
  })())
})
