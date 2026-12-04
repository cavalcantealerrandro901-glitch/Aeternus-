require('dotenv').config();

const { connect, isConnected, Kv } = require('../utils/mongo');
const store = require('../utils/store');
const backup = require('../utils/backup');

const MIGRATION_KEY = 'bank_to_wallet_migration_v1.json';

function normalizeMap(value, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(label + ' não contém um objeto válido.');
    }

    const out = {};
    for (const [id, raw] of Object.entries(value)) {
        const amount = Number(raw || 0);
        if (!Number.isFinite(amount) || amount < 0) {
            throw new Error('Saldo inválido em ' + label + ' para o usuário ' + id + '.');
        }
        out[id] = Math.floor(amount);
    }
    return out;
}

function sum(map) {
    return Object.values(map).reduce((total, value) => total + value, 0);
}

async function migrateBankToWallet() {
    console.log('🏦 Aeternus · Migração banco → carteira');

    if (!isConnected() || !store.isHydrated()) {
        throw new Error('MongoDB não conectado. Migração cancelada para proteger os saldos.');
    }

    let state = store.load(MIGRATION_KEY, null);

    if (state?.status === 'completed') {
        console.log('✅ Esta migração já foi concluída anteriormente. Nenhuma alteração feita.');
        console.log(JSON.stringify(state.summary || {}, null, 2));
        return;
    }

    if (!state) {
        const wallet = normalizeMap(store.load('eter.json', {}), 'eter.json');
        const bank = normalizeMap(store.load('bank.json', {}), 'bank.json');

        const beforeWallet = sum(wallet);
        const beforeBank = sum(bank);
        const userIds = new Set([...Object.keys(wallet), ...Object.keys(bank)]);

        console.log('👥 Contas encontradas: ' + userIds.size);
        console.log('👛 Total na carteira: ' + beforeWallet);
        console.log('🏦 Total no banco: ' + beforeBank);
        console.log('✨ Total a preservar: ' + (beforeWallet + beforeBank));

        const backupResult = await backup.createBackup('pre-bank-to-wallet');
        if (!backupResult?.ok || !backupResult.mongoId) {
            throw new Error('Backup MongoDB não confirmado. Migração cancelada.');
        }

        state = {
            version: 1,
            status: 'running',
            startedAt: new Date().toISOString(),
            backupMongoId: backupResult.mongoId,
            walletSnapshot: wallet,
            bankSnapshot: bank
        };

        store.save(MIGRATION_KEY, state);
        await store.flush();

        const persisted = await Kv.findById(MIGRATION_KEY).lean();
        if (!persisted?.data || persisted.data.status !== 'running') {
            throw new Error('Não foi possível confirmar o registro de segurança da migração.');
        }
    } else if (state.status !== 'running' || state.version !== 1) {
        throw new Error('Estado de migração desconhecido. Nenhum saldo foi alterado.');
    }

    // Sempre calcula a partir do snapshot salvo: retomadas não duplicam valores.
    const wallet = normalizeMap(state.walletSnapshot, 'snapshot da carteira');
    const bank = normalizeMap(state.bankSnapshot, 'snapshot do banco');
    const userIds = new Set([...Object.keys(wallet), ...Object.keys(bank)]);
    const nextWallet = { ...wallet };
    const nextBank = { ...bank };

    for (const id of userIds) {
        nextWallet[id] = (wallet[id] || 0) + (bank[id] || 0);
        nextBank[id] = 0;
    }

    const expectedTotal = sum(wallet) + sum(bank);
    if (sum(nextWallet) !== expectedTotal || sum(nextBank) !== 0) {
        throw new Error('Validação matemática falhou. Migração interrompida.');
    }

    store.save('eter.json', nextWallet);
    store.save('bank.json', nextBank);
    await store.flush();

    const [walletDoc, bankDoc] = await Promise.all([
        Kv.findById('eter.json').lean(),
        Kv.findById('bank.json').lean()
    ]);

    if (!walletDoc || !bankDoc) {
        throw new Error('Não foi possível verificar os documentos de saldo no MongoDB.');
    }

    const persistedWallet = normalizeMap(walletDoc.data, 'eter.json persistido');
    const persistedBank = normalizeMap(bankDoc.data, 'bank.json persistido');

    const verificationIds = new Set([
        ...Object.keys(nextWallet),
        ...Object.keys(persistedWallet),
        ...Object.keys(persistedBank)
    ]);
    for (const id of verificationIds) {
        if ((persistedWallet[id] || 0) !== (nextWallet[id] || 0) || (persistedBank[id] || 0) !== 0) {
            throw new Error('A verificação individual falhou para a conta ' + id + '. O estado permanece marcado como running para retomada segura.');
        }
    }
    if (sum(persistedWallet) !== expectedTotal || sum(persistedBank) !== 0) {
        throw new Error('A verificação dos totais no MongoDB falhou. O estado permanece marcado como running para retomada segura.');
    }

    const summary = {
        completedAt: new Date().toISOString(),
        accounts: userIds.size,
        walletBefore: sum(wallet),
        bankTransferred: sum(bank),
        walletAfter: sum(persistedWallet),
        bankAfter: sum(persistedBank),
        totalBefore: expectedTotal,
        totalAfter: sum(persistedWallet) + sum(persistedBank),
        backupMongoId: state.backupMongoId
    };

    store.save(MIGRATION_KEY, {
        version: 1,
        status: 'completed',
        summary
    });
    await store.flush();

    const finalMarker = await Kv.findById(MIGRATION_KEY).lean();
    if (finalMarker?.data?.status !== 'completed') {
        throw new Error('Os saldos foram gravados, mas não foi possível confirmar o marcador final. Execute novamente para validar com segurança.');
    }

    console.log('✅ Migração concluída e verificada no MongoDB.');
    console.log(JSON.stringify(summary, null, 2));
}

module.exports = migrateBankToWallet;

// Execução manual continua disponível pelo npm run migrate:bank-to-wallet.
if (require.main === module) {
    (async () => {
        try {
            const connected = await connect();
            if (!connected || !isConnected()) {
                throw new Error('MongoDB não conectado. Migração cancelada para proteger os saldos.');
            }
            const hydrated = await store.hydrate();
            if (!hydrated?.ok) throw new Error('Não foi possível carregar os dados do MongoDB.');
            await store.migrateLocalToMongo();
            await migrateBankToWallet();
        } catch (error) {
            console.error('❌ Migração cancelada/falhou:', error.message);
            process.exitCode = 1;
        } finally {
            try {
                await store.flush();
                const { mongoose } = require('../utils/mongo');
                await mongoose.disconnect();
            } catch (_) {}
        }
    })();
}
