import { memo } from 'react';
import { ICON_SYMBOLS } from './icons';
import type { IconKey, SkinIconConfigOverlay } from './registry';

interface SpriteProps {
  /** 皮肤图标覆盖（阶段三从 store 注入）；阶段一传空对象即可。 */
  skinOverrides?: SkinIconConfigOverlay['icons'];
}

/**
 * 内联 SVG Sprite：运行时一次性将全部内置 <symbol> 注入 DOM，
 * 供 <Icon> 以 <use href="#ic-*"> 复用。规避 CSP 限制与外链跨域问题。
 */
export const IconSprite = memo(function IconSprite({ skinOverrides }: SpriteProps) {
  const entries = Object.entries(ICON_SYMBOLS);
  const withSkin = !!skinOverrides && Object.keys(skinOverrides).length > 0;

  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        {entries.map(([key, path]) =>
          // 仅当皮肤未覆盖该 key 时才注入内置 symbol，避免重复 id
          !withSkin || !skinOverrides?.[key as IconKey] ? (
            <symbol key={key} id={`ic-${key}`} viewBox="0 0 24 24">
              {path}
            </symbol>
          ) : null,
        )}
        {withSkin &&
          skinOverrides &&
          Object.entries(skinOverrides).map(([key, src]) =>
            src.kind === 'sprite' ? (
              // 皮肤提供的 sprite 引用已存在于全局，此处仅占位（真实 symbol 由阶段三注册）
              <symbol key={key} id={src.ref.replace('#', '')} viewBox="0 0 24 24" />
            ) : null,
          )}
      </defs>
    </svg>
  );
});
