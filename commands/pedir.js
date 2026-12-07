const { EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const eter = require('../utils/eter');
const store = require('../utils/store');

const COOLDOWN_MS = 60 * 60 * 1000;
const REWARD_MIN = 15_000;
const REWARD_MAX = 35_000;
const COOLDOWN_KEY = 'pedir-cooldowns.json';

function fmt(value) {
    return Number(value || 0).toLocaleString('pt-BR');
}

function getCooldowns() {
    return store.load(COOLDOWN_KEY, {});
}

function getRemaining(userId) {
    const cooldowns = getCooldowns();
    const last = Number(cooldowns[userId] || 0);
    return Math.max(0, COOLDOWN_MS - (Date.now() - last));
}

function formatRemaining(ms) {
    const totalSeconds = Math.ceil(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) return `**${hours}h ${String(minutes).padStart(2, '0')}min**`;
    if (minutes > 0) return `**${minutes}min ${String(seconds).padStart(2, '0')}s**`;
    return `**${seconds}s**`;
}

function rollReward() {
    // 25% de chance de não receber nada; 75% de chance de ganhar entre 15k e 35k.
    if (Math.random() < 0.25) return 0;
    return REWARD_MIN + Math.floor(Math.random() * (REWARD_MAX - REWARD_MIN + 1));
}

function cooldownEmbed(user, remaining) {
    return new EmbedBuilder()
        .setColor(0x9b6bff)
        .setAuthor({ name: user.username, iconURL: user.displayAvatarURL({ size: 64 }) })
        .setTitle('⌛ Aeternus • Tenha paciência')
        .setDescription([
            'Até a sorte precisa de um instante para voltar a olhar em sua direção.',
            '',
            `Você poderá pedir novamente em ${formatRemaining(remaining)}.`,
            '',
            '_O intervalo entre pedidos é de 1 hora._'
        ].join('\n'))
        .setFooter({ text: 'Aeternus Economy • Pedir' })
        .setTimestamp();
}

function successEmbed(user, amount, balance) {
    const phrases = [
        'Sua persistência encontrou uma mão disposta a ajudar.',
        'Até os caminhos mais difíceis reservam pequenas dádivas.',
        'Hoje, o destino decidiu deixar algumas moedas em seu caminho.',
        'A sorte ouviu seu pedido — desta vez, ela respondeu.'
    ];
    const phrase = phrases[Math.floor(Math.random() * phrases.length)];

    return new EmbedBuilder()
        .setColor(0xe8c98a)
        .setAuthor({ name: user.username, iconURL: user.displayAvatarURL({ size: 64 }) })
        .setTitle('✨ Aeternus • Um pedido atendido')
        .setDescription([
            `> ${phrase}`,
            '',
            `Você recebeu **✨ ${fmt(amount)} Éter**.`,
            `**Saldo atual:** ✨ ${fmt(balance)}`,
            '',
            '_Você poderá fazer outro pedido daqui a 1 hora._'
        ].join('\n'))
        .setFooter({ text: 'Aeternus Economy • O destino favorece os persistentes' })
        .setTimestamp();
}

function failureEmbed(user) {
    return new EmbedBuilder()
        .setColor(0x777777)
        .setAuthor({ name: user.username, iconURL: user.displayAvatarURL({ size: 64 }) })
        .setTitle('🍂 Aeternus • Pedido não atendido')
        .setDescription([
            'Desta vez, ninguém pôde ajudar.',
            '',
            'Você não recebeu éter neste pedido.',
            '',
            '_A chance de não receber nada é de 25%. Você poderá tentar novamente em 1 hora._'
        ].join('\n'))
        .setFooter({ text: 'Aeternus Economy • Pedir' })
        .setTimestamp();
}

async function run(user, reply) {
    const remaining = getRemaining(user.id);
    if (remaining > 0) return reply({ embeds: [cooldownEmbed(user, remaining)] });

    const amount = rollReward();
    const cooldowns = getCooldowns();
    cooldowns[user.id] = Date.now();
    store.save(COOLDOWN_KEY, cooldowns);

    if (amount === 0) return reply({ embeds: [failureEmbed(user)] });

    const balance = eter.add(user.id, amount, { reason: 'pedir' });
    return reply({ embeds: [successEmbed(user, amount, balance)] });
}

module.exports = {
    name: 'pedir',
    aliases: ['beg'],
    description: 'Pedir uma ajuda e receber éter',
    data: new SlashCommandBuilder()
        .setName('pedir')
        .setDescription('Pedir uma ajuda e receber entre 15.000 e 35.000 éter'),
    async execute(message) {
        return run(message.author, (payload) => message.reply(payload));
    },
    async executeSlash(interaction) {
        return run(interaction.user, (payload) => interaction.reply(payload));
    }
};
