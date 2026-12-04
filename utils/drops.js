const store = require('./store');
const eter = require('./eter');
const xp = require('./xp');
const msgStats = require('./msgStats');
const invites = require('./invites');
const { getSettings } = require('./settings');

const KEY = 'drops.json';

function all() {
    return store.load(KEY, {});
}

function save(data) {
    store.save(KEY, data);
}

function parseDuration(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (!s) return 5 * 60 * 1000;
    const m = s.match(/^(\d+)\s*(s|sec|m|min|h|hr|d)?$/i);
    if (!m) return 5 * 60 * 1000;
    const n = Number(m[1]);
    const u = (m[2] || 'm').toLowerCase();
    if (u.startsWith('s')) return Math.max(15000, n * 1000);
    if (u.startsWith('h')) return n * 60 * 60 * 1000;
    if (u.startsWith('d')) return n * 24 * 60 * 60 * 1000;
    return Math.max(15000, n * 60 * 1000);
}

function formatDuration(ms) {
    const s = Math.floor(ms / 1000);
    if (s < 60) return s + 's';
    const m = Math.floor(s / 60);
    if (m < 60) return m + 'm';
    const h = Math.floor(m / 60);
    return h + 'h' + (m % 60 ? m % 60 + 'm' : '');
}

/**
 * Prêmio:
 * - "10000 eter" / "10000 éter" → éter
 * - "500 xp" → XP
 * - "Nitro 1 mês" / qualquer texto → prêmio manual (label)
 */
function parsePrize(raw) {
    const t = String(raw || '').trim();
    if (!t) return { type: 'text', amount: 0, label: '—' };

    const mNumUnit = t.match(/^(\d+(?:[.,]\d+)?)\s*(eter|éter|xp)$/i);
    if (mNumUnit) {
        const amount = Math.floor(Number(String(mNumUnit[1]).replace(',', '.')) || 0);
        const unit = String(mNumUnit[2]).toLowerCase();
        if (unit === 'xp') {
            return { type: 'xp', amount, label: amount.toLocaleString('pt-BR') + ' XP' };
        }
        return { type: 'eter', amount, label: amount.toLocaleString('pt-BR') + ' Éter' };
    }

    // só número → assume éter
    const mOnlyNum = t.match(/^(\d+(?:[.,]\d+)?)$/);
    if (mOnlyNum) {
        const amount = Math.floor(Number(String(mOnlyNum[1]).replace(',', '.')) || 0);
        return { type: 'eter', amount, label: amount.toLocaleString('pt-BR') + ' Éter' };
    }

    return { type: 'text', amount: 0, label: t };
}

function parseReqFlags(text) {
    const t = String(text || '');
    const out = { minLevel: 0, roles: [], accountAgeDays: 0 };
    if (/(?:nivel|nível|level|xp)[:\s]+max\b/i.test(t)) out.minLevel = 500;
    else {
        const ml = t.match(/(?:nivel|nível|level|xp)[:\s]+(\d+)/i);
        if (ml) out.minLevel = Number(ml[1]) || 0;
    }
    const age = t.match(/(?:conta|account)[:\s]+(\d+)/i);
    if (age) out.accountAgeDays = Number(age[1]) || 0;
    const roleMatches = [...t.matchAll(/<@&(\d{16,20})>/g)];
    out.roles = roleMatches.map((x) => x[1]);
    return out;
}

function createDrop(drop) {
    const data = all();
    data[drop.id] = drop;
    save(data);
    return drop;
}

function getDrop(id) {
    return all()[id] || null;
}

function findByRerollId(rid) {
    const data = all();
    for (const d of Object.values(data)) {
        if (d.rerollId === rid || d.messageId === rid) return d;
    }
    return null;
}

function findByMessageId(mid) {
    const data = all();
    for (const d of Object.values(data)) {
        if (d.messageId === mid) return d;
    }
    return null;
}

function updateDrop(id, patch) {
    const data = all();
    if (!data[id]) return null;
    Object.assign(data[id], patch);
    save(data);
    return data[id];
}

function removeDrop(id) {
    const data = all();
    delete data[id];
    save(data);
}

function listActive() {
    return Object.values(all()).filter((d) => d && !d.ended);
}

function cleanupOld() {
    const data = all();
    const now = Date.now();
    let n = 0;
    for (const [id, d] of Object.entries(data)) {
        if (d.ended && d.endedAt && now - d.endedAt > 7 * 24 * 60 * 60 * 1000) {
            delete data[id];
            n++;
        }
    }
    if (n) save(data);
    return n;
}

function payPrize(userId, prize) {
    if (!prize || !prize.amount) return false;
    if (prize.type === 'xp') {
        xp.addXp(userId, prize.amount);
        return true;
    }
    if (prize.type === 'eter') {
        eter.add(userId, prize.amount, { reason: 'drop prize' });
        return true;
    }
    return false;
}

function guildDropConf(guildId) {
    try {
        return getSettings(guildId).drops || {};
    } catch {
        return {};
    }
}

function guildShopVips(guildId) {
    try {
        return getSettings(guildId).shop?.vips || [];
    } catch {
        return [];
    }
}

function getRequirements(guildIdOrDrop, maybeDrop) {
    let guildId = null;
    let drop = null;
    if (typeof guildIdOrDrop === 'string') {
        guildId = guildIdOrDrop;
        drop = maybeDrop || null;
    } else {
        drop = guildIdOrDrop || null;
        guildId = drop?.guildId || null;
    }
    const conf = guildId ? guildDropConf(guildId) : {};
    const base = conf.requirements || {};
    const over = drop?.requirements || {};
    // O drop guarda um retrato do modelo utilizado. Para drops antigos que já
    // guardavam o modelId, recupera as listas diretamente do modelo salvo.
    const savedModel = drop?.sorteioModelId
        ? (conf.sorteioModels || []).find(model => String(model?.id) === String(drop.sorteioModelId))
        : null;
    const modelConfig = savedModel || drop?.sorteioModelConfig || null;
    const usesModelRoles = Boolean(drop?.useSorteioModelConfig || drop?.sorteioModelId);
    const requiredRoleIds =
        over.requiredRoleIds || over.roles || base.requiredRoleIds || base.roles || [];
    const blockedRoleIds = usesModelRoles
        ? (Array.isArray(modelConfig?.blockedRoleIds) ? modelConfig.blockedRoleIds : [])
        : (over.blockedRoleIds || base.blockedRoleIds || []);
    const bypassRoleIds = usesModelRoles
        ? (Array.isArray(modelConfig?.bypassRoleIds) ? modelConfig.bypassRoleIds : [])
        : (over.bypassRoleIds || base.bypassRoleIds || []);
    return {
        minMessagesDay: Number(over.minMessagesDay ?? base.minMessagesDay ?? 0) || 0,
        minMessagesWeek: Number(over.minMessagesWeek ?? base.minMessagesWeek ?? 0) || 0,
        minMessagesMonth: Number(over.minMessagesMonth ?? base.minMessagesMonth ?? 0) || 0,
        minLevel: Number(over.minLevel ?? base.minLevel ?? 0) || 0,
        minInvites: Number(over.minInvites ?? base.minInvites ?? 0) || 0,
        minFlocos: Number(over.minFlocos ?? base.minFlocos ?? 0) || 0,
        minCristais: Number(over.minCristais ?? base.minCristais ?? 0) || 0,
        minEter: Number(over.minEter ?? base.minEter ?? 0) || 0,
        accountAgeDays: Number(over.accountAgeDays ?? base.accountAgeDays ?? 0) || 0,
        requiredRoleIds: Array.isArray(requiredRoleIds) ? requiredRoleIds.map(String) : [],
        blockedRoleIds: Array.isArray(blockedRoleIds) ? blockedRoleIds.map(String) : [],
        bypassRoleIds: Array.isArray(bypassRoleIds) ? bypassRoleIds.map(String) : [],
        roles: Array.isArray(requiredRoleIds) ? requiredRoleIds.map(String) : []
    };
}

function checkRequirements(member, drop) {
    const guildId = drop?.guildId || member?.guild?.id;
    const req = getRequirements(guildId, drop);
    const fails = [];

    for (const rid of req.blockedRoleIds || []) {
        if (member.roles.cache.has(String(rid))) {
            fails.push('cargo bloqueado neste drop');
            return { ok: false, fails, bypass: false };
        }
    }

    const bypassIds = (req.bypassRoleIds || []).map(String);
    if (bypassIds.length && bypassIds.some((rid) => member.roles.cache.has(rid))) {
        return { ok: true, fails: [], bypass: true };
    }

    const level = xp.get(member.id).level || 0;
    if (level < (req.minLevel || 0)) fails.push(`nível XP: ${level}/${req.minLevel}`);

    const stats = msgStats.getUser(guildId, member.id);
    if (stats.today < (req.minMessagesDay || 0)) fails.push(`mensagens hoje: ${stats.today}/${req.minMessagesDay}`);
    if (stats.week < (req.minMessagesWeek || 0)) fails.push(`mensagens na semana: ${stats.week}/${req.minMessagesWeek}`);
    if (stats.month < (req.minMessagesMonth || 0)) fails.push(`mensagens no mês: ${stats.month}/${req.minMessagesMonth}`);

    if (req.minInvites > 0) {
        const inviteStats = invites.getStats(guildId, member.id);
        if ((inviteStats.active || 0) < req.minInvites) fails.push(`convites: ${inviteStats.active || 0}/${req.minInvites}`);
    }

    if (req.minEter > 0 && eter.get(member.id) < req.minEter) {
        fails.push(`éter: ${eter.formatPlain(eter.get(member.id))}/${eter.formatPlain(req.minEter)}`);
    }

    if (req.accountAgeDays > 0) {
        const age = (Date.now() - member.user.createdTimestamp) / (24 * 60 * 60 * 1000);
        if (age < req.accountAgeDays) fails.push(`conta com ${Math.floor(age)}d / ${req.accountAgeDays}d`);
    }

    if (req.requiredRoleIds?.length) {
        const has = req.requiredRoleIds.some((rid) => member.roles.cache.has(String(rid)));
        if (!has) fails.push('cargo exigido');
    }
    if (req.accountAgeDays > 0) {
        const age = (Date.now() - member.user.createdTimestamp) / (24 * 60 * 60 * 1000);
        if (age < req.accountAgeDays)
            fails.push(`conta com ${Math.floor(age)}d / ${req.accountAgeDays}d`);
    }
    return { ok: !fails.length, fails, bypass: false };
}

function calcExtraEntries(member, drop) {
    let total = 1;
    const details = [];
    const guildId = drop?.guildId || member?.guild?.id;
    const conf = guildId ? guildDropConf(guildId) : {};
    const savedModel = drop?.sorteioModelId
        ? (conf.sorteioModels || []).find(model => String(model?.id) === String(drop.sorteioModelId))
        : null;
    const modelConfig = drop?.sorteioModelConfig || savedModel || null;
    const usesModelConfig = Boolean(drop?.useSorteioModelConfig || drop?.sorteioModelId);
    const configuredEntries = usesModelConfig
        ? (Array.isArray(modelConfig?.extraEntries) ? modelConfig.extraEntries : (Array.isArray(drop?.extraEntries) ? drop.extraEntries : []))
        : (Array.isArray(drop?.extraEntries) ? drop.extraEntries : (conf.extraEntries || []));
    for (const rule of configuredEntries) {
        const roleId = String(rule.roleId || rule.value || '');
        const n = Math.max(0, Math.floor(Number(rule.entries ?? rule.amount ?? 0) || 0));
        if (!roleId || !n) continue;
        if (member.roles.cache.has(roleId)) {
            total += n;
            details.push(`${rule.label || rule.name || 'VIP'} +${n}`);
        }
    }
    // Modelos novos usam exclusivamente as entradas extras salvas no próprio modelo.
    // Não somar VIPs da loja nem regras antigas do drop nesse caso.
    if (!drop?.useSorteioModelConfig) {
        for (const v of guildShopVips(guildId)) {
            const roleId = String(v.roleId || '');
            const n = Math.max(0, Math.floor(Number(v.dropEntries || v.entries || 0) || 0));
            if (!roleId || !n) continue;
            if (member.roles.cache.has(roleId)) {
                if (details.some((d) => d.startsWith((v.name || 'VIP') + ' +'))) continue;
                total += n;
                details.push(`${v.name || 'VIP'} +${n}`);
            }
        }
        for (const rule of drop?.extraRules || []) {
            if (rule.type === 'role' && member.roles.cache.has(String(rule.value))) {
                const n = Number(rule.entries || 1);
                total += n;
                details.push(`cargo +${n}`);
            } else if (rule.type === 'level') {
                const level = xp.get(member.id).level || 0;
                if (level >= Number(rule.value || 0)) {
                    const n = Number(rule.entries || 1);
                    total += n;
                    details.push(`nível +${n}`);
                }
            }
        }
    }
    return { total: Math.max(1, total), details };
}

function formatDropPanelInfo(guild, guildId, extraEntriesOverride, requirementsOverride, useSorteioModelConfig = false, sorteioModelId = null, sorteioModelConfig = null) {
    const conf = guildDropConf(guildId);
    const savedModel = sorteioModelId
        ? (conf.sorteioModels || []).find(model => String(model?.id) === String(sorteioModelId))
        : null;
    const modelConfig = savedModel || sorteioModelConfig || null;
    const req = getRequirements(guildId, useSorteioModelConfig
        ? { guildId, sorteioModelId, useSorteioModelConfig: true, sorteioModelConfig: modelConfig, requirements: requirementsOverride || {} }
        : (requirementsOverride ? { guildId, requirements: requirementsOverride } : null));
    const vipLines = [];
    const configuredEntries = useSorteioModelConfig
        ? (Array.isArray(modelConfig?.extraEntries) ? modelConfig.extraEntries : (Array.isArray(extraEntriesOverride) ? extraEntriesOverride : []))
        : (Array.isArray(extraEntriesOverride) ? extraEntriesOverride : (conf.extraEntries || []));
    for (const rule of configuredEntries) {
        const n = Math.max(0, Math.floor(Number(rule.entries ?? 0) || 0));
        if (!rule.roleId || !n) continue;
        const role = guild?.roles?.cache?.get(String(rule.roleId));
        const name = rule.label || rule.name || role?.name || 'VIP';
        vipLines.push(`• ${role ? `${role}` : name} → **+${n}** entrada(s)`);
    }
    if (!useSorteioModelConfig) {
        for (const v of guildShopVips(guildId)) {
            const n = Math.max(0, Math.floor(Number(v.dropEntries || v.entries || 0) || 0));
            if (!v.roleId || !n) continue;
            if (vipLines.some((l) => l.includes(String(v.roleId)))) continue;
            const role = guild?.roles?.cache?.get(String(v.roleId));
            vipLines.push(`• ${role ? `${role}` : v.name || 'VIP'} → **+${n}** entrada(s)`);
        }
    }
    const blocked = [];
    for (const rid of req.blockedRoleIds || []) {
        const role = guild?.roles?.cache?.get(String(rid));
        blocked.push(role ? `${role}` : String(rid));
    }
    const bypass = [];
    for (const rid of req.bypassRoleIds || []) {
        const role = guild?.roles?.cache?.get(String(rid));
        bypass.push(role ? `${role}` : String(rid));
    }
    return { vipLines, blocked, bypass };
}

function joinDrop(dropId, userId, tag, entries) {
    const data = all();
    const drop = data[dropId];
    if (!drop || drop.ended) return null;
    if (!drop.participants) drop.participants = {};
    drop.participants[userId] = {
        tag,
        entries: Math.max(1, Math.floor(entries || 1)),
        joinedAt: Date.now()
    };
    save(data);
    return drop;
}

function leaveDrop(dropId, userId) {
    const data = all();
    const drop = data[dropId];
    if (!drop || drop.ended) return null;
    if (!drop.participants?.[userId]) return false;
    delete drop.participants[userId];
    save(data);
    return drop;
}

function participantCount(drop) {
    return Object.keys(drop?.participants || {}).length;
}

function totalTickets(drop) {
    return Object.values(drop?.participants || {}).reduce((a, p) => a + (p.entries || 1), 0);
}

function pickWinners(drop, excludeIds = []) {
    const exclude = new Set(excludeIds || []);
    const pool = [];
    for (const [uid, p] of Object.entries(drop.participants || {})) {
        const n = Math.max(1, p.entries || 1);
        for (let i = 0; i < n; i++) pool.push({ id: uid, tag: p.tag });
    }
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const winners = [];
    const seen = new Set();
    for (const pass of [true, false]) {
        for (const p of pool) {
            if (seen.has(p.id)) continue;
            if (pass && exclude.has(p.id) && Object.keys(drop.participants).length > (drop.winners || 1))
                continue;
            seen.add(p.id);
            winners.push(p);
            if (winners.length >= (drop.winners || 1)) return winners;
        }
    }
    return winners;
}

module.exports = {
    parseDuration,
    formatDuration,
    parsePrize,
    parseReqFlags,
    createDrop,
    getDrop,
    findByRerollId,
    findByMessageId,
    updateDrop,
    removeDrop,
    listActive,
    cleanupOld,
    payPrize,
    checkRequirements,
    calcExtraEntries,
    joinDrop,
    leaveDrop,
    participantCount,
    totalTickets,
    pickWinners,
    getRequirements,
    formatDropPanelInfo,
    guildDropConf,
    all,
    save
};
