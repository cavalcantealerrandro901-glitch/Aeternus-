async function safeUpdate(interaction, payload) {
    try {
        if (interaction.deferred || interaction.replied) {
            return await interaction.editReply(payload);
        }
        return await interaction.update(payload);
    } catch (e) {
        if (e && (e.code === 10062 || e.code === 40060)) return null;
        // Fallback: edita a mensagem do componente em vez de abrir nova
        try {
            if (interaction.message && typeof interaction.message.edit === 'function') {
                await interaction.message.edit(payload).catch(() => {});
                if (!interaction.replied && !interaction.deferred) {
                    await interaction.deferUpdate().catch(() => {});
                }
                return true;
            }
        } catch (_) {}
        return null;
    }
}
async function safeReply(interaction, payload) {
    try {
        const data = typeof payload === 'string' ? { content: payload, ephemeral: true } : { ephemeral: true, ...payload };
        if (interaction.deferred || interaction.replied) return await interaction.followUp(data);
        return await interaction.reply(data);
    } catch (e) {
        if (e && (e.code === 10062 || e.code === 40060)) return null;
        return null;
    }
}
const {
    EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
    ModalBuilder, TextInputBuilder, TextInputStyle,
    SlashCommandBuilder, MessageFlags
} = require('discord.js');
const player = require('../utils/player');
const drafts = new Map();
const photoWait = new Map();

function profileEmbed(user, profile, opts = {}) {
    if (!profile) {
        return new EmbedBuilder().setColor(0xef4444).setTitle('Sem perfil').setDescription('Crie com `O.j criar`.');
    }
    const photo = profile.photoUrl || user.displayAvatarURL({ size: 256 });
    const hasName = !!(profile.name && String(profile.name).trim());
    const displayName = hasName ? String(profile.name).trim() : null;
    let eterBal = 0, cristaisBal = 0;
    try { eterBal = require('../utils/eter').get(user.id) || 0; } catch (_) {}
    try { cristaisBal = require('../utils/cp').get(user.id) || 0; } catch (_) {}
    let guildLine = '_Sem guilda_';
    try {
        const g = require('../utils/guilds').findByMember(user.id);
        if (g) {
            const tag = g.tag ? '[' + g.tag + '] ' : '';
            guildLine = '**' + tag + (g.name || 'Guilda') + '** · Nv.' + (g.level || 1);
        }
    } catch (_) {}
    const emb = new EmbedBuilder()
        .setColor(0xa78bfa)
        .setTitle(displayName || 'Sem nome')
        .setThumbnail(photo)
        .setDescription([
            !hasName ? '_Use `O.j editar nome <nome>` para definir seu nome._' : null,
            '',
            '✨ **Éter** ' + Number(eterBal).toLocaleString('pt-BR') + ' · 💠 **cristais** ' + Number(cristaisBal).toLocaleString('pt-BR'),
            '',
            '🏰 **Guilda:** ' + guildLine
        ].filter((x) => x != null).join('\n'));
    emb.setFooter({ text: ['Aeternus • jogador • perfil', new Date().toLocaleDateString('pt-BR'), opts.guildName || null].filter(Boolean).join(' • ') });
    emb.setTimestamp();
    return emb;
}

function profilePayload(user, profile, opts = {}) {
    return { embeds: [profileEmbed(user, profile, opts)], components: [] };
}

async function beginCreate(interaction) {
    if (player.has(interaction.user.id)) {
        return interaction.reply({ content: 'Você já tem perfil. Use `O.j perfil`.', flags: MessageFlags.Ephemeral });
    }
    drafts.set(interaction.user.id, { step: 'name' });
    const modal = new ModalBuilder().setCustomId('j:name').setTitle('Nome do personagem');
    modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('nome').setLabel('Nome do aventureiro').setStyle(TextInputStyle.Short).setMinLength(2).setMaxLength(32).setRequired(true)
    ));
    await interaction.showModal(modal);
}

module.exports = {
    name: 'j',
    aliases: ['jogador', 'personagem', 'perfiljogador'],
    description: 'Perfil de jogador',
    category: 'rpg',
    profileEmbed,
    drafts,
    photoWait,
    data: new SlashCommandBuilder()
        .setName('j')
        .setDescription('Perfil do jogador')
        .addSubcommand((s) => s.setName('perfil').setDescription('Ver perfil'))
        .addSubcommand((s) => s.setName('criar').setDescription('Criar personagem'))
        .addSubcommand((s) => s.setName('deletar').setDescription('Apagar permanentemente o seu personagem')),

    async execute(message, args) {
        const sub = (args[0] || 'perfil').toLowerCase();
        if (sub === 'criar') {
            if (player.has(message.author.id)) return message.reply('Você já tem perfil.');
            if (typeof player.create === 'function') {
                player.create(message.author.id, { name: message.author.username });
                return message.reply('Personagem criado. Use `O.j perfil` para ver seu perfil.');
            }
            return message.reply('Sistema indisponível.');
        }
        if (sub === 'deletar' || sub === 'apagar' || sub === 'delete' || sub === 'resetar') {
            if (!player.get(message.author.id)) {
                return message.reply('Você não tem perfil para deletar.');
            }
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('j:deleteconfirm:' + message.author.id).setLabel('Sim, deletar perfil').setStyle(ButtonStyle.Danger).setEmoji('🗑️'),
                new ButtonBuilder().setCustomId('j:deletecancel:' + message.author.id).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
            );
            return message.reply({
                content: '⚠️ **Atenção:** isso apaga permanentemente seu personagem (inventário e itens).\nConfirma a exclusão?',
                components: [row]
            });
        }
        if (sub === 'perfil' && args[1] && ['deletar', 'apagar', 'delete', 'resetar'].includes(String(args[1]).toLowerCase())) {
            if (!player.get(message.author.id)) {
                return message.reply('Você não tem perfil para deletar.');
            }
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('j:deleteconfirm:' + message.author.id).setLabel('Sim, deletar perfil').setStyle(ButtonStyle.Danger).setEmoji('🗑️'),
                new ButtonBuilder().setCustomId('j:deletecancel:' + message.author.id).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
            );
            return message.reply({
                content: '⚠️ **Atenção:** isso apaga permanentemente seu personagem (inventário e itens).\nConfirma a exclusão?',
                components: [row]
            });
        }
        const target = message.mentions.users.first() || message.author;
        const profile = player.get(target.id);
        if (!profile) {
            if (target.id === message.author.id) return message.reply('Sem personagem. Use `O.j criar`.');
            return message.reply(String(target) + ' ainda não tem personagem.');
        }
        return message.reply(profilePayload(target, profile, { guildName: message.guild?.name }));
    },

    async executeSlash(interaction) {
        const sub = interaction.options.getSubcommand(false) || 'perfil';
        const reply = (p) => interaction.replied || interaction.deferred ? interaction.editReply(p) : interaction.reply(p);
        if (sub === 'criar') return beginCreate(interaction);
        if (sub === 'deletar') {
            if (!player.get(interaction.user.id)) {
                return reply({ content: 'Você não tem perfil para deletar.', ephemeral: true });
            }
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('j:deleteconfirm:' + interaction.user.id).setLabel('Sim, deletar perfil').setStyle(ButtonStyle.Danger).setEmoji('🗑️'),
                new ButtonBuilder().setCustomId('j:deletecancel:' + interaction.user.id).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
            );
            return reply({
                content: '⚠️ **Atenção:** isso apaga permanentemente seu personagem (inventário e itens).\nConfirma a exclusão?',
                components: [row],
                ephemeral: true
            });
        }
        const profile = player.get(interaction.user.id);
        if (!profile) return reply({ content: 'Sem personagem. Use `/j criar`.', ephemeral: true });
        return reply(profilePayload(interaction.user, profile, { guildName: interaction.guild?.name }));
    },

    async handleComponent(interaction) {
        const id = String(interaction.customId || '');
        if (id.startsWith('j:deleteconfirm:')) {
            const ownerId = id.split(':')[2];
            if (String(interaction.user.id) !== String(ownerId)) {
                return safeReply(interaction, { content: 'Só o dono do perfil pode confirmar.', flags: MessageFlags.Ephemeral });
            }
            let res = { ok: false, error: 'Indisponível.' };
            try {
                if (typeof player.remove === 'function') res = player.remove(ownerId);
                else {
                    const data = player.all();
                    if (!data[ownerId]) res = { ok: false, error: 'Perfil não encontrado.' };
                    else {
                        delete data[ownerId];
                        player.save(data);
                        res = { ok: true };
                    }
                }
            } catch (e) {
                res = { ok: false, error: e.message || 'Erro ao deletar.' };
            }
            if (!res.ok) {
                return safeUpdate(interaction, { content: '❌ ' + (res.error || 'Não foi possível deletar.'), components: [] });
            }
            return safeUpdate(interaction, {
                content: '🗑️ Perfil deletado com sucesso. Use `O.j criar` para começar de novo.',
                embeds: [],
                components: []
            });
        }
        if (id.startsWith('j:deletecancel:')) {
            const ownerId = id.split(':')[2];
            if (String(interaction.user.id) !== String(ownerId)) {
                return safeReply(interaction, { content: 'Só o dono pode cancelar.', flags: MessageFlags.Ephemeral });
            }
            return safeUpdate(interaction, { content: '✅ Exclusão cancelada. Seu perfil continua intacto.', embeds: [], components: [] });
        }
        if (id === 'j:start') return beginCreate(interaction);
    },

    async handleModal(interaction) {
        if (interaction.customId === 'j:name') {
            const nome = interaction.fields.getTextInputValue('nome').trim();
            if (nome.length < 2) {
                return interaction.reply({ content: 'Nome muito curto.', flags: MessageFlags.Ephemeral });
            }
            drafts.set(interaction.user.id, { step: 'done', name: nome });
            if (typeof player.create === 'function') {
                player.create(interaction.user.id, { name: nome });
            }
            return interaction.reply({
                content: 'Personagem **' + nome + '** criado! Use `O.j perfil` para ver seu perfil.',
                flags: MessageFlags.Ephemeral
            });
        }
    }
};
