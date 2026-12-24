const { AuditLogEvent, PermissionFlagsBits } = require('discord.js');
const store = require('../utils/store');

const JOIN_WINDOW = 10000;
const RAID_LIMIT = 7;
const SPAM_WINDOW = 8000;
const SPAM_LIMIT = 5;
const FLOOD_WINDOW = 5000;
const FLOOD_LIMIT = 8;
const ALT_AGE = 7 * 24 * 60 * 60 * 1000;

const joins = new Map();
const messages = new Map();
const actions = new Map();
const phishingPatterns = [
    /discord(?:app)?\.gift/i,
    /free[-_.]?nitro/i,
    /nitro[-_.]?gift/i,
    /steamcommuni[t1]y/i,
    /discord[-_.]?nitro/i
];

function enabled(guildId, key) {
    const all = store.load('security.json', {});
    return Boolean(all && all[guildId] && Array.isArray(all[guildId].enabled) && all[guildId].enabled.includes(key));
}

function canSend(channel, me) {
    if (!channel || !channel.isTextBased || !channel.isTextBased() || !channel.send) return false;
    const perms = channel.permissionsFor ? channel.permissionsFor(me) : null;
    return !perms || (perms.has(PermissionFlagsBits.ViewChannel) && perms.has(PermissionFlagsBits.SendMessages));
}

async function alert(guild, text) {
    if (!enabled(guild.id, 'emergencyAlerts')) return;
    try {
        const me = guild.members.me || await guild.members.fetchMe();
        const channel = guild.systemChannel || guild.channels.cache.find((c) => canSend(c, me));
        if (canSend(channel, me)) {
            await channel.send({
                embeds: [{
                    color: 0xed8a19,
                    title: '🛡️ AETERNUS • ALERTA DE SEGURANÇA',
                    description: text,
                    timestamp: new Date().toISOString()
                }],
                allowedMentions: { parse: [] }
            });
        }
    } catch (error) {
        console.warn('[security] Não foi possível enviar alerta:', error.message);
    }
}

function pushWindow(map, key, now, windowMs) {
    const values = (map.get(key) || []).filter((time) => now - time <= windowMs);
    values.push(now);
    map.set(key, values);
    return values.length;
}

function isStaff(member) {
    return Boolean(member.permissions && (
        member.permissions.has(PermissionFlagsBits.ManageMessages) ||
        member.permissions.has(PermissionFlagsBits.ManageGuild) ||
        member.permissions.has(PermissionFlagsBits.Administrator)
    ));
}

async function handleMemberAdd(member) {
    const guild = member.guild;
    const now = Date.now();

    if (enabled(guild.id, 'antiRaid')) {
        const count = pushWindow(joins, guild.id, now, JOIN_WINDOW);
        if (count === RAID_LIMIT) {
            await alert(guild, 'Possível raid: ' + count + ' entradas em ' + (JOIN_WINDOW / 1000) + ' segundos. Nenhum membro foi punido automaticamente.');
        }
    }

    const age = now - member.user.createdTimestamp;
    if (member.user.bot && enabled(guild.id, 'antiBot')) {
        await alert(guild, 'Um bot entrou no servidor: <@' + member.id + '> (' + member.id + '). Confira se foi autorizado pela administração.');
    }
    if (age < ALT_AGE && (enabled(guild.id, 'antiAlt') || enabled(guild.id, 'suspiciousAccounts'))) {
        await alert(guild, 'Conta recente entrou: <@' + member.id + '>. Conta criada há menos de 7 dias; isso é apenas um indicador, não prova de conta alternativa.');
    }
}

async function handleMessage(message) {
    if (!message.guild || !message.author || message.author.bot || !message.member || isStaff(message.member)) return;
    const now = Date.now();
    const key = message.guild.id + ':' + message.author.id;

    if (enabled(message.guild.id, 'antiSpam')) {
        const normalized = String(message.content || '').trim().toLowerCase();
        if (normalized) {
            const spamKey = key + ':repeat';
            const history = (messages.get(spamKey) || []).filter((item) => now - item.time <= SPAM_WINDOW);
            history.push({ time: now, content: normalized });
            messages.set(spamKey, history);
            const repeated = history.filter((item) => item.content === normalized).length;
            if (repeated >= SPAM_LIMIT) {
                await message.delete().catch(() => {});
                await message.member.timeout(30000, 'Anti-Spam Aeternus: mensagens repetidas').catch(() => {});
                await alert(message.guild, 'Anti-Spam acionado para <@' + message.author.id + '>. Mensagens repetidas detectadas; timeout de 30 segundos tentado.');
                messages.delete(spamKey);
                return;
            }
        }
    }

    if (enabled(message.guild.id, 'antiFlood')) {
        const count = pushWindow(messages, key + ':flood', now, FLOOD_WINDOW);
        if (count >= FLOOD_LIMIT) {
            await message.delete().catch(() => {});
            await message.member.timeout(30000, 'Anti-Flood Aeternus: excesso de mensagens').catch(() => {});
            await alert(message.guild, 'Anti-Flood acionado para <@' + message.author.id + '>. Excesso de mensagens detectado; timeout de 30 segundos tentado.');
            messages.delete(key + ':flood');
            return;
        }
    }

    const content = String(message.content || '');
    if (enabled(message.guild.id, 'antiLinks') && /discord(?:\.gg|\.com\/invite)\/[a-z0-9-]+/i.test(content)) {
        await message.delete().catch(() => {});
        await alert(message.guild, 'Convite de outro servidor removido de <@' + message.author.id + '>.');
        return;
    }
    if (enabled(message.guild.id, 'antiPhishing') && /https?:\/\/\S+/i.test(content) && phishingPatterns.some((pattern) => pattern.test(content))) {
        await message.delete().catch(() => {});
        await alert(message.guild, 'Possível link de phishing removido de <@' + message.author.id + '>. A equipe deve revisar o caso.');
    }
}

const destructiveActions = new Set([
    AuditLogEvent.ChannelDelete, AuditLogEvent.RoleDelete, AuditLogEvent.MemberBanAdd,
    AuditLogEvent.WebhookCreate, AuditLogEvent.WebhookUpdate, AuditLogEvent.WebhookDelete,
    AuditLogEvent.ChannelCreate, AuditLogEvent.RoleCreate
]);

async function handleAudit(entry, guild) {
    const action = entry.action;
    const executorId = entry.executorId || (entry.executor && entry.executor.id);
    if (!executorId) return;

    const roleAction = [AuditLogEvent.RoleCreate, AuditLogEvent.RoleUpdate, AuditLogEvent.RoleDelete].includes(action);
    const channelAction = [AuditLogEvent.ChannelCreate, AuditLogEvent.ChannelUpdate, AuditLogEvent.ChannelDelete].includes(action);
    const webhookAction = [AuditLogEvent.WebhookCreate, AuditLogEvent.WebhookUpdate, AuditLogEvent.WebhookDelete].includes(action);
    const nukeAction = destructiveActions.has(action);

    const roleProtection = roleAction && enabled(guild.id, 'protectRoles');
    const channelProtection = channelAction && enabled(guild.id, 'protectChannels');
    const webhookProtection = webhookAction && enabled(guild.id, 'protectWebhooks');
    const nukeProtection = nukeAction && enabled(guild.id, 'antiNuke');
    if (!roleProtection && !channelProtection && !webhookProtection && !nukeProtection) return;
    if (!roleAction && !channelAction && !webhookAction && !nukeAction) return;

    const label = roleAction ? 'cargos' : channelAction ? 'canais' : webhookAction ? 'webhooks' : 'ações administrativas';
    const key = guild.id + ':' + executorId;
    const count = pushWindow(actions, key, Date.now(), 10000);
    if (count === 1) {
        await alert(guild, 'Ação administrativa registrada: **' + label + '** por <@' + executorId + '>. Evento: ' + action + '.');
    }
    if (enabled(guild.id, 'antiNuke') && count === 4) {
        await alert(guild, '🚨 Possível ataque Anti-Nuke: <@' + executorId + '> realizou ' + count + ' ações administrativas em 10 segundos. Nenhuma punição automática foi aplicada; verifique o Registro de auditoria.');
    }
}

module.exports = {
    setup(client) {
        client.on('guildMemberAdd', handleMemberAdd);
        client.on('messageCreate', handleMessage);
        client.on('guildAuditLogEntryCreate', handleAudit);
        console.log('[security] Monitoramento pronto; regras seguem a configuração por servidor.');
    },
    destroy(client) {
        client.off('guildMemberAdd', handleMemberAdd);
        client.off('messageCreate', handleMessage);
        client.off('guildAuditLogEntryCreate', handleAudit);
        joins.clear();
        messages.clear();
        actions.clear();
    }
};
