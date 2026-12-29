import itemsData from '../data/items.json';

export type ItemCategory = 'weapon' | 'armor' | 'accessory' | 'consumable' | 'keyItem';

export interface CatalogItem {
  id: string;
  name: string;
  category: ItemCategory;
  price: number;
  icon: string;
  desc: string;
  user?: string;
  hp?: number;
  hz?: number;
  atk?: number;
  def?: number;
  spd?: number;
  target?: string;
}

const ALL_ITEMS: CatalogItem[] = [
  ...itemsData.weapons.map((w) => ({
    id: w.id,
    name: w.name,
    category: 'weapon' as const,
    price: w.price,
    icon: w.icon,
    desc: w.desc,
    user: w.user,
    atk: w.atk,
    def: 'def' in w ? w.def : undefined,
    spd: 'spd' in w ? w.spd : undefined,
  })),
  ...itemsData.armor.map((a) => ({
    id: a.id,
    name: a.name,
    category: 'armor' as const,
    price: a.price,
    icon: a.icon,
    desc: a.desc,
    def: a.def,
  })),
  ...itemsData.accessories.map((acc) => ({
    id: acc.id,
    name: acc.name,
    category: 'accessory' as const,
    price: acc.price,
    icon: acc.icon,
    desc: acc.desc,
    atk: 'atk' in acc ? acc.atk : undefined,
    spd: 'spd' in acc ? acc.spd : undefined,
  })),
  ...itemsData.consumables.map((c) => ({
    id: c.id,
    name: c.name,
    category: 'consumable' as const,
    price: c.price,
    icon: c.icon,
    desc: c.desc,
    hp: 'hp' in c ? c.hp : undefined,
    hz: 'hz' in c ? c.hz : undefined,
    target: 'target' in c ? c.target : undefined,
  })),
  ...itemsData.keyItems.map((k) => ({
    id: k.id,
    name: k.name,
    category: 'keyItem' as const,
    price: k.id === 'blank_cassette_tape' ? 40 : 0,
    icon: k.icon,
    desc: k.desc,
  })),
];

const ITEM_MAP = new Map<string, CatalogItem>(ALL_ITEMS.map((item) => [item.id, item]));

export function getItemById(id: string): CatalogItem | undefined {
  return ITEM_MAP.get(id);
}

export function getAllItems(): readonly CatalogItem[] {
  return ALL_ITEMS;
}

export const OAKHAVEN_DINER_STOCK: readonly string[] = [
  'diner_coffee',
  'soda_can',
  'foil_sandwich',
  'bandage_roll',
  'burger_and_fries',
  'blank_cassette_tape',
];
