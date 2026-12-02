import type Artplayer from 'artplayer';
import artplayerPluginDanmuku, { type Option } from 'artplayer-plugin-danmuku';
import { useAppStore, type DanmakuSettings } from '@/lib/store';

function options(s: DanmakuSettings, previous?: DanmakuSettings): Option {
  return {
    danmuku: [], visible: s.enabled && s.visible, opacity: s.opacity, speed: s.speed,
    antiOverlap: s.antiOverlap, modes: s.modes, margin: [`${s.marginTop}%`, `${s.marginBottom}%`],
    // 插件只要收到字号就会清屏；拖动其他滑块时保留正在显示的弹幕。
    ...(s.fontSize !== previous?.fontSize && { fontSize: s.fontSize }),
  };
}

export function mountPlayerDanmaku(art: Artplayer, openSettings: () => void) {
  const plugin = artplayerPluginDanmuku({
    ...options(useAppStore.getState().danmaku), emitter: false, heatmap: false, synchronousPlayback: true,
  })(art);
  art.setting.add({
    name: 'danmaku-settings', html: '弹幕设置', tooltip: '打开',
    onClick(item) { art.setting.show = false; openSettings(); return item.tooltip; },
  });
  const unsubscribe = useAppStore.subscribe(({ danmaku }, previous) => {
    if (danmaku === previous.danmaku) return;
    plugin.config(options(danmaku, previous.danmaku));
    if (danmaku.modes !== previous.danmaku.modes) {
      // 自定义面板不走插件工具栏的点击事件；插件用这三个属性过滤已上屏的弹幕。
      for (const mode of [0, 1, 2] as const) {
        art.template.$player.dataset[`danmukuMode${mode}`] = String(danmaku.modes.includes(mode));
      }
    }
  });
  art.on('video:seeked', () => { if (!plugin.isHide) plugin.reset(); });
  art.on('destroy', unsubscribe);
  return plugin;
}
