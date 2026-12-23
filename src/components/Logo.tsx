import Icon from './Icon'

// 品牌標記：薰衣草紫漸層圓角方塊內含 pin，右下掛一顆粉色 heart 小圓＝兩人意象。
// 尺寸為動態，故用 inline style 換算（對應 design_handoff 的 Logo）。
export default function Logo({ size = 58 }: { size?: number }) {
  return (
    <div
      className="relative flex flex-none items-center justify-center"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.3,
        background: 'linear-gradient(150deg, var(--primary), color-mix(in srgb, var(--primary) 55%, #fff))',
        boxShadow: `0 ${size * 0.08}px ${size * 0.25}px rgba(60, 46, 120, 0.22)`,
      }}
    >
      <span className="flex text-white">
        <Icon name="pin" size={size * 0.5} fill />
      </span>
      <span
        className="absolute flex items-center justify-center text-white"
        style={{
          right: -4,
          bottom: -4,
          width: size * 0.42,
          height: size * 0.42,
          borderRadius: '50%',
          background: 'var(--pink)',
          // 固定 3px 在列表頁的小 Logo 上會把愛心吃掉一半
          border: `${Math.max(1.5, size * 0.05)}px solid var(--bg)`,
        }}
      >
        <Icon name="heart" size={size * 0.2} fill />
      </span>
    </div>
  )
}
