const store = require('./store');

const DEFAULT = {
    prefix: 'O.',
    languages: { commands: 'pt-BR' },
    logs: { enabled: false, channelId: null, events: {} },
    welcome: { enabled: false, channelId: null, message: 'Bem-vindo {user} ao **{server}**!', embed: true },
    leave: { enabled: false, channelId: null, message: '{user} saiu de **{server}**.' },
    automod: {
        // Desligado por padrão: só ativa quando o admin usar o comando (ex: O.spam false)
        enabled: false,
        antiSpam: false,
        antiLink: false,
        antiInvite: false,
        maxMessages: 6,
        windowMs: 5000,
        maxDuplicates: 3,
        minLength: 0,
        punish: 'delete'
    },
    tickets: {
        enabled: false,
        categoryId: null,
        supportRoleId: null,
        logChannelId: null,
        maxOpen: 3
    },
    economy: { dailyMin: 5000, dailyMax: 50000, robEnabled: true, workEnabled: true },
    suggestions: { enabled: false, channelId: null, upvoteEmoji: '👍', downvoteEmoji: '👎' },
    reports: { enabled: false, channelId: null, anon: true },
    hierarchy: { enabled: false, roleIds: {} },
    starboard: { enabled: false, channelId: null, minStars: 3, emoji: '⭐' },
    autorole: { enabled: false, roleId: null, delaySec: 0 },
    verification: {
        enabled: false,
        roleId: null,
        channelId: null,
        buttonLabel: 'Verificar',
        message: 'Clique para se verificar e acessar o servidor.'
    },
    antinuke: {
        enabled: false,
        maxBans: 3,
        maxKicks: 5,
        maxChannels: 3,
        windowSec: 30
    },
    drops: {
        enabled: true,
        channelId: null,
        activationPrefix: 'O.',
        embedColor: '#8B5CF6',
        winnerMessage: '🏆 Parabéns {winners}! Você venceu o drop de **{prize}**.',
        winnerDm: true,
        templateId: 'default',
        templates: [
            {
                id: 'default',
                name: 'Modelo padrão',
                title: '🎁 DROP EM ANDAMENTO',
                description: '**Prêmio:** {prize}\n**Vencedores:** {winners_count}\n**Termina:** {ends}\n\nClique em **Participar** para entrar ou **Sair** para desistir.',
                footer: 'Por {host} · {participants} participante(s)',
                color: '#8B5CF6'
            }
        ],
        requirements: {
            minMessagesDay: 0,
            minMessagesWeek: 0,
            minMessagesMonth: 0,
            requiredRoleIds: [],
            blockedRoleIds: [],
            bypassRoleIds: [],
            minInvites: 0,
            minFlocos: 0,
            minCristais: 0
        },
        extraEntries: [],
        sorteioModels: []
    },
    shop: { enabled: true, vips: [] },
    birthday: {
        enabled: false,
        channelId: null,
        message: '🎂 Feliz aniversário, {user}!',
        roleId: null
    },
    counting: {
        enabled: false,
        channelId: null,
        current: 0,
        allowSameUser: false
    },
    sticky: { enabled: false, channelId: null, content: '', every: 8 },
    autoPublish: { enabled: false, channelIds: [] },
    memberCounter: { enabled: false, channelId: null, format: '👥 Membros: {count}' },
    autoReact: { enabled: false, channelId: null, emojis: ['👍', '❤️'] },
    autoThread: { enabled: false, channelId: null, nameFormat: 'Discussão · {user}' },
    dmWelcome: { enabled: false, message: 'Olá {user}! Bem-vindo ao **{server}**.' },
    mentionGuard: { enabled: false, maxMentions: 5, punish: 'delete' },
    voiceHub: { enabled: false, channelId: null, createTemp: false },
    partnership: {
        enabled: true,
        channelId: null,
        roleId: null,
        notifyRoleId: null,
        phrase: '🤝 **Nova parceria!**\nRepresentante: {rep}\nServidor: **{server}**\nConvite: {invite}',
        image: null
    }
};

function deepMerge(a, b) {
    const out = { ...a };
    for (const [k, v] of Object.entries(b || {})) {
        if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = deepMerge(a[k] || {}, v);
        else out[k] = v;
    }
    return out;
}

const MERGE_KEYS = [
    'logs', 'welcome', 'leave', 'automod', 'tickets', 'economy',
    'suggestions', 'reports', 'starboard', 'autorole', 'verification',
    'antinuke', 'shop', 'birthday', 'counting', 'sticky', 'autoPublish',
    'memberCounter', 'autoReact', 'autoThread', 'dmWelcome', 'mentionGuard', 'voiceHub', 'hierarchy', 'drops', 'partnership'
];

function getSettings(guildId) {
    const all = store.load('guilds.json', {});
    const g = all[guildId] || {};
    const out = { ...structuredClone(DEFAULT), ...g };
    for (const k of MERGE_KEYS) {
        out[k] = { ...DEFAULT[k], ...(g[k] || {}) };
    }
    out.drops = {
        ...DEFAULT.drops,
        ...(g.drops || {}),
        requirements: {
            ...DEFAULT.drops.requirements,
            ...((g.drops && g.drops.requirements) || {})
        },
        extraEntries: Array.isArray(g.drops?.extraEntries)
            ? g.drops.extraEntries
            : DEFAULT.drops.extraEntries,
        templates: Array.isArray(g.drops?.templates) && g.drops.templates.length
            ? g.drops.templates
            : DEFAULT.drops.templates,
        sorteioModels: Array.isArray(g.drops?.sorteioModels) ? g.drops.sorteioModels : []
    };
    // Ignora configurações legadas dos sistemas removidos.
    delete out.xp;
    delete out.levels;
    if (out.drops?.requirements) delete out.drops.requirements.minLevel;

    out.shop = {
        ...DEFAULT.shop,
        ...(g.shop || {}),
        vips: Array.isArray(g.shop?.vips) ? g.shop.vips : DEFAULT.shop.vips
    };
    out.autoPublish = {
        ...DEFAULT.autoPublish,
        ...(g.autoPublish || {}),
        channelIds: Array.isArray(g.autoPublish?.channelIds)
            ? g.autoPublish.channelIds
            : DEFAULT.autoPublish.channelIds
    };
    out.autoReact = {
        ...DEFAULT.autoReact,
        ...(g.autoReact || {}),
        emojis: Array.isArray(g.autoReact?.emojis)
            ? g.autoReact.emojis
            : DEFAULT.autoReact.emojis
    };
    return out;
}

function normalizePrefix(raw) {
    let p = raw == null ? '' : String(raw).trim();
    if (!p) p = 'O.';
    if (p.length > 5) p = p.slice(0, 5);
    p = p.replace(/\s+/g, '');
    if (!p) p = 'O.';
    return p;
}

function setSettings(guildId, patch) {
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'prefix')) {
        patch = { ...patch, prefix: normalizePrefix(patch.prefix) };
    }

    const all = store.load('guilds.json', {});
    all[guildId] = deepMerge(all[guildId] || {}, patch);
    if (patch.drops?.extraEntries) {
        all[guildId].drops = all[guildId].drops || {};
        all[guildId].drops.extraEntries = patch.drops.extraEntries;
    }
    if (patch.drops?.requirements) {
        all[guildId].drops = all[guildId].drops || {};
        all[guildId].drops.requirements = {
            ...(all[guildId].drops.requirements || {}),
            ...patch.drops.requirements
        };
        if (Array.isArray(patch.drops.requirements.requiredRoleIds)) {
            all[guildId].drops.requirements.requiredRoleIds =
                patch.drops.requirements.requiredRoleIds;
        }
        if (Array.isArray(patch.drops.requirements.blockedRoleIds)) {
            all[guildId].drops.requirements.blockedRoleIds =
                patch.drops.requirements.blockedRoleIds;
        }
        if (Array.isArray(patch.drops.requirements.bypassRoleIds)) {
            all[guildId].drops.requirements.bypassRoleIds =
                patch.drops.requirements.bypassRoleIds.map(String);
        }
    }
    if (patch.shop?.vips) {
        all[guildId].shop = all[guildId].shop || {};
        all[guildId].shop.vips = patch.shop.vips;
    }
    if (patch.autoPublish?.channelIds) {
        all[guildId].autoPublish = all[guildId].autoPublish || {};
        all[guildId].autoPublish.channelIds = patch.autoPublish.channelIds;
    }
    if (patch.autoReact?.emojis) {
        all[guildId].autoReact = all[guildId].autoReact || {};
        all[guildId].autoReact.emojis = patch.autoReact.emojis;
    }
    store.save('guilds.json', all);
    return getSettings(guildId);
}

function getLanguage(guildId) {
    const languages = getSettings(guildId).languages || {};
    const allowed = new Set(['pt-BR', 'en', 'es', 'fr', 'de']);
    const value = languages.commands;
    return allowed.has(value) ? value : 'pt-BR';
}

function getPrefix(guildId) {
    return normalizePrefix(getSettings(guildId).prefix);
}

function setPrefix(guildId, prefix) {
    return setSettings(guildId, { prefix: normalizePrefix(prefix) });
}

module.exports = { getSettings, setSettings, getPrefix, setPrefix, getLanguage, normalizePrefix, DEFAULT };
