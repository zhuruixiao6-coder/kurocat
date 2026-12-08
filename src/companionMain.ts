/**
 * 多猫同屏 · 伙伴猫窗口
 *
 * 独立窗口里跑一个 3D 引擎实例：只画猫（隐藏键鼠台面），
 * 自己在屏幕底部巡逻（窗口位移由 Rust 侧 WebView 的 setPosition 完成），
 * 主窗口打字时跟着抬手敲两下。
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { currentMonitor, getCurrentWindow } from '@tauri-apps/api/window';
import { PhysicalPosition } from '@tauri-apps/api/dpi';
import { KuroCatEngine3D } from './catEngine3d';
import { DEFAULT_BUILTIN_CATS, type CatSkinConfig } from './catSkins';

interface CompanionSettings {
  catBreed?: string;
  scale?: number;
  walkMode?: string;
}

const canvas = document.getElementById('companion-canvas') as HTMLCanvasElement;
const appWindow = getCurrentWindow();

let engine: KuroCatEngine3D | null = null;
let cats: CatSkinConfig[] = [...DEFAULT_BUILTIN_CATS];
let settings: CompanionSettings = {};
let winPos = { x: 0, y: 0 };
let winSize = { width: 300, height: 320 };

function pickSkin(): CatSkinConfig | undefined {
  const mainBreed = settings.catBreed;
  const candidates = cats.filter((c) => c.id !== mainBreed);
  const pool = candidates.length > 0 ? candidates : cats;
  return pool[Math.floor(Math.random() * pool.length)];
}

function applySkin(): void {
  if (!engine) return;
  const skin = pickSkin();
  if (skin) engine.setCatSkin(skin);
}

/** 把引擎算出来的位移换算成窗口移动（自己钳制在屏幕内，避免跑出可视区） */
async function moveBy(dx: number, dy: number): Promise<void> {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
  const monitor = await currentMonitor().catch(() => null);
  const area = monitor
    ? { x: monitor.position.x, y: monitor.position.y, w: monitor.size.width, h: monitor.size.height }
    : { x: 0, y: 0, w: 1920, h: 1080 };
  const scale = monitor?.scaleFactor ?? 1;
  const minX = area.x;
  const maxX = area.x + area.w - winSize.width * scale;
  const minY = area.y;
  const maxY = area.y + area.h - winSize.height * scale;

  winPos = {
    x: Math.min(maxX, Math.max(minX, winPos.x + dx)),
    y: Math.min(maxY, Math.max(minY, winPos.y + dy)),
  };
  await appWindow.setPosition(new PhysicalPosition(Math.round(winPos.x), Math.round(winPos.y))).catch(() => {});
}

async function syncWindowGeometry(): Promise<void> {
  const pos = await appWindow.outerPosition().catch(() => null);
  if (pos) winPos = { x: pos.x, y: pos.y };
  const inner = await appWindow.innerSize().catch(() => null);
  if (inner) winSize = { width: inner.width, height: inner.height };
}

async function boot(): Promise<void> {
  try {
    const [s, loadedCats] = await Promise.all([
      invoke<CompanionSettings>('get_settings').catch(() => ({} as CompanionSettings)),
      invoke<CatSkinConfig[]>('get_cats').catch(() => [] as CatSkinConfig[]),
    ]);
    settings = s ?? {};
    if (Array.isArray(loadedCats) && loadedCats.length > 0) cats = loadedCats;
  } catch {
    // 非 Tauri 环境（网页预览）时用内置皮肤兜底
  }

  await syncWindowGeometry();

  engine = new KuroCatEngine3D(canvas, { embedded: false });
  engine.setDeskVisible(false);
  engine.setRenderScale(0.86);
  engine.setPrivacyMode(false);
  engine.setIdlePlay(true, 30);
  applySkin();

  // 自己的走位：复用引擎的自主巡逻步态，位移交给窗口
  void (async () => {
    const pxPerUnit = Math.max(60, (winSize.width || 300) / 3.12);
    engine?.setWalkScale(pxPerUnit);
    engine?.setWalkMoveHandler((dx: number, dy: number) => {
      void moveBy(dx, dy);
    });
    engine?.setWalkMode('roam');
  })();

  engine.start();
  window.addEventListener('resize', () => engine?.resize());

  // 音乐律动：伙伴猫也跟着系统正在播放的音乐点头摇尾（和主猫同一套平滑引擎）
  await listen<{ level: number; beat: boolean }>('kuro-audio-beat', (ev) => {
    const p = ev.payload;
    if (!p) return;
    engine?.setAudioPulse(Number(p.level) || 0, Boolean(p.beat));
  });

  // 主窗口打字 → 伙伴猫跟着敲两下
  let lastTypingAt = 0;
  await listen('kuro-companion-typing', () => {
    if (!engine) return;
    const now = performance.now();
    if (now - lastTypingAt < 110) return;
    lastTypingAt = now;
    const vkPool = [0x41, 0x44, 0x45, 0x53, 0x20, 0x10];
    const vk = vkPool[Math.floor(Math.random() * vkPool.length)];
    engine.onKeyDown(vk, false);
    window.setTimeout(() => engine?.onKeyUp(vk), 90 + Math.random() * 60);
  });

  // 设置变化（换猫 / 缩放）时刷新：主窗口广播的 kuro-settings 所有窗口都能收到
  await listen<CompanionSettings>('kuro-settings', (ev) => {
    if (ev.payload && typeof ev.payload === 'object') {
      settings = { ...settings, ...ev.payload };
    }
    applySkin();
  });

  // 关窗时停掉渲染循环
  window.addEventListener('beforeunload', () => engine?.stop());
}

void boot();
