const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const player = require('../utils/player');
const eter = require('../utils/eter');
const cp = require('../utils/cp');
const items = require('../utils/items');

function makeItem(id) {
    if (typeof items.instantiateItem === 'function') return items.instantiateItem(id);
    const def = items.getItemDef?.(id) || items.ITEMS?.[id];
    if (!def) return null;
    return { ...def, effects: { ...(def.effects || {}) } };
}

/**
 * O.dar @user <tipo> <valor>
 * tipos: eter | cp | item <id>
 */
module.exports = {
    name: 'dar',
    aliases: ['give', 'daritem', 'giveitem'],
    description: 'Admin: dar CP, éter e itens',
    async execute(message, args) {
        if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
            return message.reply('Apenas administradores.');
        }
        const user = message.mentions.users.first();
        if (!user || user.bot) return message.reply('Mencione um usuário.');
        const rest = args.filter((a) => !a.startsWith('<@'));
        const tipo = String(rest[0] || '').toLowerCase();
        const valor = rest.slice(1).join(' ').trim();

        if (!tipo) {
            return message.reply(
                [
                    '**Uso:** `O.dar @user <tipo> <valor>`',
                    '',
                    '**Tipos**',
                    '`cp <qtd>` — cristais de proeza',
                    '`eter <qtd>` — éter',
                    '`item <id>` — arma/acessório/etc (id do catálogo)',
                    '`item <id>` — item do catálogo'
                ].join('\n')
            );
        }

        const lines = [];

else if (tipo === 'cp') {
            const n = Math.max(0, parseInt(valor, 10) || 0);
            if (typeof cp.add === 'function') cp.add(user.id, n);
            else if (typeof cp.addCp === 'function') cp.addCp(user.id, n);
            lines.push(`💎 +**${n}** CP`);
        } else if (tipo === 'eter' || tipo === 'ether') {
            const n = Math.max(0, parseInt(valor, 10) || 0);
            if (typeof eter.add === 'function') eter.add(user.id, n);
            else if (typeof eter.addEter === 'function') eter.addEter(user.id, n);
            lines.push(`🌌 +**${n}** éter`);
        } else if (tipo === 'item' || tipo.startsWith('item:')) {
            const id = tipo.startsWith('item:') ? tipo.slice(5) : valor.split(/\s+/)[0];
            const inst = makeItem(id);
            if (!inst) {
                return message.reply(
                    'Item inválido. Exemplos: `lamina_arcana`, `armadura_de_corceus`, `colar_da_ressurreicao`, `espada_aco`.'
                );
            }
            if (!player.has(user.id)) return message.reply('Usuário sem perfil. Peça para usar `O.j criar`.');
            player.addItem(user.id, inst);
            lines.push(`${inst.emoji || '📦'} **${inst.name}**`);
        } else {
            return message.reply('Tipo desconhecido. Use `O.dar` sem args para a lista.');
        }

        return message.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x22c55e)
                    .setTitle('Entregue')
                    .setDescription(`Para **${user.username}**:\n` + lines.join('\n'))
            ]
        });
    }
};
