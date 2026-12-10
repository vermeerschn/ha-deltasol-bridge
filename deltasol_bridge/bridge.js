'use strict';
/*
 * DeltaSol MX Bridge
 *
 * Leest een vaste lijst instellingen van verwarmingscircuit 1 van een RESOL DeltaSol MX via de KM2
 * (VBus over TCP) en publiceert ze als MQTT-entiteiten (Home Assistant MQTT discovery).
 * Schrijven kan enkel als de optie "schrijven_toegestaan" aan staat, en enkel binnen vaste grenzen.
 *
 * De verbinding met de KM2 wordt telkens maar kort geopend (lezen of schrijven) en daarna gesloten,
 * zodat andere programma's (RPT, scripts) ook nog kunnen verbinden.
 */

const fs = require('fs');
const path = require('path');
const mqtt = require('mqtt');
const vbus = require('resol-vbus');

// ---------------------------------------------------------------------------------------------
// Instellingen die de bridge mag lezen en (optioneel) schrijven. NIETS buiten deze lijst.
// schaal 10 = de regelaar bewaart de waarde in tienden.
// ---------------------------------------------------------------------------------------------
const INSTELLINGEN = [
    { key: 'TVorlaufMin', slug: 'min_aanvoertemperatuur', naam: 'Minimale aanvoertemperatuur', min: 35, max: 55, step: 0.5, eenheid: '°C', schaal: 10, icon: 'mdi:thermometer-low', temperatuur: true },
    { key: 'TVorlaufMax', slug: 'max_aanvoertemperatuur', naam: 'Maximale aanvoertemperatuur', min: 45, max: 70, step: 0.5, eenheid: '°C', schaal: 10, icon: 'mdi:thermometer-high', temperatuur: true },
    { key: 'Heizkurve', slug: 'stooklijn_helling', naam: 'Stooklijn helling', min: 0.5, max: 2.5, step: 0.1, eenheid: null, schaal: 10, icon: 'mdi:chart-line' },
    { key: 'dTTageskorrektur', slug: 'dagcorrectie', naam: 'Dagcorrectie', min: -5, max: 5, step: 0.5, eenheid: 'K', schaal: 10, icon: 'mdi:weather-sunny' },
    { key: 'dTNachtkorrektur', slug: 'nachtcorrectie', naam: 'Nachtcorrectie', min: -10, max: 0, step: 0.5, eenheid: 'K', schaal: 10, icon: 'mdi:weather-night' },
];

const MX_ADRES = 0x7E11;
const PREFIX = 'Heizung_Heizkreis1_';
const BASIS = 'deltasol_bridge';
const T_BRIDGE = `${BASIS}/bridge`;     // online/offline van de bridge zelf (MQTT last will)
const T_KM2 = `${BASIS}/km2`;           // online/offline: laatste contact met de KM2 gelukt?
const DISCOVERY = 'homeassistant';

// ---------------------------------------------------------------------------------------------
// Opties
// ---------------------------------------------------------------------------------------------
function leesOpties() {
    const bestand = process.env.OPTIONS_FILE || '/data/options.json';
    const o = JSON.parse(fs.readFileSync(bestand, 'utf8'));
    return {
        host: o.km2_host,
        poort: o.km2_poort || 7053,
        wachtwoord: o.km2_wachtwoord,
        intervalMin: o.lees_interval_minuten || 10,
        schrijven: o.schrijven_toegestaan === true,
        opslaan: o.permanent_opslaan === true,
        minSecTussenSchrijven: o.min_seconden_tussen_schrijven || 120,
    };
}

const opties = leesOpties();
const DATA_DIR = process.env.DATA_DIR || '/data';

function log(...a) {
    console.log(new Date().toISOString().replace('T', ' ').slice(0, 19), ...a);
}

if (!opties.host) {
    log('FOUT: geen KM2-adres ingesteld. Vul "km2_host" in op het tabblad Configuratie (bv. 192.168.2.253).');
    process.exit(1);
}
if (!opties.wachtwoord) {
    log('FOUT: geen KM2-wachtwoord ingesteld. Vul "km2_wachtwoord" in op het tabblad Configuratie.');
    process.exit(1);
}

// ---------------------------------------------------------------------------------------------
// Tabelgegevens: per instelling de hash en de toegelaten interne nummers (MX 1.x en 2.x)
// ---------------------------------------------------------------------------------------------
async function laadTabellen() {
    const perVersie = [];
    for (const versie of [1, 2]) {
        const opt = await vbus.ConfigurationOptimizerFactory.createOptimizer({ deviceAddress: MX_ADRES, deviceMajorVersion: versie });
        perVersie.push(new Map(opt._getAdjustableValues().map((v) => [v.id, v])));
    }
    for (const s of INSTELLINGEN) {
        const id = PREFIX + s.key;
        const treffers = perVersie.map((m) => m.get(id)).filter(Boolean);
        if (!treffers.length) throw new Error(`${id} staat niet in de tabellen van resol-vbus`);
        s.id = id;
        s.idHash = treffers[0].idHash;
        s.toegelatenIndices = treffers.map((t) => t.index);
        s.waarde = null;           // laatst gelezen ruwe waarde
        s.laatstGeschreven = 0;    // tijdstip (ms) van de laatste schrijfpoging
    }
}

// ---------------------------------------------------------------------------------------------
// KM2: kort verbinden, iets doen, verbinding sluiten. Alles loopt na elkaar (wachtrij).
// ---------------------------------------------------------------------------------------------
let wachtrij = Promise.resolve();
function inWachtrij(fn) {
    const p = wachtrij.then(() => fn());
    wachtrij = p.catch(() => {});
    return p;
}

function metTimeout(promise, ms, wat) {
    let t;
    return Promise.race([
        promise,
        new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`time-out bij ${wat}`)), ms); }),
    ]).finally(() => clearTimeout(t));
}

async function metKm2(fn) {
    const connection = new vbus.TcpConnection({ host: opties.host, port: opties.poort, password: opties.wachtwoord });
    await metTimeout(connection.connect(), 15000, 'verbinden met de KM2');
    try {
        const customizer = new vbus.ConnectionCustomizer({ deviceAddress: MX_ADRES, connection });
        const ctx = { connection, customizer, state: {} };
        return await metTimeout(fn(ctx), 120000, 'communicatie met de regelaar');
    } finally {
        connection.disconnect();
    }
}

async function indexVan(ctx, s) {
    const dg = await ctx.connection.getValueIdByIdHash(MX_ADRES, s.idHash, { timeout: 2000, tries: 3 });
    const index = dg ? dg.valueId : null;
    if (index === null) throw new Error(`regelaar kent ${s.key} niet`);
    if (!s.toegelatenIndices.includes(index)) {
        throw new Error(`onverwacht intern nummer ${index} voor ${s.key} (verwacht ${s.toegelatenIndices.join(' of ')})`);
    }
    return index;
}

async function leesRuw(ctx, index) {
    const r = await ctx.customizer.transceiveValue({ valueIndex: index }, null, { action: 'get' }, ctx.state);
    if (!r) throw new Error('geen antwoord bij lezen');
    return r.value;
}

// ---------------------------------------------------------------------------------------------
// MQTT
// ---------------------------------------------------------------------------------------------
const mqttUrl = `mqtt://${process.env.MQTT_HOST || 'core-mosquitto'}:${process.env.MQTT_PORT || 1883}`;
const client = mqtt.connect(mqttUrl, {
    username: process.env.MQTT_USER || undefined,
    password: process.env.MQTT_PASSWORD || undefined,
    clientId: `${BASIS}_${Math.random().toString(16).slice(2, 8)}`,
    reconnectPeriod: 5000,
    will: { topic: T_BRIDGE, payload: 'offline', retain: true, qos: 1 },
});

function publiceer(topic, payload, retain = true) {
    client.publish(topic, typeof payload === 'string' ? payload : JSON.stringify(payload), { retain, qos: 1 });
}

const toestel = {
    identifiers: ['deltasol_mx_7e11_bridge'],
    name: 'DeltaSol MX instellingen',
    manufacturer: 'RESOL',
    model: 'DeltaSol MX (via KM2)',
    sw_version: '0.1.0',
};

function snake(s) {
    return s.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
}

function publiceerDiscovery() {
    const beschikbaarheid = [{ topic: T_BRIDGE }, { topic: T_KM2 }];
    for (const s of INSTELLINGEN) {
        const cfg = {
            name: s.naam,
            unique_id: `${BASIS}_${s.slug}`,
            default_entity_id: `number.deltasol_${s.slug}`,
            state_topic: `${BASIS}/${s.key}/state`,
            command_topic: `${BASIS}/${s.key}/set`,
            min: s.min,
            max: s.max,
            step: s.step,
            mode: 'box',
            icon: s.icon,
            entity_category: 'config',
            availability: beschikbaarheid,
            availability_mode: 'all',
            device: toestel,
        };
        if (s.eenheid) cfg.unit_of_measurement = s.eenheid;
        if (s.temperatuur) cfg.device_class = 'temperature';
        publiceer(`${DISCOVERY}/number/${BASIS}/${s.slug}/config`, cfg);
    }

    const bridgeBeschikbaar = [{ topic: T_BRIDGE }];
    publiceer(`${DISCOVERY}/sensor/${BASIS}/status/config`, {
        name: 'Status', unique_id: `${BASIS}_status`, default_entity_id: 'sensor.deltasol_bridge_status',
        state_topic: `${BASIS}/status`, icon: 'mdi:information-outline', entity_category: 'diagnostic',
        availability: bridgeBeschikbaar, device: toestel,
    });
    publiceer(`${DISCOVERY}/sensor/${BASIS}/laatst_gelezen/config`, {
        name: 'Laatst gelezen', unique_id: `${BASIS}_laatst_gelezen`, default_entity_id: 'sensor.deltasol_bridge_laatst_gelezen',
        state_topic: `${BASIS}/laatst_gelezen`, device_class: 'timestamp', entity_category: 'diagnostic',
        availability: bridgeBeschikbaar, device: toestel,
    });
    publiceer(`${DISCOVERY}/sensor/${BASIS}/laatste_wijziging/config`, {
        name: 'Laatste wijziging', unique_id: `${BASIS}_laatste_wijziging`, default_entity_id: 'sensor.deltasol_bridge_laatste_wijziging',
        state_topic: `${BASIS}/laatste_wijziging`, icon: 'mdi:history', entity_category: 'diagnostic',
        availability: bridgeBeschikbaar, device: toestel,
    });
    publiceer(`${DISCOVERY}/binary_sensor/${BASIS}/schrijven_toegestaan/config`, {
        name: 'Schrijven toegestaan', unique_id: `${BASIS}_schrijven_toegestaan`, default_entity_id: 'binary_sensor.deltasol_bridge_schrijven_toegestaan',
        state_topic: `${BASIS}/schrijven_toegestaan`, icon: 'mdi:pencil-lock', entity_category: 'diagnostic',
        availability: bridgeBeschikbaar, device: toestel,
    });
}

function zetStatus(tekst) {
    publiceer(`${BASIS}/status`, String(tekst).slice(0, 250));
}

function publiceerWaarde(s) {
    if (s.waarde === null) return;
    publiceer(`${BASIS}/${s.key}/state`, String(s.waarde / s.schaal));
}

function fmt(s, ruw) {
    return `${(ruw / s.schaal).toFixed(1)}${s.eenheid ? ' ' + s.eenheid : ''}`;
}

// ---------------------------------------------------------------------------------------------
// Lezen
// ---------------------------------------------------------------------------------------------
async function leesAlles() {
    try {
        await inWachtrij(() => metKm2(async (ctx) => {
            for (const s of INSTELLINGEN) {
                const index = await indexVan(ctx, s);
                s.waarde = await leesRuw(ctx, index);
            }
        }));
        for (const s of INSTELLINGEN) publiceerWaarde(s);
        publiceer(T_KM2, 'online');
        publiceer(`${BASIS}/laatst_gelezen`, new Date().toISOString());
        zetStatus('OK');
        log('Gelezen:', INSTELLINGEN.map((s) => `${s.key}=${fmt(s, s.waarde)}`).join(', '));
    } catch (e) {
        publiceer(T_KM2, 'offline');
        zetStatus(`Fout bij lezen: ${e.message}`);
        log('Fout bij lezen:', e.message);
    }
}

// ---------------------------------------------------------------------------------------------
// Schrijven
// ---------------------------------------------------------------------------------------------
function weiger(s, reden) {
    log(`Geweigerd (${s.key}): ${reden}`);
    zetStatus(`Geweigerd: ${s.naam}: ${reden}`);
    publiceerWaarde(s);   // zet de entiteit in Home Assistant terug op de echte waarde
}

async function verwerkOpdracht(s, payload) {
    const v = Number(String(payload).trim().replace(',', '.'));
    if (!opties.schrijven) {
        return weiger(s, 'schrijven staat uit in de app-configuratie');
    }
    if (!Number.isFinite(v)) return weiger(s, `"${payload}" is geen getal`);
    if (v < s.min || v > s.max) return weiger(s, `${v} ligt buiten ${s.min} .. ${s.max}`);
    const nieuw = Math.round(v * s.schaal);
    if (s.waarde === nieuw) { publiceerWaarde(s); return; }

    const sindsVorige = (Date.now() - s.laatstGeschreven) / 1000;
    if (sindsVorige < opties.minSecTussenSchrijven) {
        return weiger(s, `te snel na de vorige wijziging (wacht nog ${Math.ceil(opties.minSecTussenSchrijven - sindsVorige)} s)`);
    }
    s.laatstGeschreven = Date.now();

    try {
        const r = await inWachtrij(() => metKm2(async (ctx) => {
            const index = await indexVan(ctx, s);
            const oud = await leesRuw(ctx, index);
            if (oud === nieuw) return { oud, terug: oud, geschreven: false, index };
            const w = await ctx.customizer.transceiveValue({ valueIndex: index }, nieuw,
                { action: 'set', actionOptions: { save: opties.opslaan } }, ctx.state);
            if (!w) throw new Error('geen bevestiging van de regelaar');
            const terug = await leesRuw(ctx, index);
            return { oud, terug, geschreven: true, index };
        }));
        s.waarde = r.terug;
        publiceerWaarde(s);
        publiceer(T_KM2, 'online');
        if (!r.geschreven) { zetStatus('OK'); return; }

        const ok = r.terug === nieuw;
        const regel = {
            tijd: new Date().toISOString(), instelling: s.id, index: r.index,
            oud: r.oud, nieuw, teruggelezen: r.terug, opgeslagen: opties.opslaan, ok,
        };
        fs.appendFileSync(path.join(DATA_DIR, 'schrijflog.jsonl'), JSON.stringify(regel) + '\n');
        const tekst = `${s.naam}: ${fmt(s, r.oud)} -> ${fmt(s, r.terug)}${opties.opslaan ? ' (permanent)' : ' (tijdelijk)'}`;
        publiceer(`${BASIS}/laatste_wijziging`, tekst.slice(0, 250));
        zetStatus(ok ? 'OK' : `Afwijkend na schrijven: ${tekst}`);
        log(ok ? 'Geschreven:' : 'AFWIJKEND:', tekst);
    } catch (e) {
        zetStatus(`Fout bij schrijven: ${e.message}`);
        log(`Fout bij schrijven (${s.key}):`, e.message);
        publiceerWaarde(s);
    }
}

// ---------------------------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------------------------
async function start() {
    await laadTabellen();
    log(`KM2 ${opties.host}:${opties.poort}, lezen elke ${opties.intervalMin} min, schrijven ${opties.schrijven ? 'AAN' : 'UIT'}` +
        `${opties.schrijven ? (opties.opslaan ? ' (permanent opslaan)' : ' (tijdelijk)') : ''}`);

    let eersteKeer = true;
    client.on('connect', () => {
        log(`Verbonden met MQTT (${mqttUrl})`);
        publiceer(T_BRIDGE, 'online');
        publiceerDiscovery();
        publiceer(`${BASIS}/schrijven_toegestaan`, opties.schrijven ? 'ON' : 'OFF');
        client.subscribe([`${BASIS}/+/set`, `${DISCOVERY}/status`], { qos: 1 });
        if (eersteKeer) {
            eersteKeer = false;
            leesAlles();
            setInterval(leesAlles, opties.intervalMin * 60 * 1000);
        } else {
            for (const s of INSTELLINGEN) publiceerWaarde(s);
        }
    });
    client.on('error', (e) => log('MQTT-fout:', e.message));

    client.on('message', (topic, buf) => {
        const payload = buf.toString();
        if (topic === `${DISCOVERY}/status`) {
            if (payload === 'online') {           // Home Assistant is herstart
                publiceerDiscovery();
                for (const s of INSTELLINGEN) publiceerWaarde(s);
            }
            return;
        }
        const m = topic.match(new RegExp(`^${BASIS}/([^/]+)/set$`));
        const s = m && INSTELLINGEN.find((x) => x.key === m[1]);
        if (s) verwerkOpdracht(s, payload);
    });
}

function stop() {
    log('Stoppen ...');
    publiceer(T_BRIDGE, 'offline');
    client.end(false, {}, () => process.exit(0));
    setTimeout(() => process.exit(0), 2000);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

start().catch((e) => {
    log('FOUT bij starten:', e.message);
    process.exit(1);
});
