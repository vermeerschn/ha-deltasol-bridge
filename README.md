# DeltaSol MX Bridge voor Home Assistant

Home Assistant-app die instellingen van verwarmingscircuit 1 van een **RESOL DeltaSol MX** leest
(en optioneel schrijft) via een **KM2**-module (VBus over TCP), en ze als MQTT-entiteiten in
Home Assistant zet.

Gebouwd op de bibliotheek [resol-vbus](https://github.com/danielwippermann/resol-vbus).

## Installeren

1. In Home Assistant: **Instellingen → Apps → App store → ⋮ → Repositories**.
2. Voeg toe: `https://github.com/vermeerschn/ha-deltasol-bridge`
3. Installeer **DeltaSol MX Bridge**, vul `km2_host` en `km2_wachtwoord` in en start de app.

Vereist: een MQTT-broker (bv. de Mosquitto broker-app) en de MQTT-integratie.

Zie [deltasol_bridge/DOCS.md](deltasol_bridge/DOCS.md) voor de entiteiten, opties en beveiligingen.

## Let op

Schrijven staat standaard **uit**. Wijzig enkel instellingen waarvan je de gevolgen kent.
Gebruik op eigen risico; dit project is niet verbonden aan RESOL.
