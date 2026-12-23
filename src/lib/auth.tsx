import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { supabase } from './supabase'
import { upsertMyProfile } from './api'
import { isNetworkError } from './errMessage'
import { isPushSupported, stopPushOnDevice, subscribeToPush } from './pushSubscription'
import { saveLastAuth, loadLastAuth, type LastAuth } from './offline/lastAuth'
import { clearDeviceData } from './offline/clearDeviceData'

interface AuthContextValue {
  session: Session | null
  user: User | null
  loading: boolean
  signInWithGoogle: () => Promise<void>
  signInWithPassword: (email: string, password: string) => Promise<void>
  // 回傳 needsConfirm：若專案開啟 Email 確認，註冊後尚未取得 session
  signUp: (email: string, password: string) => Promise<{ needsConfirm: boolean }>
  signOut: () => Promise<void>
  // 離線授權：本機曾登入過的使用者摘要。離線時 session 取不到，改用它讓 App 進唯讀模式
  offlineUser: LastAuth | null
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [offlineUser, setOfflineUser] = useState<LastAuth | null>(null)

  useEffect(() => {
    let active = true
    const finish = (s: Session | null) => {
      if (!active) return
      setSession(s)
      setLoading(false)
    }
    // 初次載入：讀現有 session（OAuth 回跳的 code 也會在此被 supabase-js 交換）
    const lastAuth = loadLastAuth()
    const sessionPromise = supabase.auth.getSession().then(({ data, error }) => {
      // 續期時連不上：不是「沒登入」，不可把人踢去登入頁
      if (error && isNetworkError(error)) throw error
      return data.session
    })
    // 登入過的人：離線、或「連著 Wi-Fi 但其實沒網路」時 getSession 會卡在續期——
    // 等不到就先走離線授權進唯讀模式；之後 promise 若回來或自動續期成功，會補上真的 session
    let timer: number | undefined
    const goOffline = () => {
      if (!active) return
      setOfflineUser(lastAuth)
      setLoading(false)
    }
    if (lastAuth) timer = window.setTimeout(goOffline, navigator.onLine ? 6000 : 2500)
    sessionPromise
      .then((s) => {
        window.clearTimeout(timer)
        if (!active) return
        if (!s && lastAuth && !navigator.onLine) {
          goOffline()
          return
        }
        setOfflineUser(null)
        finish(s)
      })
      .catch(() => {
        window.clearTimeout(timer)
        if (lastAuth) goOffline()
        else finish(null)
      })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      if (next) setOfflineUser(null)
    })
    return () => {
      active = false
      window.clearTimeout(timer)
      sub.subscription.unsubscribe()
    }
  }, [])

  const user = session?.user ?? null

  // 登入後確保 profile 存在（觸發器的後備）。依 user id 觸發一次。
  useEffect(() => {
    if (!user) return
    // 順手留一份登入摘要，供下次離線開 App 時進唯讀模式（欄位取法同 TripList 的頭像來源）
    const meta = (user.user_metadata ?? {}) as Record<string, unknown>
    // 登入過期後換了另一個人登入（沒經過登出）：前一位的機票、證件、行程不可留給他看
    const last = loadLastAuth()
    if (last && last.id !== user.id) void clearDeviceData()
    saveLastAuth({
      id: user.id,
      name: (meta.full_name as string) || (meta.name as string) || user.email?.split('@')[0] || '我',
      avatarUrl: (meta.avatar_url as string) || (meta.picture as string) || null,
    })
    upsertMyProfile(user).catch((e) => console.error('[auth] 建立/同步 profile 失敗', e))
    // 若通知已授權，靜默同步 push subscription（不主動彈權限對話框——iOS 要使用者手勢）
    if (isPushSupported() && Notification.permission === 'granted') {
      subscribeToPush(user.id).catch((e) => console.warn('[auth] 推播訂閱同步失敗', e))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  const value: AuthContextValue = {
    session,
    user,
    loading,
    offlineUser,
    async signInWithGoogle() {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        // 回跳回本 app（dev 為 http://localhost:5173/，build 含 /CoTravel/ 子路徑）
        options: { redirectTo: window.location.origin + import.meta.env.BASE_URL },
      })
      if (error) throw error
    },
    async signInWithPassword(email, password) {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) throw error
    },
    async signUp(email, password) {
      const { data, error } = await supabase.auth.signUp({ email, password })
      if (error) throw error
      return { needsConfirm: !data.session }
    },
    async signOut() {
      const userId = session?.user.id
      let pushStopped = false
      if (userId) {
        try {
          pushStopped = await stopPushOnDevice(userId)
        } catch (e) {
          console.warn('[auth] 停止這台裝置的推播失敗', e)
        }
      }
      const { error } = await supabase.auth.signOut()
      if (error) {
        // 沒登出成功就要維持原狀，提醒不能從此收不到
        if (pushStopped && userId) await subscribeToPush(userId)
        throw error
      }
      // 清掉離線授權與離線副本，否則登出後離線重開仍會看到前帳號的機票、證件與行程
      await clearDeviceData()
      setOfflineUser(null)
    },
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth 必須在 AuthProvider 內使用')
  return ctx
}

// 路由守衛：未登入導向 /login；載入中先顯示過場，避免閃一下登入頁
export function RequireAuth() {
  const { session, loading, offlineUser } = useAuth()
  const location = useLocation()
  if (loading) {
    return <div className="flex h-full items-center justify-center text-ink-3">載入中…</div>
  }
  // 離線且本機曾登入過 → 放行進唯讀模式，不踢去無法登入的登入頁
  if (!session && !offlineUser) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }
  return <Outlet />
}
