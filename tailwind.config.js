/** @type {import('tailwindcss').Config} */
// 所有色彩/圓角/陰影都指向 index.css 的 CSS 變數（design tokens）。
// 雙色系（--primary / --pink）做成可換 theme：改 :root 變數即可全站連動，
// 其餘衍生色用 color-mix() 在 index.css 推導，這裡只負責把它們暴露成 utility。
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    // 全站只有這六種字級（使用者 2026-12-22 核可示範檔的「全站共用規則」）；用 rem 才會跟著系統字級放大。
    // 不帶行高：各處沿用外層或自己的 leading，換字級不會連帶改變列高
    fontSize: {
      xs: '0.75rem', // 12 標籤、說明
      sm: '0.8125rem', // 13 次要內文
      base: '0.9375rem', // 15 內文、按鈕
      lg: '1.0625rem', // 17 卡片標題
      xl: '1.375rem', // 22 面板標題
      '2xl': '1.75rem', // 28 頁名
    },
    extend: {
      colors: {
        // 不能按的按鈕：灰底深字（6.0:1），取代整顆淡化後看不清的字
        off: { DEFAULT: 'var(--off)', ink: 'var(--off-ink)' },
        primary: {
          // class 用的實心主色比 --primary 深一階：白字對比 4.95:1（原 4.01）。
          // 頭像、地圖 pin 等直接用 var(--primary) 的地方不受影響。
          DEFAULT: 'var(--primary-solid)',
          deep: 'var(--primary-deep)',
          soft: 'var(--primary-soft)',
          softer: 'var(--primary-softer)',
        },
        pink: {
          DEFAULT: 'var(--pink)',
          deep: 'var(--pink-deep)',
          soft: 'var(--pink-soft)',
        },
        bg: 'var(--bg)',
        surface: {
          DEFAULT: 'var(--surface)',
          2: 'var(--surface-2)',
        },
        line: {
          DEFAULT: 'var(--line)',
          strong: 'var(--line-strong)',
        },
        ink: {
          DEFAULT: 'var(--ink)',
          2: 'var(--ink-2)',
          3: 'var(--ink-3)',
          4: 'var(--ink-4)',
        },
        ok: {
          DEFAULT: 'var(--ok)',
          soft: 'var(--ok-soft)',
          ink: 'var(--ok-ink)',
        },
        warn: {
          DEFAULT: 'var(--warn)',
          soft: 'var(--warn-soft)',
          ink: 'var(--warn-ink)',
        },
        danger: {
          DEFAULT: 'var(--danger)',
          ink: 'var(--danger-ink)',
        },
        map: {
          bg: 'var(--map-bg)',
          water: 'var(--map-water)',
          park: 'var(--map-park)',
          road: 'var(--map-road)',
          'road-minor': 'var(--map-road-minor)',
          block: 'var(--map-block)',
        },
      },
      borderRadius: {
        sm: 'var(--r-sm)',
        md: 'var(--r-md)',
        lg: 'var(--r-lg)',
        xl: 'var(--r-xl)',
      },
      boxShadow: {
        1: 'var(--sh-1)',
        2: 'var(--sh-2)',
        3: 'var(--sh-3)',
        pop: 'var(--sh-pop)',
      },
      fontFamily: {
        sans: 'var(--ff)',
        round: 'var(--ff-round)',
      },
      // prototype 的轉場：列表項淡入上移、sheet 由下滑入、遮罩淡入、通知橫幅落下
      keyframes: {
        fadeup: {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        slideup: {
          from: { transform: 'translateY(100%)' },
          to: { transform: 'translateY(0)' },
        },
        fade: {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        dropin: {
          from: { opacity: '0', transform: 'translateY(-18px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        // 詳情全頁浮層由右滑入（DetailSheet / BookmarkDetailSheet / TransitDetail 已引用，先前漏定義）
        slideleft: {
          from: { transform: 'translateX(100%)' },
          to: { transform: 'translateX(0)' },
        },
      },
      animation: {
        fadeup: 'fadeup 0.35s ease both',
        slideup: 'slideup 0.3s cubic-bezier(0.2, 0.8, 0.2, 1) forwards',
        fade: 'fade 0.2s ease forwards',
        dropin: 'dropin 0.35s cubic-bezier(0.2, 0.9, 0.2, 1)',
        slideleft: 'slideleft 0.28s cubic-bezier(0.2, 0.8, 0.2, 1) both',
      },
    },
  },
  plugins: [
    // 手機橫放：高度不夠放上下兩條導覽，改走左側導覽＋右側行程。
    // 用 variant 而不是 screens，是因為 screens 一放 raw 條件，專案在用的 min-[390px]: 這類寫法就會失效
    ({ addVariant }) => addVariant('land', '@media (orientation: landscape) and (min-width: 560px) and (max-height: 500px)'),
  ],
}
