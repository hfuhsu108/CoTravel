// 從 supabase / RPC 拋出的錯誤取出可顯示的訊息。
// 資料庫函式（raise exception）與前端自己丟的錯都是中文，直接顯示；
// 其餘是 Supabase／瀏覽器的英文原文，使用者看不懂也不知道怎麼辦，換成說得出下一步的中文。

export function rawMessage(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) {
    const m = (e as { message: unknown }).message
    if (typeof m === 'string') return m.trim()
  }
  return ''
}

function codeOf(e: unknown): string {
  if (e && typeof e === 'object' && 'code' in e) {
    const c = (e as { code: unknown }).code
    if (typeof c === 'string') return c
  }
  return ''
}

// 各瀏覽器連不上時的原文：Chrome「Failed to fetch」、Safari「Load failed」、Firefox「NetworkError…」
export function isNetworkError(e: unknown): boolean {
  const name = e && typeof e === 'object' && 'name' in e ? String((e as { name: unknown }).name) : ''
  return (
    /AbortError|TimeoutError|AuthRetryableFetchError/.test(`${name} ${rawMessage(e)}`) ||
    /failed to fetch|load failed|networkerror|network request failed|fetch failed|timed? ?out|aborted/i.test(
      rawMessage(e),
    )
  )
}

const BY_CODE: Record<string, string> = {
  PGRST301: '登入已過期，請重新登入',
  PGRST116: '找不到這筆資料，可能剛被刪除',
  '42501': '沒有權限做這個動作',
  '23503': '相關的資料剛被刪除，請重新整理後再試',
  '23505': '已經有一筆相同的資料',
  '57014': '伺服器忙碌，請稍後再試',
  invalid_credentials: 'Email 或密碼不正確',
  email_not_confirmed: '這個 Email 還沒完成驗證，請先點信中的連結',
  user_already_exists: '這個 Email 已經註冊過，請直接登入',
  weak_password: '密碼太短或太簡單，請換一組',
  over_request_rate_limit: '嘗試太多次，請稍等幾分鐘',
  over_email_send_rate_limit: '寄信次數過多，請稍後再試',
}

const BY_TEXT: [RegExp, string][] = [
  [/jwt expired|invalid jwt|refresh token|session (missing|expired|not found)/i, '登入已過期，請重新登入'],
  [/invalid login credentials/i, 'Email 或密碼不正確'],
  [/email not confirmed/i, '這個 Email 還沒完成驗證，請先點信中的連結'],
  [/already registered/i, '這個 Email 已經註冊過，請直接登入'],
  [/password should be/i, '密碼太短或太簡單，請換一組'],
  [/unable to validate email|invalid.*email/i, 'Email 格式不正確'],
  [/row-level security|permission denied/i, '沒有權限做這個動作'],
  [/exceeded the maximum allowed size|payload too large/i, '檔案太大，無法上傳'],
  [/object not found/i, '找不到這個檔案，可能已被刪除'],
  [/quota/i, '這台裝置的儲存空間不足'],
  [/rate limit|too many requests/i, '嘗試太多次，請稍後再試'],
]

export function errMessage(e: unknown): string {
  const raw = rawMessage(e)
  // 在 fetch 裡丟的錯，SDK 會在前面補上「Error: 」
  if (/[一-鿿]/.test(raw)) return raw.replace(/^\w*Error:\s*/, '')
  if (isNetworkError(e)) return '網路連不上，請確認連線後再試一次'
  const known = BY_CODE[codeOf(e)] ?? BY_TEXT.find(([re]) => re.test(raw))?.[1]
  if (known) return known
  // 沒對應到的留下原文供除錯；畫面附代碼，回報問題時才查得到
  console.error('[error]', e)
  const code = codeOf(e)
  return code ? `發生錯誤，請再試一次（代碼 ${code}）` : '發生錯誤，請再試一次'
}
