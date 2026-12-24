const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder,
    PermissionFlagsBits, SlashCommandBuilder, StringSelectMenuBuilder
} = require('discord.js');
const store = require('../utils/store');

const SYSTEMS = [
    { id: 'antiRaid', label: 'Anti-Raid', description: 'Detecta entradas em massa.' },
    { id: 'antiNuke', label: 'Anti-Nuke', description: 'Monitora ações destrutivas em massa.' },
    { id: 'antiBot', label: 'Anti-Bot', description: 'Alerta quando um bot entra no servidor.' },
    { id: 'antiSpam', label: 'Anti-Spam', description: 'Detecta mensagens repetidas.' },
    { id: 'antiFlood', label: 'Anti-Flood', description: 'Detecta excesso de mensagens.' },
    { id: 'antiPhishing', label: 'Anti-Phishing', description: 'Detecta padrões conhecidos de golpes.' },
    { id: 'antiLinks', label: 'Anti-Convites', description: 'Remove convites de servidores enviados por membros.' },
    { id: 'antiAlt', label: 'Anti-Alt', description: 'Sinaliza contas muito recentes.' },
    { id: 'protectRoles', label: 'Proteção de cargos', description: 'Monitora alterações e exclusões de cargos.' },
    { id: 'protectChannels', label: 'Proteção de canais', description: 'Monitora alterações e exclusões de canais.' },
    { id: 'protectWebhooks', label: 'Proteção de webhooks', description: 'Monitora criação e alteração de webhooks.' },
    { id: 'suspiciousAccounts', label: 'Contas suspeitas', description: 'Sinaliza contas com indicadores de risco.' },
    { id: 'emergencyAlerts', label: 'Alertas de emergência', description: 'Envia alertas de segurança para a equipe.' }
];

function getAll() { return store.load('security.json', {}); }
function getEnabled(guildId) {
    const config = getAll()[guildId];
    return Array.isArray(config && config.enabled) ? config.enabled : [];
}
function hasPermission(member) {
    const permissions = member && member.permissions;
    return Boolean(permissions && typeof permissions.has === 'function' &&
        (permissions.has(PermissionFlagsBits.ManageGuild) ||
         permissions.has(PermissionFlagsBits.Administrator)));
}

function makePanel(guildId, userId, selected) {
    const enabled = new Set(selected);
    const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setAuthor({ name: 'AETERNUS • CENTRAL DE SEGURANÇA' })
        .setTitle('🛡️ Configuração de proteção')
        .setDescription('Escolha os sistemas que deseja ativar neste servidor.\nVocê pode ativar todos, alguns ou nenhum. As alterações só serão aplicadas ao salvar.')
        .addFields(
            { name: 'Sistemas selecionados', value: enabled.size + ' de ' + SYSTEMS.length, inline: true },
            { name: 'Escopo', value: 'Somente este servidor', inline: true },
            { name: 'Importante', value: 'Marque Alertas de emergência para receber notificações. Anti-Raid, Anti-Nuke, Anti-Bot e Anti-Alt monitoram e alertam; não expulsam automaticamente. O bot precisa das permissões necessárias para cada ação.', inline: false }
        )
        .setFooter({ text: 'Aeternus Security • Configurações independentes por servidor' });

    const select = new StringSelectMenuBuilder()
        .setCustomId('seguranca:select:' + guildId + ':' + userId)
        .setPlaceholder('Selecione os sistemas de segurança')
        .setMinValues(0)
        .setMaxValues(SYSTEMS.length)
        .addOptions(SYSTEMS.map((item) => ({
            label: item.label,
            description: item.description,
            value: item.id,
            default: enabled.has(item.id)
        })));

    const buttons = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('seguranca:all:' + guildId + ':' + userId).setLabel('Ativar todos').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('seguranca:none:' + guildId + ':' + userId).setLabel('Desativar todos').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('seguranca:save:' + guildId + ':' + userId).setLabel('Salvar').setStyle(ButtonStyle.Primary)
    );

    return { embeds: [embed], components: [new ActionRowBuilder().addComponents(select), buttons] };
}

module.exports = {
    name: 'seguranca',
    aliases: ['segurança'],
    description: 'Configurar a proteção do servidor',
    rootSlash: true,
    data: new SlashCommandBuilder()
        .setName('seguranca')
        .setDescription('Abrir a central de segurança do servidor')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false),

    async execute(message) {
        if (!message.guild || !hasPermission(message.member)) {
            return message.reply('❌ Você precisa da permissão Gerenciar servidor para configurar a segurança.');
        }
        return message.reply(makePanel(message.guild.id, message.author.id, getEnabled(message.guild.id)));
    },

    async executeSlash(interaction) {
        if (!interaction.inGuild() || !hasPermission({ permissions: interaction.memberPermissions })) {
            return interaction.reply({ content: '❌ Você precisa da permissão Gerenciar servidor.', ephemeral: true });
        }
        return interaction.reply({
            ...makePanel(interaction.guildId, interaction.user.id, getEnabled(interaction.guildId)),
            ephemeral: true
        });
    },

    async handleComponent(interaction) {
        const parts = String(interaction.customId || '').split(':');
        const action = parts[1];
        const guildId = parts[2];
        const ownerId = parts[3];

        if (parts[0] !== 'seguranca' || guildId !== interaction.guildId) {
            return interaction.reply({ content: 'Este painel não pertence a este servidor.', ephemeral: true });
        }
        if (ownerId !== interaction.user.id || !hasPermission({ permissions: interaction.memberPermissions })) {
            return interaction.reply({ content: '❌ Somente quem abriu o painel e possui Gerenciar servidor pode alterá-lo.', ephemeral: true });
        }

        let selected = interaction.message.components && interaction.message.components[0] &&
            interaction.message.components[0].components && interaction.message.components[0].components[0] &&
            interaction.message.components[0].components[0].options
            ? interaction.message.components[0].components[0].options.filter((option) => option.default).map((option) => option.value)
            : getEnabled(guildId);

        if (action === 'select') {
            selected = interaction.values || [];
            return interaction.update(makePanel(guildId, ownerId, selected));
        }
        if (action === 'all') selected = SYSTEMS.map((item) => item.id);
        else if (action === 'none') selected = [];
        else if (action === 'save') {
            const all = getAll();
            all[guildId] = { enabled: selected, updatedAt: new Date().toISOString(), updatedBy: interaction.user.id };
            store.save('security.json', all);
            const names = SYSTEMS.filter((item) => selected.includes(item.id)).map((item) => '• ' + item.label);
            const embed = new EmbedBuilder()
                .setColor(0x22c55e)
                .setTitle('✅ Segurança atualizada')
                .setDescription(selected.length ? '**' + selected.length + ' sistema(s) ativado(s):**\n' + names.join('\n') : 'Todos os sistemas de segurança foram desativados neste servidor.')
                .setFooter({ text: 'Aeternus Security' })
                .setTimestamp();
            return interaction.update({ embeds: [embed], components: [] });
        }
        return interaction.update(makePanel(guildId, ownerId, selected));
    }
};
