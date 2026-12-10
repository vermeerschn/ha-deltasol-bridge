#!/usr/bin/with-contenv bashio

if ! bashio::services.available "mqtt"; then
    bashio::exit.nok "Geen MQTT-broker gevonden. Installeer en start de Mosquitto broker-app."
fi

export MQTT_HOST="$(bashio::services mqtt 'host')"
export MQTT_PORT="$(bashio::services mqtt 'port')"
export MQTT_USER="$(bashio::services mqtt 'username')"
export MQTT_PASSWORD="$(bashio::services mqtt 'password')"
export OPTIONS_FILE=/data/options.json
export DATA_DIR=/data

bashio::log.info "DeltaSol MX Bridge start (MQTT op ${MQTT_HOST}:${MQTT_PORT})"
exec node /app/bridge.js
