const {
    PermissionFlagsBits,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    SlashCommandBuilder,
    MessageFlags
} = require('discord.js');
const drops = require('../utils/drops');
const { getSettings, getPrefix } = require('../utils/settings');
const daily = require('../utils/daily');
const { schedule } = require('../systems/drops');

const LIST_PAGE = 10;

// Evita publicar duas vezes se o evento de mensagem for processado por listeners duplicados.
const processedPrefixDropMessages = new Map();
const PREFIX_DROP_DEDUPE_TTL = 2 * 60 * 1000;

/** Participar + Sair na mesma linha; Participantes ao lado */
function joinRow(dropId, count = 0) {
    const n = Math.max(0, Number(count) || 0);
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('drop:join:' + dropId)
            .setLabel(('Participar (' + n + ')').slice(0, 80))
            .setStyle(ButtonStyle.Success)
            .setEmoji('✅'),
        new ButtonBuilder()
            .setCustomId('drop:leave:' + dropId)
            .setLabel('Sair')
            .setStyle(ButtonStyle.Danger)
            .setEmoji('🚪'),
        new ButtonBuilder()
            .setCustomId('drop:list:' + dropId + ':0')
            .setLabel('Participantes')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('👥')
    );
}

function listNav(dropId, page, totalPages) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('drop:list:' + dropId + ':' + Math.max(0, page - 1))
            .setLabel('Voltar')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page <= 0),
        new ButtonBuilder()
            .setCustomId('drop:listnoop')
            .setLabel(page + 1 + '/' + totalPages)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(true),
        new ButtonBuilder()
            .setCustomId('drop:list:' + dropId + ':' + (page + 1))
            .setLabel('Próximo')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page >= totalPages - 1)
    );
}

function buildListPayload(drop, page) {
    const entries = Object.entries(drop.participants || {});
    const totalPages = Math.max(1, Math.ceil(entries.length / LIST_PAGE));
    const p = Math.min(Math.max(0, page), totalPages - 1);
    const slice = entries.slice(p * LIST_PAGE, p * LIST_PAGE + LIST_PAGE);

    if (!entries.length) {
        return {
            content: 'Ninguém participando ainda.',
            components: [],
            flags: MessageFlags.Ephemeral
        };
    }

    const lines = slice.map(function (pair, i) {
        const id = pair[0];
        const part = pair[1];
        const tickets = part && part.entries ? part.entries : 1;
        return (
            p * LIST_PAGE +
            i +
            1 +
            '. <@' +
            id +
            '> · ' +
            tickets +
            ' entrada(s)'
        );
    });

    return {
        content: '**Participantes** (' + entries.length + ')\n\n' + lines.join('\n'),
        components: [listNav(drop.id, p, totalPages)],
        flags: MessageFlags.Ephemeral
    };
}

function replaceTemplate(text, values) {
    // Substitui {variaveis} no título, descrição e rodapé do modelo.
    // A regex precisa de uma única barra invertida para reconhecer chaves literais.
    return String(text || '').replace(/\{(\w+)\}/g, (match, key) =>
        Object.prototype.hasOwnProperty.call(values, key) && values[key] != null
            ? String(values[key])
            : match
    );
}

function getActiveTemplate(conf) {
    const templates = Array.isArray(conf?.templates) ? conf.templates : [];
    return templates.find((t) => t.id === conf.templateId) || templates[0] || null;
}

function buildEmbed(drop, guild, authorTag) {
    const endsUnix = Math.floor((drop.endsAt || Date.now()) / 1000);
    const total = drops.participantCount(drop);
    const req = drops.getRequirements(guild.id, drop);
    const reqLines = [];
    if (req.minLevel > 0) reqLines.push('• Nível mínimo: **' + req.minLevel + '**');
    if (req.minMessagesDay > 0) reqLines.push('• Mensagens hoje: **' + req.minMessagesDay + '**');
    if (drop.requireDaily) reqLines.push('• Daily resgatado: **obrigatório**');
    if (req.minMessagesWeek > 0) reqLines.push('• Mensagens na semana: **' + req.minMessagesWeek + '**');
    if (req.minMessagesMonth > 0) reqLines.push('• Mensagens no mês: **' + req.minMessagesMonth + '**');
    if (req.minInvites > 0) reqLines.push('• Convites: **' + req.minInvites + '**');
    if (req.minFlocos > 0) reqLines.push('• Flocos: **' + req.minFlocos + '**');
    if (req.minCristais > 0) reqLines.push('• Cristais: **' + req.minCristais + '**');
    if (req.requiredRoleIds?.length) {
        const names = req.requiredRoleIds.map((id) => guild.roles.cache.get(id)).filter(Boolean).map((r) => String(r));
        if (names.length) reqLines.push('• Cargo exigido: ' + names.join(', '));
    }

    if (drop.centralRequirementsText) reqLines.push('• ' + String(drop.centralRequirementsText).slice(0, 900));

    const panelInfo = drops.formatDropPanelInfo(guild, guild.id, drop.extraEntries, drop.requirements, Boolean(drop.useSorteioModelConfig || drop.sorteioModelId), drop.sorteioModelId, drop.sorteioModelConfig);
    const vipBlock = panelInfo.vipLines.length ? '\n**Entradas extras**\n' + panelInfo.vipLines.join('\n') : '';
    const blockedBlock = panelInfo.blocked.length ? '\n**Não pode participar**\n' + panelInfo.blocked.map((b) => '• ' + b).join('\n') : '';
    const bypassBlock = (panelInfo.bypass || []).length ? '\n**Ignora requisitos**\n' + panelInfo.bypass.map((b) => '• ' + b).join('\n') : '';

    const conf = getSettings(guild.id).drops || {};
    const hasNewModel = Boolean(drop.sorteioModelId || drop.sorteioModelName);
    // Modelos novos têm identidade própria. O template legado do painel só
    // deve ser aplicado aos drops que não usam o sistema novo de modelos.
    const template = hasNewModel ? null : getActiveTemplate(conf);
    const values = {
        prize: drop.prize?.label || '—',
        winners_count: drop.winners || 1,
        ends: '<t:' + endsUnix + ':R> (<t:' + endsUnix + ':f>)',
        host: authorTag || 'staff',
        participants: total
    };
    const modelTitle = hasNewModel
        ? '🎉 ' + String(drop.sorteioModelName || 'Sorteio').slice(0, 240)
        : replaceTemplate(template?.title || '🎁 DROP EM ANDAMENTO', values);
    const modelDetails = hasNewModel
        ? [
            '**Prêmio:** ' + (drop.prize?.label || '—'),
            '**Ganhadores:** ' + (drop.winners || 1),
            '**Encerramento:** <t:' + endsUnix + ':R>',
            '**Participantes:** ' + total
        ].join('\n')
        : replaceTemplate(template?.description || '', values);

    const embed = new EmbedBuilder()
        .setColor(template?.color || conf.embedColor || '#8B5CF6')
        .setTitle(modelTitle)
        .setDescription([
            hasNewModel ? (drop.sorteioModelDescription || '') : '',
            modelDetails,
            reqLines.length ? '\n**Requisitos**\n' + reqLines.join('\n') : '',
            vipBlock,
            bypassBlock,
            blockedBlock
        ].filter(Boolean).join('\n\n').slice(0, 4096))
        .setFooter({ text: replaceTemplate(template?.footer || 'Por {host} · {participants} participante(s)', values) })
        .setTimestamp(drop.endsAt);

    return embed;
}

async function refreshDropMessage(interaction, drop) {
    const guild = interaction.guild;
    let authorTag = drop.createdByTag || 'staff';
    if (!drop.createdByTag && drop.createdBy) {
        const u = await interaction.client.users.fetch(drop.createdBy).catch(() => null);
        if (u) authorTag = u.tag;
    }
    const embed = buildEmbed(drop, guild, authorTag);
    const count = drops.participantCount(drop);
    await interaction.message
        .edit({ embeds: [embed], components: [joinRow(drop.id, count)] })
        .catch(() => {});
}

/** Máximo de drops criados num único comando */
const MAX_BATCH = 10;

/**
 * Aceita vários drops de uma vez:
 *   O.drop 5m 1 1000 eter | 10m 2 Nitro
 *   O.drop 3x 5m 1 1000 eter
 * Não altera requisitos/cargos do painel.
 */
function parseDropSpecs(args) {
    const raw = (args || []).map((a) => String(a)).join(' ').trim();
    if (!raw) return { ok: false, error: 'usage', specs: [] };

    const parts = raw.split(/\s*[|;]\s*/).map((p) => p.trim()).filter(Boolean);
    const specs = [];

    for (const part of parts) {
        let count = 1;
        let rest = part;
        const mx = part.match(/^(\d{1,2})\s*[xX×]\s+(.+)$/);
        if (mx) {
            count = Math.min(MAX_BATCH, Math.max(1, parseInt(mx[1], 10) || 1));
            rest = mx[2].trim();
        }

        const tokens = rest.split(/\s+/).filter(Boolean);
        if (tokens.length < 3) {
            return { ok: false, error: 'usage', specs: [] };
        }

        const tempo = tokens[0];
        const winners = Math.max(1, Math.min(20, parseInt(tokens[1], 10) || 0));
        const premio = tokens.slice(2).join(' ').trim();
        if (!winners || !premio) {
            return { ok: false, error: 'winners', specs: [] };
        }

        for (let i = 0; i < count; i++) {
            if (specs.length >= MAX_BATCH) break;
            specs.push({ tempo: tempo, winners: winners, premio: premio });
        }
        if (specs.length >= MAX_BATCH) break;
    }

    if (!specs.length) return { ok: false, error: 'usage', specs: [] };
    return { ok: true, specs: specs };
}

module.exports = {
    name: 'drop',
    aliases: ['sorteio', 'giveaway'],
    description: 'Cria um drop/sorteio',
    usage: '<tempo> <ganhadores> <prêmio>',
    data: new SlashCommandBuilder()
        .setName('drop')
        .setDescription('Cria um drop')
        .addStringOption((o) =>
            o.setName('tempo').setDescription('Duração (ex: 30s, 5m, 1h, 1d)').setRequired(true)
        )
        .addIntegerOption((o) =>
            o
                .setName('ganhadores')
                .setDescription('Quantidade de ganhadores')
                .setRequired(true)
                .setMinValue(1)
                .setMaxValue(20)
        )
        .addStringOption((o) =>
            o.setName('premio').setDescription('O que será sorteado (ex: 10000 eter | Nitro)').setRequired(true)
        )
        .addStringOption((o) =>
            o.setName('modelo').setDescription('Modelo do painel; vazio usa o modelo padrão').setRequired(false).setAutocomplete(true)
        )
        .addRoleOption((o) =>
            o.setName('cargo_extra').setDescription('Cargo que receberá entradas extras').setRequired(false)
        )
        .addRoleOption((o) =>
            o.setName('cargo_ignora_requisitos').setDescription('Cargo que poderá ignorar os requisitos').setRequired(false)
        )
        .addRoleOption((o) =>
            o.setName('cargo_bloqueado').setDescription('Cargo impedido de participar deste drop').setRequired(false)
        )
        .addIntegerOption((o) =>
            o.setName('entradas_extra').setDescription('Entradas extras para o cargo (padrão: 1)').setRequired(false).setMinValue(1).setMaxValue(100)
        )
        .addIntegerOption((o) =>
            o.setName('req_level').setDescription('Nível mínimo para participar').setRequired(false).setMinValue(1).setMaxValue(500)
        )
        .addIntegerOption((o) =>
            o.setName('req_mensagens').setDescription('Mensagens mínimas enviadas hoje').setRequired(false).setMinValue(1).setMaxValue(100000)
        )
        .addIntegerOption((o) =>
            o.setName('req_convites').setDescription('Quantidade mínima de convites válidos no servidor').setRequired(false).setMinValue(1).setMaxValue(10000)
        )
        .addBooleanOption((o) =>
            o.setName('req_daily').setDescription('Exigir resgate do /daily de hoje').setRequired(false)
        )
        .addIntegerOption((o) =>
            o.setName('quantidade').setDescription('Quantos drops iguais criar neste chat (1–10)').setRequired(false).setMinValue(1).setMaxValue(10)
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    async autocomplete(interaction) {
        const conf = (getSettings(interaction.guildId) || {}).drops || {};
        const models = Array.isArray(conf.sorteioModels) ? conf.sorteioModels : [];
        const focused = String(interaction.options.getFocused() || '').toLocaleLowerCase('pt-BR');
        const choices = models
            .filter(model => model && model.id && String(model.name || '').toLocaleLowerCase('pt-BR').includes(focused))
            .slice(0, 25)
            .map(model => ({
                name: (model.isDefault ? '★ ' : '') + String(model.name || 'Modelo').slice(0, 90),
                value: String(model.id).slice(0, 100)
            }));
        return interaction.respond(choices).catch(() => {});
    },

    async execute(message, args) {
        // A mesma mensagem do Discord só pode gerar um drop, mesmo que
        // messageCreate seja disparado mais de uma vez por listeners duplicados.
        const messageId = String(message?.id || '');
        if (messageId) {
            const now = Date.now();
            for (const [id, at] of processedPrefixDropMessages) {
                if (now - at > PREFIX_DROP_DEDUPE_TTL) processedPrefixDropMessages.delete(id);
            }
            if (processedPrefixDropMessages.has(messageId)) return null;
            processedPrefixDropMessages.set(messageId, now);
            while (processedPrefixDropMessages.size > 5000) {
                processedPrefixDropMessages.delete(processedPrefixDropMessages.keys().next().value);
            }
        }

        if (!message.member || !message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
            return message.reply('❌ Precisa de **Gerenciar Servidor**.');
        }
        const prefix = message.guild?.id ? getPrefix(message.guild.id) : 'O.';
        const parsed = parseDropSpecs(args);

        if (!parsed.ok) {
            return message.reply(
                'Uso: `' +
                    prefix +
                    'drop <tempo> <ganhadores> <prêmio>`\n' +
                    'Vários de uma vez: `' +
                    prefix +
                    'drop 5m 1 1000 eter | 10m 2 Nitro`\n' +
                    'Repetir: `' +
                    prefix +
                    'drop 3x 5m 1 1000 eter` (máx. ' +
                    MAX_BATCH +
                    ')'
            );
        }

        let created = 0;
        for (const spec of parsed.specs) {
            await createDropMsg(message, {
                premio: spec.premio,
                tempo: spec.tempo,
                winners: spec.winners,
                isSlash: false,
                silent: true
            });
            created++;
        }

        if (created > 1) {
            return message.reply('✅ **' + created + '** drops publicados neste chat.');
        }
        return null;
    },

    async executeSlash(i) {
        if (!i.memberPermissions || !i.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
            return i.reply({
                content: '❌ Precisa de **Gerenciar Servidor**.',
                flags: MessageFlags.Ephemeral
            });
        }
        await i.deferReply({ flags: MessageFlags.Ephemeral });

        const tempo = i.options.getString('tempo', true);
        const winners = Math.max(1, Math.min(20, i.options.getInteger('ganhadores', true) || 1));
        const premio = i.options.getString('premio', true);
        const qtd = Math.min(MAX_BATCH, Math.max(1, i.options.getInteger('quantidade') || 1));
        const opts = {
            tempo, winners, premio, isSlash: true, silent: true,
            modelId: i.options.getString('modelo') || null,
            extraRoleId: i.options.getRole('cargo_extra')?.id || null,
            extraRoleEntries: i.options.getInteger('entradas_extra') || 1,
            bypassRoleId: i.options.getRole('cargo_ignora_requisitos')?.id || null,
            blockedRoleId: i.options.getRole('cargo_bloqueado')?.id || null,
            minLevel: i.options.getInteger('req_level') || 0,
            minMessagesDay: i.options.getInteger('req_mensagens') || 0,
            minInvites: i.options.getInteger('req_convites') || 0,
            requireDaily: i.options.getBoolean('req_daily') === true
        };

        let created = 0;
        let lastErr = null;
        for (let n = 0; n < qtd; n++) {
            try {
                const d = await createDropMsg(i, opts);
                if (d) created++;
            } catch (e) {
                lastErr = e;
                console.error('[drop slash]', e?.message || e);
                break;
            }
        }

        if (!created) {
            const hint =
                lastErr?.code === 50013
                    ? '❌ Sem permissão para enviar no canal. Dê **Ver canal**, **Enviar mensagens** e **Inserir links** ao bot.'
                    : '❌ Não foi possível publicar o drop. Verifique permissões do bot neste canal.';
            return i.editReply({ content: hint }).catch(() => {});
        }

        return i
            .editReply({
                content:
                    created > 1
                        ? '✅ **' + created + '** drops publicados neste chat.'
                        : '✅ Drop publicado.'
            })
            .catch(() => {});
    },

    async createFromCentral(ctx, opts) {
        return createDropMsg(ctx, { ...opts, isSlash: false, silent: true });
    },

    async handleComponent(interaction) {
        if (!String(interaction.customId || '').startsWith('drop:')) return;

        const parts = interaction.customId.split(':');
        const action = parts[1];
        const dropId = parts[2];

        if (action === 'listnoop') {
            return interaction.deferUpdate().catch(() => {});
        }

        if (action === 'list') {
            const page = parseInt(parts[3], 10) || 0;
            const drop = drops.getDrop(dropId);
            if (!drop) {
                return interaction.reply({
                    content: 'Drop não encontrado.',
                    flags: MessageFlags.Ephemeral
                });
            }
            return interaction.reply(buildListPayload(drop, page));
        }

        const drop = drops.getDrop(dropId);
        if (!drop || drop.ended) {
            return interaction.reply({
                content: 'Esse drop já encerrou ou não existe.',
                flags: MessageFlags.Ephemeral
            });
        }

        if (action === 'leave') {
            if (!drop.participants || !drop.participants[interaction.user.id]) {
                return interaction.reply({
                    content: 'Você não está nesse drop.',
                    flags: MessageFlags.Ephemeral
                });
            }
            drops.leaveDrop(dropId, interaction.user.id);
            const updated = drops.getDrop(dropId);
            await refreshDropMessage(interaction, updated);
            return interaction.reply({
                content: 'Você saiu do drop.',
                flags: MessageFlags.Ephemeral
            });
        }

        if (action === 'join') {
            if (drop.participants && drop.participants[interaction.user.id]) {
                return interaction.reply({
                    content: 'Você já está no drop. Use **Sair** se quiser sair.',
                    flags: MessageFlags.Ephemeral
                });
            }

            const member = interaction.member;
            if (drop.requireDaily && !daily.status(interaction.user.id, interaction.guild?.id).claimed) {
                return interaction.reply({
                    content: '🎁 Você precisa resgatar o **/daily** de hoje antes de participar deste sorteio.',
                    flags: MessageFlags.Ephemeral
                });
            }
            const check = drops.canJoin
                ? drops.canJoin(member, drop)
                : drops.checkRequirements
                  ? drops.checkRequirements(member, drop)
                  : { ok: true };
            if (!check.ok) {
                return interaction.reply({
                    content: (check.fails && check.fails[0]) || check.error || 'Você não pode participar.',
                    flags: MessageFlags.Ephemeral
                });
            }

            const extra = drops.calcExtraEntries(member, drop);
            drops.joinDrop(
                dropId,
                interaction.user.id,
                interaction.user.tag,
                extra.total
            );
            const updated = drops.getDrop(dropId);
            await refreshDropMessage(interaction, updated);

            const detail =
                extra.details && extra.details.length > 0
                    ? '\nBônus: ' + extra.details.join(', ')
                    : '';
            return interaction.reply({
                content:
                    'Você entrou no drop com **' + extra.total + '** entrada(s).' + detail,
                flags: MessageFlags.Ephemeral
            });
        }

        return interaction
            .reply({ content: 'Ação desconhecida.', flags: MessageFlags.Ephemeral })
            .catch(() => {});
    }
};

async function createDropMsg(ctx, opts) {
    try {
        const premio = opts.premio;
        const tempo = opts.tempo;
        const winners = opts.winners;
        const isSlash = opts.isSlash;
        const guild = ctx.guild;
        if (!guild) {
            const msg = '❌ Use este comando em um servidor.';
            if (isSlash) await ctx.editReply({ content: msg }).catch(() => {});
            else if (ctx.reply) await ctx.reply(msg).catch(() => {});
            return null;
        }

        const conf = (getSettings(guild.id) || {}).drops || {};
        const sorteioModels = Array.isArray(conf.sorteioModels) ? conf.sorteioModels : [];
        const defaultSorteioModel = sorteioModels.find(model => model && model.isDefault === true) || null;
        // Sem modelo informado: prioriza o padrão; se nenhum estiver marcado,
        // usa o modelo mais recente salvo (a lista é organizada do mais novo ao mais antigo).
        const fallbackSorteioModel = defaultSorteioModel || sorteioModels[0] || null;
        const selectedSorteioModel = opts.modelId
            ? sorteioModels.find(model => model && String(model.id) === String(opts.modelId)) || null
            : fallbackSorteioModel;
        if (opts.modelId && !selectedSorteioModel) {
            const msg = '❌ O modelo selecionado não existe mais. Escolha outro modelo.';
            if (opts.isSlash) await ctx.editReply({ content: msg }).catch(() => {});
            else if (ctx.reply) await ctx.reply(msg).catch(() => {});
            return null;
        }
        const modelEntries = selectedSorteioModel
            ? (Array.isArray(selectedSorteioModel.extraEntries) ? selectedSorteioModel.extraEntries : [])
            : (Array.isArray(conf.extraEntries) ? conf.extraEntries : []);
        const manualEntries = opts.extraRoleId ? [{ roleId: opts.extraRoleId, entries: Math.max(1, Math.min(100, Number(opts.extraRoleEntries) || 1)), label: 'Cargo extra' }] : [];
        const effectiveExtraEntries = [...modelEntries, ...manualEntries];
        const baseBypassRoles = selectedSorteioModel
            ? (Array.isArray(selectedSorteioModel.bypassRoleIds) ? selectedSorteioModel.bypassRoleIds : [])
            : (Array.isArray(conf.requirements?.bypassRoleIds) ? conf.requirements.bypassRoleIds : []);
        const baseBlockedRoles = selectedSorteioModel
            ? (Array.isArray(selectedSorteioModel.blockedRoleIds) ? selectedSorteioModel.blockedRoleIds : [])
            : (Array.isArray(conf.requirements?.blockedRoleIds) ? conf.requirements.blockedRoleIds : []);
        const requirements = {
            ...(conf.requirements || {}),
            bypassRoleIds: [...new Set([...baseBypassRoles, ...(opts.bypassRoleId ? [opts.bypassRoleId] : [])].map(String))],
            blockedRoleIds: [...new Set([...baseBlockedRoles, ...(opts.blockedRoleId ? [opts.blockedRoleId] : [])].map(String))],
            ...(opts.minLevel ? { minLevel: opts.minLevel } : {}),
            ...(opts.minMessagesDay ? { minMessagesDay: opts.minMessagesDay } : {}),
            ...(opts.minInvites ? { minInvites: opts.minInvites } : {}),
            ...(opts.accountAgeDays ? { accountAgeDays: opts.accountAgeDays } : {}),
            ...(Array.isArray(opts.requiredRoleIds) && opts.requiredRoleIds.length ? { requiredRoleIds: opts.requiredRoleIds.map(String) } : {})
        };
        if (conf.enabled === false) {
            const msg = '❌ Drops desativados no painel.';
            if (isSlash) await ctx.editReply({ content: msg }).catch(() => {});
            else if (ctx.reply) await ctx.reply(msg).catch(() => {});
            return null;
        }

        const prize = drops.parsePrize(premio);
        const duration = drops.parseDuration(tempo);
        const endsAt = Date.now() + duration;
        const author = ctx.user || ctx.author;

        const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
        const need = [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.EmbedLinks
        ];

        function canSend(ch) {
            if (!ch || !ch.isTextBased?.()) return false;
            if (!me) return false;
            try {
                const perms = ch.permissionsFor(me);
                if (!perms) return false;
                return need.every((p) => perms.has(p));
            } catch (_) {
                return false;
            }
        }

        // Candidatos: canal definido pela Central → canal configurado no painel → canal da interação
        const candidates = [];
        if (opts.channelId) {
            const selected = guild.channels.cache.get(String(opts.channelId)) || (await guild.channels.fetch(String(opts.channelId)).catch(() => null));
            if (selected) candidates.push(selected);
        }
        if (conf.channelId && String(conf.channelId) !== String(opts.channelId || '')) {
            const ch =
                guild.channels.cache.get(conf.channelId) ||
                (await guild.channels.fetch(conf.channelId).catch(() => null));
            if (ch) candidates.push(ch);
        }
        if (ctx.channel) candidates.push(ctx.channel);

        let channel = candidates.find((c) => canSend(c)) || null;

        // Último recurso: followUp ephemeral não publica no chat — avisa
        if (!channel) {
            const msg =
                '❌ Sem permissão para **enviar mensagens** no canal do drop.\n' +
                'No Discord: **Configurações do canal → Permissões → cargo do Aeternus** → ative:\n' +
                '• Ver canal\n• Enviar mensagens\n• Inserir links\n' +
                (conf.channelId
                    ? '\n_Também confira o canal configurado no painel de drops._'
                    : '');
            if (isSlash) await ctx.editReply({ content: msg }).catch(() => {});
            else if (ctx.reply) await ctx.reply({ content: msg }).catch(() => {});
            return null;
        }

        const embed = buildEmbed(
            {
                prize: prize,
                winners: winners,
                endsAt: endsAt,
                participants: {},
                requirements,
                requireDaily: opts.requireDaily === true,
                // O embed inicial precisa receber o mesmo retrato do modelo
                // que será salvo no drop; sem isso ele caía nas entradas globais antigas.
                extraEntries: effectiveExtraEntries,
                useSorteioModelConfig: Boolean(selectedSorteioModel),
                sorteioModelId: selectedSorteioModel?.id || null,
                sorteioModelName: selectedSorteioModel?.name || null,
                sorteioModelDescription: selectedSorteioModel?.description || null,
                sorteioModelConfig: selectedSorteioModel ? {
                    extraEntries: modelEntries,
                    bypassRoleIds: selectedSorteioModel.bypassRoleIds || [],
                    blockedRoleIds: selectedSorteioModel.blockedRoleIds || []
                } : null,
                guildId: guild.id,
                templateId: conf.templateId || 'default',
                centralRequirementsText: opts.centralRequirementsText || ''
            },
            guild,
            author.tag
        );

        let msg;
        try {
            msg = await channel.send({
                content: opts.announceContent || undefined,
                allowedMentions: opts.allowedMentions || { parse: [] },
                embeds: [embed],
                components: [joinRow('pending', 0)]
            });
        } catch (e) {
            console.error('[drop send]', e?.code, e?.message);
            const msgErr =
                '❌ Falha ao publicar (código ' +
                (e?.code || '?') +
                '). Dê ao bot **Ver canal**, **Enviar mensagens** e **Inserir links** neste canal.';
            if (isSlash) await ctx.editReply({ content: msgErr }).catch(() => {});
            else if (ctx.reply) await ctx.reply({ content: msgErr }).catch(() => {});
            return null;
        }

        const drop = drops.createDrop({
            id: msg.id,
            guildId: guild.id,
            channelId: channel.id,
            messageId: msg.id,
            prize: prize,
            winners: winners,
            endsAt: endsAt,
            ended: false,
            participants: {},
            createdBy: author.id,
            createdByTag: author.tag,
            requirements,
            centralRequirementsText: opts.centralRequirementsText || '',
            requireDaily: opts.requireDaily === true,
            extraEntries: effectiveExtraEntries,
            // Impede que regras antigas do painel/loja sejam reaplicadas neste drop.
            useSorteioModelConfig: Boolean(selectedSorteioModel),
            sorteioModelId: selectedSorteioModel?.id || null,
            sorteioModelName: selectedSorteioModel?.name || null,
            sorteioModelDescription: selectedSorteioModel?.description || null,
            sorteioModelConfig: selectedSorteioModel ? {
                prize: selectedSorteioModel.prize || null,
                winners: selectedSorteioModel.winners || null,
                durationLabel: selectedSorteioModel.durationLabel || null,
                extraEntries: modelEntries,
                bypassRoleIds: selectedSorteioModel.bypassRoleIds || [],
                blockedRoleIds: selectedSorteioModel.blockedRoleIds || []
            } : null,
            templateId: selectedSorteioModel ? null : (conf.templateId || 'default'),
            template: selectedSorteioModel ? null : (getActiveTemplate(conf) || null),
            winnerMessage: conf.winnerMessage || '',
            winnerTitle: conf.winnerTitle || '',
            winnerResultColor: conf.winnerResultColor || conf.embedColor || '#8B5CF6',
            winnerImage: conf.winnerImage || '',
            winnerBanner: conf.winnerBanner || '',
            winnerMention: conf.winnerMention !== false,
            winnerDm: conf.winnerDm !== false,
            resultSeparate: conf.resultSeparate !== false,
            rerollEnabled: conf.rerollEnabled !== false,
            maxRerolls: Number(conf.maxRerolls) || 0,
            deliveryFailureMessage: conf.deliveryFailureMessage || '',
            rerollCount: 0,
            embedColor: conf.embedColor || '#8B5CF6'
        });

        await msg.edit({ components: [joinRow(drop.id, 0)] }).catch(() => {});
        schedule(ctx.client, drop);

        if (opts.silent) {
            if (isSlash && !opts.skipAck) {
                /* ack no executeSlash */
            }
            return drop;
        }

        if (isSlash) {
            const where = channel.id !== ctx.channel?.id ? ' em ' + channel.toString() : '';
            await ctx.editReply({ content: '✅ Drop publicado' + where + '.' }).catch(() => {});
        }
        return drop;
    } catch (e) {
        console.error('[createDropMsg] Falha ao criar drop:', e?.stack || e);
        try {
            if (opts.isSlash) {
                await ctx.editReply({
                    content: '❌ Erro ao criar drop. Verifique permissões do bot no canal.'
                }).catch(() => {});
            }
        } catch (_) {}
        return null;
    }
}

