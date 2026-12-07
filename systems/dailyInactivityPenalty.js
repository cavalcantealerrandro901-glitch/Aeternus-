/**
 * Penalidade por inatividade do Daily.
 * Envia aviso por DM às 12:00 (Brasília), após mais de 4 dias sem resgate.
 * Se não houver novo resgate, aplica uma única taxa à meia-noite seguinte.
 *
 * A taxa é definida pela faixa de saldo no momento do aviso e aplicada
 * sobre o saldo disponível no momento da cobrança. Abaixo de 100.000 Éter,
 * não há aviso nem cobrança.
 */
const { EmbedBuilder } = require('discord.js');
const store = require('../utils/store');
const daily = require('../utils/daily');
const eter = require('../utils/eter');

const CHECK_MS = 60 * 1000;
const BATCH_DELAY_MS = 1000;
const MIN_BALANCE = 100_000;
const TIME_ZONE = 'America/Sao_Paulo';

let ticking = false;

function stateData() {
    return store.load('daily_inactivity_penalties.json', {});
}

function saveState(data) {
    store.save('daily_inactivity_penalties.json', data);
}

function nowBRT() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return {
        day: `${values.year}-${values.month}-${values.day}`,
        hour: Number(values.hour),
        minute: Number(values.minute)
    };
}

function nextDay(day) {
    const [year, month, date] = day.split('-').map(Number);
    const next = new Date(Date.UTC(year, month - 1, date + 1, 12));
    return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
}

function getRate(balance) {
    const amount = Math.max(0, Number(balance) || 0);
    if (amount >= 100_000_000) return 0.50;
    if (amount >= 50_000_000) return 0.40;
    if (amount >= 10_000_000) return 0.25;
    if (amount >= 1_000_000) return 0.15;
    if (amount >= MIN_BALANCE) return 0.05;
    return 0;
}

function fmt(value) {
    return typeof eter.formatPlain === 'function'
        ? eter.formatPlain(value)
        : Number(value || 0).toLocaleString('pt-BR');
}

function percent(rate) {
    return `${Number(rate * 100).toLocaleString('pt-BR')}%`;
}

function warningEmbed(user, balance, rate, fine, penaltyDay) {
    return new EmbedBuilder()
        .setColor(0xf59e0b)
        .setAuthor({ name: user.username, iconURL: user.displayAvatarURL({ size: 64 }) })
        .setTitle('⚠️ Aeternus • Aviso de inatividade do Daily')
        .setDescription([
            `Olá, **${user.username}**.`,
            '',
            'Você está há mais de **4 dias** sem resgatar sua recompensa diária.',
            'Se não resgatar o **Daily** antes da meia-noite, uma taxa será descontada do seu saldo.',
            '',
            '**Sua possível penalidade**',
            `• Percentual: **${percent(rate)}**`,
            `• Saldo atual: **✨ ${fmt(balance)} Éter**`,
            `• Desconto estimado: **✨ ${fmt(fine)} Éter**`,
            '',
            `A cobrança está prevista para **00:00 de ${penaltyDay.split('-').reverse().join('/')}** (horário de Brasília).`,
            'Resgate usando `/daily` ou `O.daily` para cancelar a penalidade.'
        ].join('\n'))
        .setFooter({ text: 'Aeternus Economy • Abaixo de 100 mil Éter não há taxa' })
        .setTimestamp();
}

function penaltyEmbed(user, fine, rate, balance) {
    return new EmbedBuilder()
        .setColor(0xef4444)
        .setAuthor({ name: user.username, iconURL: user.displayAvatarURL({ size: 64 }) })
        .setTitle('⚖️ Aeternus • Taxa por inatividade')
        .setDescription([
            'Como você não resgatou o Daily dentro do prazo, a penalidade foi aplicada.',
            '',
            `• Percentual aplicado: **${percent(rate)}**`,
            `• Éter descontado: **✨ ${fmt(fine)}**`,
            `• Saldo restante: **✨ ${fmt(balance)} Éter**`,
            '',
            'Volte a resgatar seu Daily diariamente para evitar novos avisos.'
        ].join('\n'))
        .setFooter({ text: 'Aeternus Economy • Penalidade por inatividade' })
        .setTimestamp();
}

function candidateIds() {
    const ids = new Set();
    try {
        for (const id of Object.keys(store.load('daily.json', {}) || {})) ids.add(id);
    } catch (_) {}
    try {
        const balances = typeof eter.all === 'function' ? eter.all() : {};
        for (const id of Object.keys(balances || {})) ids.add(id);
    } catch (_) {}
    return [...ids].filter((id) => /^\d{16,20}$/.test(id));
}

function isCannotDM(error) {
    const code = Number(error?.code);
    const message = String(error?.message || '');
    return code === 50007 || /Cannot send messages to this user|no mutual guilds/i.test(message);
}

async function tick(client) {
    if (ticking) return;
    ticking = true;
    try {
        const now = nowBRT();
        const data = stateData();
        let warned = 0;
        let charged = 0;
        let skipped = 0;

        for (const id of candidateIds()) {
            const state = data[id] || {};
            const info = daily.getInfo(id);
            const lastClaim = info?.last || null;

            // Primeiro, processa cobranças que venceram à meia-noite.
            if (state.penaltyDay && state.penaltyDay <= now.day) {
                if (!lastClaim || lastClaim !== state.lastClaim) {
                    delete state.penaltyDay;
                    delete state.lastClaim;
                    delete state.rate;
                    data[id] = state;
                    continue;
                }

                const balanceBefore = eter.get(id);
                if (balanceBefore >= MIN_BALANCE) {
                    const rate = Math.max(0, Math.min(0.50, Number(state.rate) || 0));
                    const fine = Math.min(balanceBefore, Math.floor(balanceBefore * rate));
                    if (fine > 0) {
                        const balance = eter.remove(id, fine, { reason: 'daily inactivity penalty' });
                        const user = await client.users.fetch(id).catch(() => null);
                        if (user) {
                            try {
                                await user.send({ embeds: [penaltyEmbed(user, fine, rate, balance)] });
                            } catch (error) {
                                if (!isCannotDM(error)) console.warn('[dailyInactivityPenalty] Falha ao avisar cobrança:', error?.message || error);
                            }
                        }
                        charged += 1;
                    }
                }
                state.lastPenalizedFor = lastClaim;
                delete state.penaltyDay;
                delete state.lastClaim;
                delete state.rate;
                delete state.warningBalance;
                data[id] = state;
                continue;
            }

            // Se o usuário resgatou depois do aviso, cancela a cobrança agendada.
            if (state.penaltyDay && lastClaim && lastClaim !== state.lastClaim) {
                delete state.penaltyDay;
                delete state.lastClaim;
                delete state.rate;
                delete state.warningBalance;
                data[id] = state;
            }

            // Aviso ao meio-dia, somente após mais de quatro dias sem resgate.
            if (now.hour < 12 || !lastClaim) continue;
            if (daily.daysSince(lastClaim, now.day) <= 4) continue;
            if (state.lastPenalizedFor === lastClaim) continue;
            if (state.lastAttemptKey === `${lastClaim}:${now.day}`) continue;
            if (state.penaltyDay) continue;

            const balance = eter.get(id);
            const rate = getRate(balance);
            if (rate <= 0) continue;

            const user = await client.users.fetch(id).catch(() => null);
            if (!user) continue;

            const penaltyDay = nextDay(now.day);
            const fineEstimate = Math.floor(balance * rate);
            try {
                await user.send({ embeds: [warningEmbed(user, balance, rate, fineEstimate, penaltyDay)] });
                data[id] = {
                    ...state,
                    lastClaim,
                    warnedDay: now.day,
                    penaltyDay,
                    rate,
                    warningBalance: balance,
                    lastAttemptKey: `${lastClaim}:${now.day}`
                };
                warned += 1;
                await new Promise((resolve) => setTimeout(resolve, BATCH_DELAY_MS));
            } catch (error) {
                if (isCannotDM(error)) {
                    state.lastAttemptKey = `${lastClaim}:${now.day}`;
                    data[id] = state;
                    skipped += 1;
                } else {
                    console.warn('[dailyInactivityPenalty] Falha ao enviar aviso:', error?.message || error);
                }
            }
        }

        saveState(data);
        if (warned || charged || skipped) {
            console.log(`[dailyInactivityPenalty] ${now.day} · avisos: ${warned} · taxas: ${charged} · DMs indisponíveis: ${skipped}`);
        }
    } catch (error) {
        console.error('[dailyInactivityPenalty] Erro no ciclo:', error?.message || error);
    } finally {
        ticking = false;
    }
}

function setup(client) {
    console.log('[dailyInactivityPenalty] ativo · aviso 12:00 e cobrança 00:00 BRT');
    setTimeout(() => tick(client), 8000);
    setInterval(() => tick(client), CHECK_MS);
}

module.exports = { setup, tick, getRate };
