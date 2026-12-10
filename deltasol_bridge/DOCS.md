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
| `number.deltasol_ketel_bijverwarmen_start` | Nachheizung_dTEin (circuit 1) | −5 – +5 K |
| `number.deltasol_ketel_bijverwarmen_stop` | Nachheizung_dTAus (circuit 1) | 1 – 10 K |
| `number.deltasol_warm_water_inschakeltemperatuur` | Wf1 ThBwErwaermung_TEin | 40 – 55 °C |
| `number.deltasol_warm_water_uitschakeltemperatuur` | Wf1 ThBwErwaermung_TAus | 45 – 65 °C |

Onderlinge controles: minimale aanvoertemperatuur minstens 5 °C onder de maximale,
ketel-start minstens 2 K onder ketel-stop, warm water aan minstens 5 °C onder warm water uit.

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
| `min_seconden_tussen_schrijven` | minimale tijd tussen twee schrijfacties voor dezelfde instelling; een snellere wijziging wordt uitgesteld, niet geweigerd |

## Wijzigen

Een nieuwe waarde verschijnt meteen in Home Assistant (Status: "Wordt doorgegeven …"). De bridge schrijft pas
als er 4 seconden geen nieuwe waarde voor die instelling kwam, en dan enkel de laatste. Zet je de waarde terug
op wat al op de regelaar staat, dan vervalt de wachtende wijziging. Mislukt het schrijven, dan springt de
waarde terug naar wat de regelaar echt heeft.

## Veiligheid

- Voor elke schrijfactie controleert de app bij de regelaar zelf het interne nummer van de instelling.
- Na het schrijven wordt de waarde teruggelezen. Home Assistant toont pas de nieuwe waarde als de regelaar ze bevestigt.
- Elke wijziging komt in het log van de app en in `/data/schrijflog.jsonl` (oude en nieuwe waarde).
- De verbinding met de KM2 is telkens maar enkele seconden open. Een script of RPT kan dus nog verbinden,
  maar niet op exact hetzelfde moment.

## Versies

- **0.1.2**: wijzigingen worden meteen getoond, gebundeld en zo nodig uitgesteld in plaats van geweigerd; log in Europese tijdnotatie.
- **0.1.1**: warm water (ketel aan/uit) en ketel-bijverwarming toegevoegd, onderlinge controles, log in lokale tijd, `build.yaml` vervangen.
- **0.1.0**: eerste versie.
