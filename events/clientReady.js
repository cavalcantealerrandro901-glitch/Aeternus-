const { registerSlash } = require('../utils/registerSlash');

module.exports = {
    name: 'clientReady',
    once: true,
    async execute(client) {
        console.log(`🤖 Bot online: ${client.user.tag}`);

        // Auto-registro no boot (Render / Termux / qualquer host)
        try {
            const result = await registerSlash(client);
            if (result.ok) {
                console.log(`✅ Slash sincronizados (${result.count}).`);
            }
        } catch (e) {
            console.error('❌ Falha no registro de slash:', e);
        }

        // Remove os cargos que foram criados e registrados pelo sistema Colorir Nick, agora desativado.
        try {
            const colorNick = require('../systems/colorirNick');
            if (typeof colorNick.deleteCreatedColorRoles === 'function') {
                await colorNick.deleteCreatedColorRoles(client);
            }
        } catch (e) {
            console.error('❌ Falha ao excluir cargos do Colorir Nick:', e);
        }

        // status
        try {
            client.user.setPresence({
                activities: [{ name: 'O.ajuda · Aeternus', type: 3 }],
                status: 'online'
            });
        } catch (_) {}
    }
};
