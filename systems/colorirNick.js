const { PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const store = require('../utils/store');

const STATE_KEY = 'nickColors.json';

// Compatibilidade com painéis antigos: eles salvaram o número exibido no embed
// como emoji, embora a reação real adicionada à mensagem seja o emoji colorido.
const LEGACY_COLOR_EMOJI = {
    'Vermelho': '🔴', 'Laranja': '🟠', 'Amarelo': '🟡', 'Verde': '🟢',
    'Azul': '🔵', 'Roxo': '🟣', 'Rosa': '🩷', 'Ciano': '🩵',
    'Marrom': '🟤', 'Cinza': '⚪', 'Vermelho escuro': '🔻', 'Dourado': '⭐',
    'Verde-água': '🔹', 'Azul-marinho': '🔷', 'Lavanda': '💜',
    'Coral': '🧡', 'Menta': '💚', 'Prata': '🔘', 'Violeta': '💟',
    'Turquesa': '🩵'
};

function reactionMatchesColor(color, reactionName) {
    return color.emoji === reactionName ||
        color.colorEmoji === reactionName ||
        LEGACY_COLOR_EMOJI[color.name] === reactionName;
}

function getState() {
    const value = store.load(STATE_KEY, {});
    return value && typeof value === 'object' ? value : {};
}

async function resolveReaction(reaction) {
    if (reaction.partial) {
        try { await reaction.fetch(); } catch (_) { return null; }
    }
    if (reaction.message?.partial) {
        try { await reaction.message.fetch(); } catch (_) { return null; }
    }
    return reaction;
}

async function handleAdd(reaction, user) {
    if (!user || user.bot) return;
    const resolved = await resolveReaction(reaction);
    if (!resolved?.message?.guild) return;

    const guild = resolved.message.guild;
    const state = getState();
    const guildState = state[guild.id];
    if (!guildState) return;

    const panel = (guildState.panels || []).find((item) => item.messageId === resolved.message.id);
    if (!panel) return;
    const choice = (panel.colors || []).find((item) => reactionMatchesColor(item, resolved.emoji.name));
    if (!choice) {
        console.info(`[colorirNick] Reação ignorada: emoji ${resolved.emoji.name} não corresponde a uma cor do painel ${resolved.message.id}.`);
        return;
    }

    const member = await guild.members.fetch(user.id).catch(() => null);
    if (!member || member.user.bot) return;
    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
    if (!me?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
        console.warn('[colorirNick] Não posso atribuir cores: falta a permissão Gerenciar cargos.');
        return;
    }

    const current = guildState.selections?.[user.id];
    if (current?.roleId === choice.roleId && member.roles.cache.has(choice.roleId)) return;

    try {
        // Busca o cargo atualizado no Discord, pois ele pode ter sido recriado no boot.
        const role = guild.roles.cache.get(choice.roleId) || await guild.roles.fetch(choice.roleId).catch(() => null);
        if (!role) throw new Error('cargo não encontrado; recrie o painel com /colorir-nick');
        if (role.managed || role.position >= me.roles.highest.position) {
            throw new Error('cargo fora da hierarquia gerenciável; mova o cargo do Aeternus acima dos cargos de cor');
        }

        // Primeiro atribui a nova cor. Só remove a antiga depois que a atribuição funciona.
        await member.roles.add(role, 'Aeternus • escolha da cor do nick');

        guildState.selections = guildState.selections || {};
        guildState.selections[user.id] = {
            roleId: role.id,
            messageId: resolved.message.id,
            channelId: resolved.message.channelId,
            emoji: resolved.emoji.name
        };
        state[guild.id] = guildState;
        store.save(STATE_KEY, state);

        if (current?.roleId && current.roleId !== role.id && member.roles.cache.has(current.roleId)) {
            await member.roles.remove(current.roleId, 'Aeternus • troca da cor do nick').catch((error) => {
                console.warn('[colorirNick] A nova cor foi atribuída, mas não consegui remover a anterior:', error.message);
            });
        }

        // Retira a reação anterior depois de salvar a nova seleção. Assim,
        // o evento de remoção antigo não apaga a cor recém-escolhida.
        if (current?.messageId && current?.emoji) {
            const oldChannel = await guild.channels.fetch(current.channelId).catch(() => null);
            const oldMessage = oldChannel?.isTextBased()
                ? await oldChannel.messages.fetch(current.messageId).catch(() => null)
                : null;
            const oldReaction = oldMessage?.reactions?.cache?.find((item) => item.emoji.name === current.emoji);
            if (oldReaction) await oldReaction.users.remove(user.id).catch(() => {});
        }
    } catch (error) {
        console.warn('[colorirNick] Falha ao aplicar cor:', error.code || '', error.message);
        await resolved.users.remove(user.id).catch(() => {});
    }
}

async function handleRemove(reaction, user) {
    if (!user || user.bot) return;
    const resolved = await resolveReaction(reaction);
    if (!resolved?.message?.guild) return;
    const guild = resolved.message.guild;
    const state = getState();
    const guildState = state[guild.id];
    if (!guildState) return;

    const panel = (guildState.panels || []).find((item) => item.messageId === resolved.message.id);
    if (!panel) return;
    const choice = (panel.colors || []).find((item) => item.emoji === resolved.emoji.name);
    if (!choice) return;

    const current = guildState.selections?.[user.id];
    // Uma reação antiga pode ser removida automaticamente durante a troca.
    // Só remover o cargo se esta ainda for a seleção ativa do membro.
    if (!current || current.messageId !== resolved.message.id || current.emoji !== resolved.emoji.name) return;

    const member = await guild.members.fetch(user.id).catch(() => null);
    if (member?.roles?.cache?.has(current.roleId)) {
        await member.roles.remove(current.roleId, 'Aeternus • remoção da reação de cor').catch(() => {});
    }
    delete guildState.selections[user.id];
    state[guild.id] = guildState;
    store.save(STATE_KEY, state);
}

async function rebuildRolesOnStartup(_client) {
    // Desativado por tempo indeterminado: não recria, edita ou remove cargos existentes.
    return;
}

async function deleteCreatedColorRoles(client) {
    const state = getState();
    let deleted = 0;
    let skipped = 0;

    for (const [guildId, guildState] of Object.entries(state)) {
        const roleIds = new Set();
        for (const panel of (Array.isArray(guildState?.panels) ? guildState.panels : [])) {
            for (const color of (Array.isArray(panel?.colors) ? panel.colors : [])) {
                if (color?.roleId) roleIds.add(String(color.roleId));
            }
        }
        for (const selection of Object.values(guildState?.selections || {})) {
            if (selection?.roleId) roleIds.add(String(selection.roleId));
        }
        if (!roleIds.size) continue;

        const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
        if (!guild) {
            console.warn('[colorirNick] Servidor ' + guildId + ' indisponível; cargos registrados não foram removidos.');
            skipped += roleIds.size;
            continue;
        }

        const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
        if (!me?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
            console.warn('[colorirNick] Sem Gerenciar cargos no servidor ' + guildId + '; cargos registrados preservados.');
            skipped += roleIds.size;
            continue;
        }

        const removedIds = new Set();
        for (const roleId of roleIds) {
            const role = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null);
            if (!role) {
                removedIds.add(roleId);
                continue;
            }
            if (role.managed || role.position >= me.roles.highest.position) {
                console.warn('[colorirNick] Cargo ' + roleId + ' não removido: gerenciado ou acima da hierarquia do bot.');
                skipped++;
                continue;
            }
            try {
                await role.delete('Aeternus • remoção dos cargos do sistema Colorir Nick desativado');
                removedIds.add(roleId);
                deleted++;
            } catch (error) {
                console.warn('[colorirNick] Falha ao excluir o cargo ' + roleId + ': ' + error.message);
                skipped++;
            }
        }

        if (removedIds.size) {
            guildState.selections = Object.fromEntries(
                Object.entries(guildState.selections || {}).filter(([, selection]) => !removedIds.has(String(selection?.roleId)))
            );
            for (const panel of (Array.isArray(guildState.panels) ? guildState.panels : [])) {
                panel.colors = (panel.colors || []).filter(color => !removedIds.has(String(color?.roleId)));
            }
            state[guildId] = guildState;
            store.save(STATE_KEY, state);
        }
    }

    console.log('[colorirNick] Limpeza concluída: ' + deleted + ' cargo(s) excluído(s); ' + skipped + ' não removido(s).');
}

// Sistema Colorir Nick desativado: não registra eventos de reação nem atribui cargos.
function setup(_client) {
    return;
}

function destroy(_client) {
    return;
}

module.exports = { setup, destroy, rebuildRolesOnStartup, deleteCreatedColorRoles };
