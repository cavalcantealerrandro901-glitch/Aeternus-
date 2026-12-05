const {
    SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder,
    ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle
} = require('discord.js');
const { getSettings, setSettings } = require('../utils/settings');
const drafts = new Map();

function embed(d, guild, saved = false) {
    const roleLabel = (ids) => (ids || []).map(id => guild.roles.cache.get(id)).filter(Boolean).map(r => r.name).join(', ').slice(0, 700) || 'Nenhum';
    const extras = (d.extraEntries || []).map(x => {
        const role = guild.roles.cache.get(x.roleId);
        return role ? role.name + ' (+' + x.entries + ')' : null;
    }).filter(Boolean).join(', ').slice(0, 700) || 'Nenhuma';
    return new EmbedBuilder().setColor('#8B5CF6')
        .setTitle('🎉 ' + d.name)
        .setDescription('**Prêmio:** ' + d.prize +
            '\n**Ganhadores:** ' + d.winners +
            '\n**Duração:** ' + d.duration +
            '\n\n**Entradas extras:** ' + extras +
            '\n**Ignora requisitos:** ' + roleLabel(d.bypass) +
            '\n**Cargo ban sorteio:** ' + roleLabel(d.blocked))
        .setFooter({ text: saved ? 'Modelo salvo • Aeternus' : 'Prévia do modelo • Configure nos botões abaixo' })
        .setTimestamp(new Date(d.createdAt));
}
function buttons(key, disabled = false) {
    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('criar-modelo:prize:' + key).setLabel('Prêmio').setEmoji('🎁').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
            new ButtonBuilder().setCustomId('criar-modelo:winners:' + key).setLabel('Ganhadores').setEmoji('🏆').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
            new ButtonBuilder().setCustomId('criar-modelo:duration:' + key).setLabel('Duração').setEmoji('⏱️').setStyle(ButtonStyle.Secondary).setDisabled(disabled)
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('criar-modelo:extras:' + key).setLabel('Entradas extras').setEmoji('🎟️').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
            new ButtonBuilder().setCustomId('criar-modelo:bypass:' + key).setLabel('Ignora reqs').setEmoji('🛡️').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
            new ButtonBuilder().setCustomId('criar-modelo:blocked:' + key).setLabel('Cargo ban sorteio').setEmoji('🚫').setStyle(ButtonStyle.Secondary).setDisabled(disabled)
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('criar-modelo:save:' + key).setLabel('Salvar modelo').setEmoji('💾').setStyle(ButtonStyle.Success).setDisabled(disabled),
            new ButtonBuilder().setCustomId('criar-modelo:cancel:' + key).setLabel('Cancelar').setStyle(ButtonStyle.Danger).setDisabled(disabled)
        )
    ];
}
function modal(d, field) {
    const configs = {
        prize: ['Prêmio do sorteio', 'Ex.: Nitro por 1 mês', d.prize === 'Não definido' ? '' : d.prize],
        winners: ['Quantidade de ganhadores', 'Número entre 1 e 20', String(d.winners)],
        duration: ['Duração', 'Ex.: 30m, 2h, 1d ou 1w', d.duration === 'Não definida' ? '' : d.duration],
        extras: ['Cargos e entradas extras', 'ID:quantidade, ID:quantidade', d.extraText || ''],
        bypass: ['Cargos que ignoram requisitos', 'IDs separados por vírgula', (d.bypass || []).join(',')],
        blocked: ['Cargos impedidos de participar', 'IDs separados por vírgula', (d.blocked || []).join(',')]
    };
    const cfg = configs[field];
    const m = new ModalBuilder().setCustomId('criar-modelo:modal:' + field + ':' + d.key).setTitle('Editar • ' + cfg[0]);
    const input = new TextInputBuilder().setCustomId('value').setLabel(cfg[0]).setPlaceholder(cfg[1]).setStyle(TextInputStyle.Paragraph).setRequired(field === 'prize' || field === 'winners' || field === 'duration').setMaxLength(1000);
    if (cfg[2]) input.setValue(String(cfg[2]).slice(0, 1000));
    m.addComponents(new ActionRowBuilder().addComponents(input));
    return m;
}
function dashboardLinkRow(guildId) {
    const base = String(process.env.AETERNUS_DASHBOARD_URL || process.env.DASHBOARD_URL || 'https://aeternus-qsrc.onrender.com').replace(/\\/+$/, '');
    const url = base + '/admin/' + encodeURIComponent(guildId) + '?panel=criar-modelo-sorteios';
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setLabel('Abrir painel de sorteios')
            .setEmoji('🌐')
            .setStyle(ButtonStyle.Link)
            .setURL(url)
    );
}

function parseRoleIds(value, guild) {
    return [...new Set(String(value || '').split(/[\s,;]+/).map(x => x.replace(/[<@&>]/g, '')).filter(x => /^\d{15,22}$/.test(x) && guild.roles.cache.has(x)))].slice(0, 25);
}

module.exports = {
    name: 'criar-modelo',
    aliases: ['criarmodelo'],
    description: 'Cria um modelo reutilizável de sorteio',
    rootSlash: true,
    data: new SlashCommandBuilder().setName('criar')
        .setDescription('Ferramentas de criação do Aeternus')
        .addSubcommand(sub => sub.setName('modelo').setDescription('Criar um modelo reutilizável de sorteio')
            .addStringOption(o => o.setName('nome').setDescription('Nome para identificar o modelo').setRequired(false).setMaxLength(60)))
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    async executeSlash(i) {
        if (!i.inGuild() || !i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return i.reply({ content: 'Você precisa da permissão Gerenciar servidor.', ephemeral: true });
        }
        const key = i.id;
        const d = {
            key, owner: i.user.id, name: i.options.getString('nome') || 'Modelo de sorteio',
            prize: 'Não definido', winners: 1, duration: 'Não definida',
            durationMs: 0, extraEntries: [], extraText: '', bypass: [], blocked: [],
            createdAt: Date.now()
        };
        drafts.set(key, d);
        await i.reply({ embeds: [embed(d, i.guild)], components: [...buttons(key), dashboardLinkRow(i.guildId)] });
        d.message = await i.fetchReply();
        const expiry = setTimeout(() => drafts.delete(key), 1800000);
        if (expiry.unref) expiry.unref();
    },

    async handleComponent(i) {
        const parts = String(i.customId).split(':');
        const action = parts[1];
        const key = parts[2];
        const d = drafts.get(key);
        if (!d) return i.reply({ content: 'Esta edição expirou. Execute /criar-modelo novamente.', ephemeral: true });
        if (d.owner !== i.user.id) return i.reply({ content: 'Somente quem criou este modelo pode editá-lo.', ephemeral: true });
        if (action === 'save') {
            const current = getSettings(i.guildId).drops || {};
            const models = Array.isArray(current.sorteioModels) ? current.sorteioModels.slice(0, 99) : [];
            models.unshift({
                id: 'sorteio-' + Date.now().toString(36),
                name: d.name.slice(0, 60), prize: d.prize.slice(0, 200),
                winners: d.winners, durationLabel: d.duration,
                durationMs: d.durationMs, extraEntries: d.extraEntries,
                bypassRoleIds: d.bypass, blockedRoleIds: d.blocked,
                createdAt: new Date(d.createdAt).toISOString(), createdBy: i.user.id
            });
            setSettings(i.guildId, { drops: { sorteioModels: models } });
            drafts.delete(key);
            return i.update({ embeds: [embed(d, i.guild, true)], components: [...buttons(key, true), dashboardLinkRow(i.guildId)] });
        }
        if (action === 'cancel') {
            drafts.delete(key);
            return i.update({ content: 'Criação do modelo cancelada.', embeds: [], components: [] });
        }
        if (['prize', 'winners', 'duration', 'extras', 'bypass', 'blocked'].includes(action)) {
            return i.showModal(modal(d, action));
        }
    },

    async handleModal(i) {
        const parts = String(i.customId).split(':');
        const field = parts[2];
        const key = parts[3];
        const d = drafts.get(key);
        if (!d) return i.reply({ content: 'Esta edição expirou. Execute /criar-modelo novamente.', ephemeral: true });
        if (d.owner !== i.user.id) return i.reply({ content: 'Somente quem criou este modelo pode editá-lo.', ephemeral: true });
        const value = i.fields.getTextInputValue('value').trim();
        if (field === 'prize') {
            if (!value) return i.reply({ content: 'Informe o prêmio.', ephemeral: true });
            d.prize = value.slice(0, 200);
        } else if (field === 'winners') {
            const n = Number(value);
            if (!Number.isInteger(n) || n < 1 || n > 20) return i.reply({ content: 'Informe um número inteiro entre 1 e 20.', ephemeral: true });
            d.winners = n;
        } else if (field === 'duration') {
            const m = value.match(/^(\d+)\s*(s|seg|m|min|h|d|dia|dias|w|sem|semana|semanas)$/i);
            if (!m || Number(m[1]) < 1) return i.reply({ content: 'Duração inválida. Use 30m, 2h, 1d ou 1w.', ephemeral: true });
            const amount = Number(m[1]);
            const unit = m[2].toLowerCase();
            const factor = /^(s|seg)$/.test(unit) ? 1000 : /^(m|min)$/.test(unit) ? 60000 : unit === 'h' ? 3600000 : /^(d|dia|dias)$/.test(unit) ? 86400000 : 604800000;
            d.durationMs = amount * factor;
            d.duration = value;
        } else if (field === 'extras') {
            const items = value.split(',').map(x => x.trim()).filter(Boolean).map(x => {
                const match = x.match(/^(?:<@&)?(\d{15,22})>?\s*[:=]\s*(\d{1,3})$/);
                return match ? { roleId: match[1], entries: Math.max(1, Math.min(100, Number(match[2]))) } : null;
            }).filter(x => x && i.guild.roles.cache.has(x.roleId));
            if (items.length !== value.split(',').filter(Boolean).length) return i.reply({ content: 'Formato inválido. Use ID_DO_CARGO:ENTRADAS, por exemplo 123456789012345678:3.', ephemeral: true });
            d.extraEntries = items.slice(0, 30);
            d.extraText = value;
        } else if (field === 'bypass') {
            d.bypass = parseRoleIds(value, i.guild);
        } else if (field === 'blocked') {
            d.blocked = parseRoleIds(value, i.guild);
        }
        await i.deferReply({ ephemeral: true });
        await d.message.edit({ embeds: [embed(d, i.guild)], components: buttons(key) });
        return i.editReply({ content: 'Configuração atualizada no modelo.' });
    }
};
