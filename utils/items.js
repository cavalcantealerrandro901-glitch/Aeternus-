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

const REMOVED_CLASS_ITEM_IDS = new Set(["acessorio_anel_da_corrente_celeste","acessorio_anel_do_conhecimento","acessorio_anel_do_vendaval","acessorio_bracelete_do_combate","acessorio_broto_ancestral","acessorio_coracao_incandescente","acessorio_cristal_congelado","acessorio_cristal_glacial","acessorio_emblema_do_guardiao","acessorio_fragmento_do_amanhecer","acessorio_fragmento_do_eclipse","acessorio_fragmento_do_monolito","acessorio_fragmento_solar","acessorio_medalhao_carmesim","acessorio_medalhao_das_sombras","acessorio_medalhao_do_duelista","acessorio_nucleo_alquimico","acessorio_nucleo_arcano","acessorio_nucleo_da_fornalha","acessorio_nucleo_de_pedra","acessorio_nucleo_do_trovao","acessorio_nucleo_sombrio","acessorio_nucleo_tempestuoso","acessorio_nucleo_vulcanico","acessorio_olho_do_cacador","acessorio_perola_abissal","acessorio_perola_da_mare","acessorio_presa_do_rastreador","acessorio_semente_ancestral","acessorio_totem_da_furia","arma_adaga_do_silencio","arma_arco_da_cacada","arma_arco_do_olho_preciso","arma_cajado_da_chama_eterna","arma_cajado_da_mare","arma_cajado_da_natureza_viva","arma_cajado_da_terra_profunda","arma_cajado_do_eclipse","arma_cajado_do_gelo_eterno","arma_cajado_do_primeiro_sol","arma_cajado_do_relampago","arma_cajado_dos_ventos","arma_escudo_do_bastiao","arma_espada_da_corrente_celeste","arma_espada_da_mare_profunda","arma_espada_do_eter_arcano","arma_espada_do_inverno_eterno","arma_espada_do_primeiro_raio","arma_grimorio_arcano","arma_lamina_da_erupcao","arma_lamina_da_floresta_viva","arma_lamina_do_eclipse","arma_lamina_do_monolito","arma_lamina_do_primeiro_corte","arma_lamina_do_relampago","arma_lamina_do_sangue_negro","arma_machado_da_furia","arma_maleta_da_grande_alquimia","arma_manoplas_do_impacto","arma_martelo_da_forja","armadura_armadura_da_corrente_celeste","armadura_armadura_da_erupcao","armadura_armadura_da_floresta_viva","armadura_armadura_da_forja","armadura_armadura_da_mare_profunda","armadura_armadura_do_bastiao","armadura_armadura_do_eclipse","armadura_armadura_do_eter_arcano","armadura_armadura_do_inverno_eterno","armadura_armadura_do_monolito","armadura_armadura_do_primeiro_corte","armadura_armadura_do_primeiro_raio","armadura_armadura_do_rastreador","armadura_armadura_do_relampago","armadura_armadura_do_sangue_negro","armadura_armadura_do_silencio","armadura_couraca_da_furia","armadura_couraca_do_impacto","armadura_do_veu","armadura_manto_da_chama","armadura_manto_da_floresta","armadura_manto_da_grande_alquimia","armadura_manto_da_tempestade","armadura_manto_das_mares","armadura_manto_das_trevas","armadura_manto_do_arcano","armadura_manto_do_inverno","armadura_manto_do_monolito","armadura_manto_do_vendaval","armadura_manto_solar","bengala_investigador","caderno_deducoes","capa_detetive_arcano","cetro_da_genese","colar_da_ressurreicao","dado_da_morte","escudo_deducao_cosmica_suprema","espada_do_ceu","foice_grande","livro_agilidade","livro_defesa","livro_forca","livro_vida","manto_cosmico","manto_negro_armadura","olho_infinito_absoluto","orbe_do_arquiteto","reliquia_verdade_absoluta"]);

const store = require('./store');

const RECIPES = {};
const TRADE_SHOP = [];

function loadCustomItems() {
    try {
        const stored = store.load('custom_items.json', {}) || {};
        const entries = Object.entries(stored)
            .filter(([key, item]) => item && typeof item === 'object' && !REMOVED_CLASS_ITEM_IDS.has(String(item.id || key)) && !item.classId && !item.exclusive && !item.uniqueAbility && !item.bookAttr)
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
        if (!id || REMOVED_CLASS_ITEM_IDS.has(id) || custom[id]) continue;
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
    if (REMOVED_CLASS_ITEM_IDS.has(key)) return null;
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

function isRemovedLegacyItem(id) {
    return REMOVED_CLASS_ITEM_IDS.has(String(id || '').trim().toLowerCase());
}

module.exports = {
    RARITY,
    isRemovedLegacyItem,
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
