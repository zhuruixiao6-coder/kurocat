/**
 * 商品目录（1100 件）+ 内容日历。
 *
 * `src/shop.json` 由 `scripts/gen_catalog.py` 从《全量配置 + 全量排序》生成，
 * 同一份数据也编译进了 Rust（`shop_table.rs`，用于校验价格与上架周），
 * 这里只负责前端展示与预览渲染。
 */
import raw from './shop.json';

export interface CatalogItem {
  id: string;
  name: string;
  kind: 'equip' | 'effect';
  slot: string;
  shape: string;
  c1: string;
  c2: string;
  price: number;
  rarity: string;
  trigger: string;
  /** 上架周：0 = 首发，之后每周一解锁一批 */
  week: number;
  desc: string;
  icon: string;
  motion: string;
}

interface CatalogFile {
  version: number;
  epoch: string;
  weeks: number;
  items: CatalogItem[];
}

const file = raw as unknown as CatalogFile;

export const CATALOG: CatalogItem[] = file.items;
export const CATALOG_EPOCH = file.epoch;
export const CATALOG_WEEKS = file.weeks;

const EPOCH_MS = new Date(`${CATALOG_EPOCH}T00:00:00+08:00`).getTime();

/** 当前是内容日历的第几周（与 Rust 侧 current_week 同一算法） */
export function currentWeek(): number {
  const days = Math.floor((Date.now() - EPOCH_MS) / 86_400_000);
  return days <= 0 ? 0 : Math.floor(days / 7);
}

export const BY_ID = new Map<string, CatalogItem>(CATALOG.map((item) => [item.id, item]));

export function itemById(id: string): CatalogItem | undefined {
  return BY_ID.get(id);
}

/** 已上架（本周及之前）的商品 */
export function releasedItems(week = currentWeek()): CatalogItem[] {
  return CATALOG.filter((item) => item.week <= week);
}

/**
 * 同源商品去重：v5.3 扩容时的「编号 id」是老批次「语义 id」的重复定义
 * （同名 + 同 shape + 同 slot + 同配色）。商店只展示主 id，别名 id 仍保留在
 * BY_ID 中，确保老玩家已购/已装备的 id 不会失效。
 */
const DUPLICATE_ALIAS: Record<string, string> = {
  acc_back_01_1: 'acc_back_angelwings',
  acc_back_02_1: 'acc_back_devilwings',
  acc_back_03_1: 'acc_back_butterfly',
  acc_back_06_1: 'acc_back_backpack',
  acc_back_08_1: 'acc_back_cape',
  acc_face_01_1: 'acc_face_round',
  acc_face_02_1: 'acc_face_heartshades',
  acc_face_03_1: 'acc_face_goggles',
  acc_face_04_1: 'acc_face_eyepatch',
  acc_face_05_1: 'acc_face_mask',
  acc_face_06_1: 'acc_face_blush',
  acc_face_07_1: 'acc_face_pixelshades',
  acc_floor_01_1: 'acc_floor_cushion',
  acc_head_01_1: 'acc_head_baseball',
  acc_head_02_1: 'acc_head_beanie',
  acc_head_03_1: 'acc_head_witch',
  acc_head_04_1: 'acc_head_chef',
  acc_head_06_1: 'acc_head_catear',
  acc_head_07_1: 'acc_head_antler',
  acc_head_08_1: 'acc_head_party',
  acc_head_09_1: 'acc_head_crown',
  acc_head_10_1: 'acc_head_nightcap',
  acc_neck_01_1: 'acc_neck_bell',
  acc_neck_02_1: 'acc_neck_bowtie',
  acc_neck_03_1: 'acc_neck_plaidscarf',
  acc_paw_01_1: 'acc_paw_socks',
  acc_paw_02_1: 'acc_paw_boots',
  acc_prop_01_1: 'acc_prop_fishsnack',
  acc_prop_02_1: 'acc_prop_coffee',
  acc_prop_03_1: 'acc_prop_book',
  acc_prop_04_1: 'acc_prop_yarn',
  acc_prop_05_1: 'acc_prop_umbrella',
};

export function isAlias(id: string): boolean {
  return id in DUPLICATE_ALIAS;
}

/** 商店列表用：过滤掉重复别名，只留主商品 */
export function releasedItemsForShop(week = currentWeek()): CatalogItem[] {
  return releasedItems(week).filter((item) => !isAlias(item.id));
}

export function upcomingCount(week = currentWeek()): number {
  return CATALOG.filter((item) => item.week > week).length;
}

export const SLOT_LABEL: Record<string, string> = {
  head: '头部',
  face: '面部',
  neck: '颈部',
  back: '背部',
  paw: '爪部',
  floor: '地面',
  prop: '道具',
  fx: '特效',
};

export const RARITY_COLOR: Record<string, string> = {
  普通: '#9aa2ad',
  稀有: '#63b3ed',
  史诗: '#b794f6',
  传说: '#f6c453',
};
