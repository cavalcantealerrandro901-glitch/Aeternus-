const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder
} = require('discord.js');
const eter = require('../utils/eter');
const bank = require('../utils/bank');
const store = require('../utils/store');
const backup = require('../utils/backup');
const { Kv, isConnected } = require('../utils/mongo');

const CONFIRM_WINDOW_MS = 60_000;

async function getOwnerId(client) {
    const configured = String(process.env.AETERNUS_OWNER_ID || process.env.BOT_OWNER_ID || process.env.OWNER_ID || '').trim();
    if (/^\d{17,20}$/.test(configured)) return configured;

    try {
        const app = client.application?.owner ? client.application : await client.application?.fetch();
        const owner = app?.owner;
        if (owner?.id) return owner.id;
        if (owner?.ownerId) return owner.ownerId;
    } catch (error) {
        console.error('[resetar-saldos] Falha ao identificar proprietário:', error.message);
    }
    return null;
}

function validMap(value) {
    return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function confirmationRow(userId, createdAt) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('resetarsaldos:confirm:' + userId + ':' + createdAt)
            .setLabel('Confirmar reset')
            .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
            .setCustomId('resetarsaldos:cancel:' + userId + ':' + createdAt)
            .setLabel('Cancelar')
            .setStyle(ButtonStyle.Secondary)
    );
}

async function beginReset(source, client, isSlash) {
    const user = isSlash ? source.user : source.author;
    const ownerId = await getOwnerId(client);

    if (!ownerId || user.id !== ownerId) {
        const payload = { content: '❌ Apenas o proprietário da Aeternus pode executar este comando.' };
        return isSlash ? source.reply({ ...payload, ephemeral: true }) : source.reply(payload);
    }

    const payload = {
        content: [
            '⚠️ **RESET GERAL DE SALDOS — AETERNUS**',
            '',
            'Esta ação vai zerar o éter de **todos os usuários**:',
            '• Carteira (eter.json)',
            '• Banco (bank.json)',
            '',
            'Inventários, itens, transações, configurações, drops e demais dados serão preservados.',
            '',
            '**Um backup completo será criado antes da alteração.**',
            'A confirmação expira em 60 segundos.'
        ].join('\n'),
        components: [confirmationRow(user.id, Date.now())]
    };

    return isSlash ? source.reply({ ...payload, ephemeral: true }) : source.reply(payload);
}

async function performReset(interaction) {
    if (!isConnected() || !store.isHydrated()) {
        return interaction.followUp({ content: '❌ Reset cancelado: MongoDB offline ou dados ainda não carregados.', ephemeral: true });
    }

    // Sem backup confirmado no MongoDB, nenhum saldo será alterado.
    const backupResult = await backup.createBackup('pre-reset-economia');
    if (!backupResult?.ok || !backupResult.mongoId) {
        return interaction.followUp({
            content: '❌ Reset cancelado. Não foi possível confirmar o backup no MongoDB; nenhum saldo foi alterado.',
            ephemeral: true
        });
    }

    const wallet = eter.all();
    const bankBalances = bank.all();
    if (!validMap(wallet) || !validMap(bankBalances)) {
        return interaction.followUp({
            content: '❌ Reset cancelado: estrutura dos saldos inválida. Nenhum saldo foi alterado.',
            ephemeral: true
        });
    }

    const userIds = new Set([...Object.keys(wallet), ...Object.keys(bankBalances)]);
    const cleared = Object.fromEntries([...userIds].map(id => [id, 0]));

    store.save('eter.json', { ...cleared });
    store.save('bank.json', { ...cleared });

    const flushed = await store.flush();
    if (!flushed?.ok) {
        return interaction.followUp({
            content: '⚠️ Backup criado, mas a gravação no MongoDB não foi confirmada. Backup: ' + backupResult.mongoId,
            ephemeral: true
        });
    }

    const [walletDoc, bankDoc] = await Promise.all([
        Kv.findById('eter.json').lean(),
        Kv.findById('bank.json').lean()
    ]);

    if (!validMap(walletDoc?.data) || !validMap(bankDoc?.data)) {
        return interaction.followUp({
            content: '⚠️ Não foi possível validar os documentos após a gravação. Backup: ' + backupResult.mongoId,
            ephemeral: true
        });
    }

    const persistedIds = new Set([...Object.keys(walletDoc.data), ...Object.keys(bankDoc.data)]);
    const invalid = [...persistedIds].some(id =>
        Number(walletDoc.data[id] || 0) !== 0 || Number(bankDoc.data[id] || 0) !== 0
    );

    if (invalid) {
        return interaction.followUp({
            content: '⚠️ A verificação encontrou saldos diferentes de zero. Não execute outro reset ainda. Backup: ' + backupResult.mongoId,
            ephemeral: true
        });
    }

    return interaction.followUp({
        content: [
            '✅ **Reset da economia concluído e verificado!**',
            '',
            '👥 Contas zeradas: **' + userIds.size.toLocaleString('pt-BR') + '**',
            '👛 Carteiras: **0 Éter**',
            '🏦 Bancos: **0 Éter**',
            '💾 Backup de segurança: ' + backupResult.mongoId,
            '',
            'Os demais dados dos usuários foram preservados.'
        ].join('\n'),
        ephemeral: true
    });
}

module.exports = {
    name: 'resetarsaldos',
    aliases: ['resetar-saldos'],
    description: 'Zerar os saldos de éter de todos os usuários (somente proprietário)',
    rootSlash: true,
    data: new SlashCommandBuilder()
        .setName('resetar-saldos')
        .setDescription('[ADMIN] Zerar carteira e banco de todos os usuários'),

    async execute(message, args, client) {
        await beginReset(message, client || message.client, false);
    },

    async executeSlash(interaction, client) {
        await beginReset(interaction, client || interaction.client, true);
    },

    async handleComponent(interaction, client) {
        const parts = String(interaction.customId || '').split(':');
        const action = parts[1];
        const requesterId = parts[2];
        const createdAt = Number(parts[3]);

        if (!['confirm', 'cancel'].includes(action) || !requesterId || !Number.isFinite(createdAt)) {
            return interaction.reply({ content: '❌ Confirmação inválida.', ephemeral: true });
        }

        const ownerId = await getOwnerId(client || interaction.client);
        if (!ownerId || interaction.user.id !== ownerId || interaction.user.id !== requesterId) {
            return interaction.reply({ content: '❌ Apenas o proprietário que iniciou a operação pode confirmar.', ephemeral: true });
        }

        if (Date.now() - createdAt > CONFIRM_WINDOW_MS || Date.now() < createdAt) {
            return interaction.update({
                content: '⌛ Esta confirmação expirou. Execute /resetar-saldos novamente se ainda desejar continuar.',
                components: []
            });
        }

        if (action === 'cancel') {
            return interaction.update({ content: '✧ Reset cancelado. Nenhum saldo foi alterado.', components: [] });
        }

        await interaction.deferUpdate();
        await performReset(interaction);
    }
};
