# DeltaSol MX Bridge

Leest instellingen van verwarmingscircuit 1 van de RESOL DeltaSol MX via de KM2
en zet ze in Home Assistant als het toestel **DeltaSol MX instellingen** (via MQTT).

## Entiteiten

| Entiteit | Instelling op de regelaar | Grenzen |
|---|---|---|
| `number.deltasol_min_aanvoertemperatuur` | TVorlaufMin | 35 – 55 °C |
| `number.deltasol_max_aanvoertemperatuur` | TVorlaufMax | 45 – 70 °C |
| `number.deltasol_stooklijn_helling` | Heizkurve | 0,5 – 2,5 |
| `number.deltasol_dagcorrectie` | dTTageskorrektur | −5 – +5 K |
| `number.deltasol_nachtcorrectie` | dTNachtkorrektur | −10 – 0 K |

Plus diagnose: Status, Laatst gelezen, Laatste wijziging, Schrijven toegestaan.

Instellingen voor de haarden, de ketelbeveiliging of oververhitting staan bewust **niet** in de lijst.

## Opties

| Optie | Uitleg |
|---|---|
| `km2_host`, `km2_poort` | IP-adres van de KM2 (verplicht) en poort (VBus over TCP, standaard 7053) |
| `km2_wachtwoord` | het VBus-wachtwoord van de KM2 (standaard `vbus`) |
| `lees_interval_minuten` | hoe vaak de waarden opnieuw gelezen worden |
| `schrijven_toegestaan` | **uit** = enkel lezen; wijzigingen in Home Assistant worden geweigerd |
| `permanent_opslaan` | **uit** = wijziging geldt tot een herstart van de regelaar; **aan** = permanent |
| `min_seconden_tussen_schrijven` | minimale tijd tussen twee wijzigingen van dezelfde instelling |

## Veiligheid

- Voor elke schrijfactie controleert de app bij de regelaar zelf het interne nummer van de instelling.
- Na het schrijven wordt de waarde teruggelezen. Home Assistant toont pas de nieuwe waarde als de regelaar ze bevestigt.
- Elke wijziging komt in het log van de app en in `/data/schrijflog.jsonl` (oude en nieuwe waarde).
- De verbinding met de KM2 is telkens maar enkele seconden open. Een script of RPT kan dus nog verbinden,
  maar niet op exact hetzelfde moment.
