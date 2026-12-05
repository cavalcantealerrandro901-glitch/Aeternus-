const RARITY = {
    comum: { name: 'Comum', color: 0x9ca3af },
    incomum: { name: 'Incomum', color: 0x22c55e },
    raro: { name: 'Raro', color: 0x3b82f6 },
    epico: { name: 'Épico', color: 0xa855f7 },
    lendario: { name: 'Lendário', color: 0xf59e0b },
    lendaria: { name: 'Lendária', color: 0xf59e0b },
    mitica: { name: 'Mítica', color: 0xef4444 },
    mitico: { name: 'Mítico', color: 0xef4444 },
    cosmico: { name: 'Cósmico', color: 0x06b6d4 },
    cosmica: { name: 'Cósmica', color: 0x06b6d4 },
    unica: { name: 'Única', color: 0xf43f5e }
};

const ITEMS = {
    espada_ferro: {
        id: 'espada_ferro',
        name: 'Espada de Ferro',
        emoji: '⚔️',
        category: 'arma',
        rarity: 'comum',
        desc: 'Lâmina simples.'
    },
    escudo_madeira: {
        id: 'escudo_madeira',
        name: 'Escudo de Madeira',
        emoji: '🛡️',
        category: 'armadura',
        rarity: 'comum',
        desc: 'Proteção leve.'
    },

};

const store = require('./store');

const RECIPES = {};
const TRADE_SHOP = [];

function loadCustomItems() {
    try {
        const stored = store.load('custom_items.json', {}) || {};
        const entries = Object.entries(stored)
            .filter(([, item]) => item && typeof item === 'object' && !item.classId && !item.exclusive && !item.uniqueAbility && !item.bookAttr)
            .map(([id, item]) => {
                const normalized = { ...item };
                delete normalized.effects;
                delete normalized.classId;
                delete normalized.exclusive;
                delete normalized.uniqueAbility;
                delete normalized.bookAttr;
                return [id, normalized];
            });
        const safe = Object.fromEntries(entries);
        if (JSON.stringify(safe) !== JSON.stringify(stored)) store.save('custom_items.json', safe);
        return safe;
    } catch (_) { return {}; }
}
function saveCustomItems(data) {
    store.save('custom_items.json', data);
    return data;
}
function createCustomItems(list) {
    const custom = loadCustomItems();
    const created = [];
    for (const raw of Array.isArray(list) ? list : []) {
        const id = String(raw.id || '').trim().toLowerCase();
        if (!id || custom[id]) continue;
        const category = String(raw.category || '').toLowerCase();
        const item = {
            id,
            name: String(raw.name || id),
            emoji: String(raw.emoji || '🎒'),
            category: ['armadura', 'acessorio', 'consumivel'].includes(category) ? category : 'acessorio',
            rarity: String(raw.rarity || 'comum').toLowerCase(),
            desc: String(raw.description || raw.desc || ''),
        };
        custom[id] = item;
        created.push(item);
    }
    if (created.length) saveCustomItems(custom);
    return created;
}

function getItemDef(id) {
    const key = String(id || '').trim().toLowerCase();
    return ITEMS[id] || ITEMS[key] || loadCustomItems()[key] || null;
}

function instantiateItem(id, overrides = {}) {
    const key = String(id || '').trim();
    const def = getItemDef(key);
    if (!def) return null;
    return {
        id: def.id,
        name: def.name,
        emoji: def.emoji || '📦',
        category: def.category || 'misc',
        rarity: def.rarity || 'comum',
        desc: def.desc || '',
        consumable: !!def.consumable,
        ...overrides
    };
}

function getRecipe(id) {
    const key = String(id || '').trim().toLowerCase();
    return RECIPES[key] || null;
}

function listRecipesFor() {
    return Object.values(RECIPES);
}

function listItems(filter) {
    return Object.values(ITEMS).filter((it) => {
        if (!filter) return true;
        if (filter.category && it.category !== filter.category) return false;
        return true;
    });
}

module.exports = {
    RARITY,
    ITEMS,
    RECIPES,
    TRADE_SHOP,
    getItemDef,
    getRecipe,
    listRecipesFor,
    listItems,
    instantiateItem,
    loadCustomItems,
    createCustomItems
};
