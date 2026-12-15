const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder,
    ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags,
    PermissionFlagsBits
} = require('discord.js');
const store = require('../utils/store');

const GUILD_ID = '1506036761292177459';
const PANEL_CHANNEL_ID = '1582483891694866643';
const KEY = 'drop-central.json';
const MARKER = 'AETERNUS_DROP_CENTRAL_V1';

function read() {
    return store.load(KEY, { panelMessageId: null, config: {} });
}
function write(data) { store.save(KEY, data); }
function canManage(i) {
    return Boolean(i.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
}
function panelEmbed(data) {
    const c = data.config || {};
    return new EmbedBuilder()
        .setColor('#8B5CF6')
        .setTitle('✦ Central de Drops & Sorteios')
        .setDescription([
            'Configure e publique drops diretamente por esta central.',
            '',
            '**Configuração atual**',
            '• Canal: ' + (c.channelId ? '<#' + c.channelId + '>' : 'Não definido'),
            '• Prêmio: ' + (c.prize || 'Não definido'),
            '• Ganhadores: ' + (c.winners || '1'),
            '• Duração: ' + (c.duration || '5m'),
            '• Menção: ' + (c.mention || 'Nenhuma'),
            '• Requisitos: ' + (c.requirements || 'Nenhum'),
            '',
            '_Use os botões abaixo para configurar e publicar._'
        ].join('\n'))
        .setFooter({ text: MARKER + ' • Aeternus' })
        .setTimestamp();
}
function panelRows() {
    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('dropcentral:basic').setLabel('Configurar sorteio').setEmoji('⚙️').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId('dropcentral:req').setLabel('Requisitos').setEmoji('📋').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId('dropcentral:publish').setLabel('Publicar').setEmoji('🎉').setStyle(ButtonStyle.Success)
        )
    ];
}
async function refreshPanel(client, data) {
    const guild = await client.guilds.fetch(GUILD_ID).catch(() => null);
    if (!guild) throw new Error('Servidor da Central não encontrado.');
    const channel = await guild.channels.fetch(PANEL_CHANNEL_ID).catch(() => null);
    if (!channel?.isTextBased() || !channel.messages) throw new Error('Canal da Central inválido ou sem suporte a mensagens.');
    let msg = data.panelMessageId ? await channel.messages.fetch(data.panelMessageId).catch(() => null) : null;
    if (!msg) {
        const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
        msg = recent?.find(m => m.author?.id === client.user.id && m.embeds?.some(e => e.footer?.text?.includes(MARKER))) || null;
    }
    const payload = { embeds: [panelEmbed(data)], components: panelRows() };
    if (msg) await msg.edit(payload);
    else msg = await channel.send(payload);
    data.panelMessageId = msg.id;
    write(data);
    return msg;
}
function parseRequirements(raw) {
    const text = String(raw || '').trim();
    const req = { minLevel: 0, minMessagesDay: 0, minInvites: 0, accountAgeDays: 0, requiredRoleIds: [] };
    const level = text.match(/(?:nível|nivel|level)\s*[:=]\s*(\d+)/i);
    const messages = text.match(/(?:mensagens?)\s*[:=]\s*(\d+)/i);
    const invites = text.match(/(?:convites?)\s*[:=]\s*(\d+)/i);
    const age = text.match(/(?:idade\s+da\s+conta|conta)\s*[:=]\s*(\d+)/i);
    if (level) req.minLevel = Math.min(500, Number(level[1]));
    if (messages) req.minMessagesDay = Math.min(100000, Number(messages[1]));
    if (invites) req.minInvites = Math.min(10000, Number(invites[1]));
    if (age) req.accountAgeDays = Math.min(3650, Number(age[1]));
    req.requiredRoleIds = [...new Set([...text.matchAll(/<@&(\d{16,20})>/g)].map(m => m[1]))];
    req.requireDaily = /(?:daily|diário|diario)\s*[:=]\s*(?:sim|obrigat[oó]rio|true)/i.test(text);
    req.description = text;
    return req;
}
function parseMention(raw) {
    const v = String(raw || '').trim();
    if (!v || /^(nenhuma|nenhum|não|nao|none|off)$/i.test(v)) return { content: null, allowedMentions: { parse: [] }, label: 'Nenhuma' };
    if (/^@everyone$/i.test(v)) return { content: '@everyone', allowedMentions: { parse: ['everyone'] }, label: '@everyone' };
    if (/^@here$/i.test(v)) return { content: '@here', allowedMentions: { parse: ['everyone'] }, label: '@here' };
    const role = v.match(/^<@&(\d{16,20})>$/);
    if (role) return { content: '<@&' + role[1] + '>', allowedMentions: { roles: [role[1]], parse: [] }, label: '<@&' + role[1] + '>' };
    const user = v.match(/^<@!?(\d{16,20})>$/);
    if (user) return { content: '<@' + user[1] + '>', allowedMentions: { users: [user[1]], parse: [] }, label: '<@' + user[1] + '>' };
    return { content: null, allowedMentions: { parse: [] }, label: 'Nenhuma (menção inválida)' };
}
function makeModal(id, title, fields) {
    const modal = new ModalBuilder().setCustomId(id).setTitle(title);
    for (const f of fields) {
        const input = new TextInputBuilder()
            .setCustomId(f.id).setLabel(String(f.label || 'Campo').slice(0, 45)).setStyle(f.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
            .setRequired(Boolean(f.required)).setMaxLength(f.max || 4000);
        if (f.value) input.setValue(String(f.value).slice(0, f.max || 4000));
        if (f.placeholder) input.setPlaceholder(f.placeholder);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
    }
    return modal;
}
module.exports = {
    name: 'dropcentral',
    description: 'Central de Drops e Sorteios',
    async ensurePanel(client) {
        if (!client.isReady?.()) return;
        if (this._ensuring) return this._ensuring;
        this._ensuring = refreshPanel(client, read()).catch(e => console.error('[drop central]', e.message)).finally(() => { this._ensuring = null; });
        return this._ensuring;
    },
    async handleComponent(i, client) {
        if (!String(i.customId || '').startsWith('dropcentral:')) return;
        if (i.guildId !== GUILD_ID || i.channelId !== PANEL_CHANNEL_ID) {
            return i.reply({ content: 'Esta central só pode ser usada no servidor e canal configurados.', flags: MessageFlags.Ephemeral });
        }
        if (!canManage(i)) return i.reply({ content: 'Você precisa da permissão **Gerenciar Servidor**.', flags: MessageFlags.Ephemeral });
        const data = read();
        const action = i.customId.split(':')[1];
        if (action === 'basic') {
            return i.showModal(makeModal('dropcentral:savebasic', 'Configurar sorteio', [
                { id: 'channel', label: 'ID do canal de publicação', value: data.config.channelId, placeholder: 'Ex.: 123456789012345678', required: true, max: 20 },
                { id: 'prize', label: 'Prêmio', value: data.config.prize, placeholder: 'Ex.: 10000 Éter ou Nitro', required: true, max: 100 },
                { id: 'winners', label: 'Quantidade de ganhadores (1–20)', value: data.config.winners || '1', required: true, max: 2 },
                { id: 'duration', label: 'Duração (ex.: 30s, 5m, 2h, 1d)', value: data.config.duration || '5m', required: true, max: 20 },
                { id: 'mention', label: 'Menção (none/everyone/here/cargo)', value: data.config.mention || 'nenhuma', placeholder: 'nenhuma', required: false, max: 40 }
            ]));
        }
        if (action === 'req') {
            return i.showModal(makeModal('dropcentral:savereq', 'Requisitos de participação', [
                { id: 'requirements', label: 'Requisitos (vazio = nenhum)', value: data.config.requirements, paragraph: true, required: false, max: 1000, placeholder: 'Ex.: nível: 10; mensagens: 5; convites: 2; conta: 7; daily: sim; <@&ID_DO_CARGO>' }
            ]));
        }
        if (action === 'publish') {
            const c = data.config || {};
            if (!c.channelId || !c.prize) return i.reply({ content: 'Configure o canal e o prêmio antes de publicar.', flags: MessageFlags.Ephemeral });
            const channel = await i.guild.channels.fetch(c.channelId).catch(() => null);
            if (!channel?.isTextBased()) return i.reply({ content: 'O canal configurado não é válido ou não é de texto.', flags: MessageFlags.Ephemeral });
            const winners = Number(c.winners || 1);
            if (!Number.isInteger(winners) || winners < 1 || winners > 20) return i.reply({ content: 'A quantidade de ganhadores deve ficar entre 1 e 20.', flags: MessageFlags.Ephemeral });
            const mention = parseMention(c.mention);
            await i.deferReply({ flags: MessageFlags.Ephemeral });
            const dropCommand = client.commands.get('drop');
            if (!dropCommand?.createFromCentral) return i.editReply('O sistema de drops não está disponível.');
            const req = parseRequirements(c.requirements);
            const ctx = { guild: i.guild, channel, user: i.user, client };
            const created = await dropCommand.createFromCentral(ctx, {
                premio: c.prize, tempo: c.duration || '5m', winners, channelId: channel.id,
                centralRequirementsText: req.description,
                minLevel: req.minLevel, minMessagesDay: req.minMessagesDay, minInvites: req.minInvites, accountAgeDays: req.accountAgeDays,
                requireDaily: req.requireDaily,
                requiredRoleIds: req.requiredRoleIds,
                announceContent: mention.content,
                allowedMentions: mention.allowedMentions
            });
            if (!created) return i.editReply('Não foi possível publicar. Confira as permissões do bot no canal de destino.');
            return i.editReply('Drop publicado em <#' + channel.id + '>.');
        }
    },
    async handleModal(i, client) {
        if (!String(i.customId || '').startsWith('dropcentral:')) return;
        if (i.guildId !== GUILD_ID || i.channelId !== PANEL_CHANNEL_ID || !canManage(i)) {
            return i.reply({ content: 'Você não tem autorização para configurar esta central.', flags: MessageFlags.Ephemeral });
        }
        const data = read();
        if (i.customId === 'dropcentral:savebasic') {
            const channelId = i.fields.getTextInputValue('channel').trim();
            if (!/^\d{16,20}$/.test(channelId)) return i.reply({ content: 'Informe um ID de canal válido.', flags: MessageFlags.Ephemeral });
            const channel = await i.guild.channels.fetch(channelId).catch(() => null);
            if (!channel?.isTextBased()) return i.reply({ content: 'Não encontrei um canal de texto com esse ID neste servidor.', flags: MessageFlags.Ephemeral });
            const winners = Number(i.fields.getTextInputValue('winners'));
            if (!Number.isInteger(winners) || winners < 1 || winners > 20) return i.reply({ content: 'Use uma quantidade de ganhadores entre 1 e 20.', flags: MessageFlags.Ephemeral });
            const duration = i.fields.getTextInputValue('duration').trim();
            if (!/^\d+\s*(s|sec|m|min|h|hr|d)?$/i.test(duration)) return i.reply({ content: 'Duração inválida. Exemplos: 30s, 5m, 2h ou 1d.', flags: MessageFlags.Ephemeral });
            data.config = { ...data.config, channelId, prize: i.fields.getTextInputValue('prize').trim(), winners, duration, mention: i.fields.getTextInputValue('mention')?.trim() || 'nenhuma' };
            if (!data.config.prize) return i.reply({ content: 'Informe o prêmio.', flags: MessageFlags.Ephemeral });
        } else if (i.customId === 'dropcentral:savereq') {
            data.config = { ...data.config, requirements: i.fields.getTextInputValue('requirements').trim() };
        } else return;
        write(data);
        await i.reply({ content: 'Configuração atualizada.', flags: MessageFlags.Ephemeral });
        await refreshPanel(client, data).catch(e => console.error('[drop central refresh]', e.message));
    }
};
