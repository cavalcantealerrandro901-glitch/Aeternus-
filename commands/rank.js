const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    AttachmentBuilder
} = require('discord.js');
const eter = require('../utils/eter');
const rankCard = require('../utils/rankCard');

const PAGE_SIZE = 5;
const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');

function parseMode(args) {
    const value = String(args?.[0] || '').toLowerCase();
    return ['local', 'servidor', 'server'].includes(value) ? 'local' : 'global';
}

function buildList(mode, guild) {
    const data = eter.all() || {};
    let entries = Object.entries(data).map(([id, value]) => ({
        id: String(id),
        value: Math.max(0, Number(value) || 0)
    }));
    if (mode === 'local' && guild) {
        const members = new Set(guild.members.cache.keys());
        entries = entries.filter(entry => members.has(entry.id));
    }
    return entries.sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));
}

function navRow(mode, page, totalPages) {
    const maxPage = Math.max(0, totalPages - 1);
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('rank:prev:' + mode + ':' + page)
            .setLabel('Anterior').setEmoji('⬅️').setStyle(ButtonStyle.Secondary).setDisabled(page <= 0),
        new ButtonBuilder().setCustomId('rank:me:' + mode + ':' + page)
            .setLabel('Meu rank').setEmoji('👤').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('rank:next:' + mode + ':' + page)
            .setLabel('Próximo').setEmoji('➡️').setStyle(ButtonStyle.Secondary).setDisabled(page >= maxPage)
    );
}

function textEmbed(mode, rows, page, totalPages, total) {
    const lines = rows.length ? rows.map(row =>
        '**#' + row.rank + ' · ' + row.name + '**\n└ ✨ Éter: **' + fmt(row.value) + '**'
    ) : ['_Ainda não há registros neste ranking._'];
    return new EmbedBuilder().setColor(mode === 'local' ? 0xa78bfa : 0xc9a227)
        .setTitle(mode === 'local' ? 'AETERNUS · RANK DE ÉTER DO SERVIDOR' : 'AETERNUS · RANK GLOBAL DE ÉTER')
        .setDescription(lines.join('\n\n'))
        .addFields(
            { name: 'Página', value: (page + 1) + '/' + totalPages, inline: true },
            { name: 'Participantes', value: fmt(total), inline: true }
        )
        .setFooter({ text: 'Acumule éter para subir no ranking.' });
}

async function sendRank(ctx, mode = 'global', page = 0) {
    const guild = ctx.guild;
    if (mode === 'local' && !guild) {
        return { content: '❌ O ranking local só funciona dentro de um servidor.', ephemeral: true };
    }
    const list = buildList(mode, guild);
    const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    const currentPage = Math.min(Math.max(0, page), totalPages - 1);
    const start = currentPage * PAGE_SIZE;
    const slice = list.slice(start, start + PAGE_SIZE);
    const rows = await Promise.all(slice.map(async (entry, index) => {
        const user = ctx.client.users.cache.get(entry.id) ||
            await ctx.client.users.fetch(entry.id).catch(() => null);
        return {
            id: entry.id,
            name: user ? (user.globalName || user.username) : ('Usuário ' + entry.id.slice(-4)),
            avatarURL: user ? user.displayAvatarURL({ extension: 'png', size: 128 }) : null,
            rank: start + index + 1,
            value: entry.value
        };
    }));
    try {
        const card = await rankCard.render({
            title: mode === 'local' ? 'AETERNUS · RANK DE ÉTER DO SERVIDOR' : 'AETERNUS · RANK GLOBAL DE ÉTER',
            subtitle: 'Ranking de éter',
            rows,
            economy: true,
            page: currentPage + 1,
            totalPages,
            tip: 'Acumule éter para subir no ranking!'
        });
        if (card?.buffer && /\.png$/i.test(card.name || '')) {
            const filename = 'aeternus-rank.png';
            return {
                files: [new AttachmentBuilder(card.buffer, { name: filename })],
                embeds: [new EmbedBuilder().setColor(0xa78bfa).setImage('attachment://' + filename)],
                components: [navRow(mode, currentPage, totalPages)]
            };
        }
    } catch (error) {
        console.warn('[rank] Falha ao gerar imagem; usando embed:', error?.message || error);
    }
    return {
        embeds: [textEmbed(mode, rows, currentPage, totalPages, list.length)],
        components: [navRow(mode, currentPage, totalPages)]
    };
}

module.exports = {
    name: 'rank',
    aliases: ['top', 'leaderboard', 'lb', 'ranking'],
    description: 'Ranking global ou local de éter',
    async execute(message, args) {
        if (['ajuda', 'help', '?'].includes(String(args[0] || '').toLowerCase())) {
            return message.reply('Use `O.rank` para o ranking global ou `O.rank local` para o ranking do servidor.');
        }
        return message.reply(await sendRank(message, parseMode(args), 0));
    },
    async handleComponent(interaction) {
        if (!String(interaction.customId || '').startsWith('rank:')) return;
        const [, action, mode = 'global', rawPage] = interaction.customId.split(':');
        if (!['global', 'local'].includes(mode)) {
            return interaction.reply({ content: 'Modo de ranking inválido.', ephemeral: true });
        }
        let page = Math.max(0, parseInt(rawPage, 10) || 0);
        await interaction.deferUpdate();
        if (action === 'prev') page = Math.max(0, page - 1);
        else if (action === 'next') page += 1;
        else if (action === 'me') {
            const list = buildList(mode, interaction.guild);
            const mine = list.findIndex(entry => entry.id === interaction.user.id);
            if (mine < 0) {
                return interaction.followUp({ content: 'Você ainda não possui saldo no ranking.', ephemeral: true });
            }
            page = Math.floor(mine / PAGE_SIZE);
        } else return;
        return interaction.editReply(await sendRank(interaction, mode, page));
    }
};
