import { createClient } from '@supabase/supabase-js'
import { env } from './env'

// 飯店／機場 Wi-Fi 常「連著但沒網路」：瀏覽器仍判定在線，請求會掛一兩分鐘才失敗，離線行程也就遲遲不出現。
// 讀取 10 秒沒回就當失敗；寫入放寬到 30 秒——太早放棄，伺服器其實寫成了，重試就會多一筆。
// 檔案上傳下載不設限（大檔在慢網路本來就久）。
const READ_TIMEOUT_MS = 10_000
const WRITE_TIMEOUT_MS = 30_000

const fetchWithTimeout: typeof fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (url.includes('/storage/v1/')) return fetch(input, init)
  // 登入憑證過期又續不到（多半是網路不穩）時，SDK 會改用匿名身分送出查詢，RLS 一律回「沒有資料」。
  // 那會被當成「旅程是空的／你不是成員」，甚至把離線副本清掉，所以在這裡直接當成連線失敗
  if (
    url.includes('/rest/v1/') &&
    new Headers(init?.headers).get('Authorization') === `Bearer ${env.supabaseAnonKey}`
  ) {
    return Promise.reject(new Error('登入狀態還沒恢復，請確認網路後再試一次'))
  }
  const method = (init?.method ?? 'GET').toUpperCase()
  const ctrl = new AbortController()
  const timer = setTimeout(
    () => ctrl.abort(),
    method === 'GET' || method === 'HEAD' ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS,
  )
  const outer = init?.signal
  if (outer?.aborted) ctrl.abort()
  outer?.addEventListener('abort', () => ctrl.abort(), { once: true })
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer))
}

// 全 App 共用單一 Supabase client（Auth + DB + Realtime + Storage）。
export const supabase = createClient(env.supabaseUrl, env.supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    // 用 PKCE：OAuth 回跳的授權碼放在 ?code= query string，能與 HashRouter（網址帶 #）共存。
    // auth-js 預設是 implicit（token 放 #hash），一回跳就被路由的 Navigate 蓋掉，session 永遠取不到。
    flowType: 'pkce',
  },
  global: { fetch: fetchWithTimeout },
})
