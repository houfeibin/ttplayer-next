import { memo } from 'react';
import type { IconKey } from './registry';
import { resolveIcon } from './registry';

interface IconProps {
  name: IconKey;
  /** 输出尺寸（px）。默认 18。 */
  size?: number;
  /** 皮肤图标覆盖（阶段三注入）；阶段一可省略。 */
  skinOverrides?: Record<string, unknown> & Parameters<typeof resolveIcon>[1];
  className?: string;
  /** 无障碍标签；纯装饰图标请传 undefined 并配合 aria-hidden。 */
  title?: string;
}

/**
 * 统一图标组件（方案 C）。
 *
 * 三态分发 + 两级回退：
 *   sprite（<use>）→ emoji（<span>）
 *   image / glyph 为阶段三扩展；此处按 resolveIcon 返回的 kind 渲染。
 * 使用 React.memo：仅 name/size 变化的组件重渲染，图标切换不波及无关节点。
 */
export const Icon = memo(function Icon({
  name,
  size = 18,
  skinOverrides,
  className,
  title,
}: IconProps) {
  const src = resolveIcon(name, skinOverrides as Parameters<typeof resolveIcon>[1]);
  const base = { width: size, height: size, className };
  // 统一图标与相邻文字的垂直居中，替代各调用处 manual verticalAlign 偏移
  const align = { verticalAlign: 'middle' as const };

  switch (src.kind) {
    case 'sprite':
      return (
        // biome-ignore lint/a11y/noSvgWithoutTitle: 通用图标组件，title 按条件动态提供（spread 内 role/aria-label）
        <svg
          {...base}
          style={align}
          viewBox="0 0 24 24"
          fill="currentColor"
          {...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
        >
          <use href={src.ref} />
        </svg>
      );
    case 'image':
      // 皮肤 PNG/SVG：加载失败回退 emoji 兜底
      return (
        <img
          src={src.src}
          alt={title ?? ''}
          width={size}
          height={size}
          className={className}
          style={align}
          loading="lazy"
          onError={(e) => {
            const target = e.currentTarget;
            target.onerror = null; // 防循环
            target.replaceWith(document.createTextNode('🔲'));
          }}
        />
      );
    case 'glyph':
      return (
        <span
          className={className}
          style={{ ...align, fontFamily: src.font, fontSize: size, lineHeight: 1, ...base }}
          {...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
        >
          {src.code}
        </span>
      );
    case 'emoji':
      return (
        <span
          className={className}
          style={align}
          {...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
        >
          {src.value}
        </span>
      );
  }
});
