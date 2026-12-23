import type { ButtonHTMLAttributes, ReactNode } from 'react'

// 共用按鈕，變體對應 prototype 的 .btn 系列（primary/ghost/soft/dark/plain），另有刪除用的 danger。
type Variant = 'primary' | 'ghost' | 'soft' | 'dark' | 'plain' | 'danger'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  block?: boolean
  children: ReactNode
}

const base =
  'inline-flex items-center justify-center gap-[9px] whitespace-nowrap rounded-md px-5 py-[15px] font-sans text-base font-bold transition active:scale-[0.97] disabled:active:scale-100'

const off = 'disabled:border-transparent disabled:bg-off disabled:text-off-ink disabled:shadow-none'

const variants: Record<Variant, string> = {
  primary: `bg-primary text-white shadow-[0_2px_8px_rgba(60,46,120,0.2)] active:bg-primary-deep ${off}`,
  ghost: `bg-surface text-ink border border-line-strong shadow-1 ${off}`,
  soft: `bg-primary-soft text-primary-deep ${off}`,
  dark: `bg-ink text-white ${off}`,
  plain: 'bg-transparent text-ink-3 disabled:opacity-60',
  // 用深紅底：--danger 上的白字只有 3.29:1
  danger: `bg-danger-ink text-white ${off}`,
}

export default function Button({
  variant = 'primary',
  block = false,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`${base} ${variants[variant]} ${block ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}
