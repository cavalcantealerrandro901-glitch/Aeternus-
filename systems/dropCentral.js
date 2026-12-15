const GUILD_ID = '1506036761292177459';
const PANEL_CHANNEL_ID = '1582483891694866643';

function setup(client) {
    let running = false;
    const boot = async () => {
        if (running) return;
        running = true;
        try {
            const command = client.commands.get('dropcentral');
            if (!command?.ensurePanel) {
                console.error('[drop central] Comando dropcentral não carregado.');
                return;
            }
            await command.ensurePanel(client);
            console.log('[drop central] Painel central verificado no canal configurado.');
        } catch (error) {
            console.error('[drop central] Falha ao verificar painel:', error.message);
        } finally {
            running = false;
        }
    };
    if (client.isReady?.()) boot();
    else client.once('clientReady', boot);
}

module.exports = { setup };
