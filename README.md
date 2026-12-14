# BitHive

**A local control room for your Bitaxe fleet.** Monitor hashrate, power, temperature, and availability; compare devices; keep a local history; and apply manual pool and operating settings through the miners' existing AxeOS APIs.

[Português do Brasil](README.pt-BR.md)

BitHive is intended for home miners running one or more Bitaxe/ESP-Miner devices on their own network. The initial compatibility target is the owner's **Starminer Bitaxe 601 with customized AxeOS**, alongside official AxeOS. No firmware installation or modification is needed. Read-only monitoring was physically validated on 2026-10-14 against a Starminer reporting GammaV2, board 601a-4, firmware V1.0.1-rc.10. The owner reported working manual frequency, voltage and fan changes on 2026-10-14; automated tuning and restoration still require supervised physical testing.

## Implemented in v0.1

- Register a miner by private IPv4 address or local hostname; automatically use its AxeOS name, and read its model, board, firmware, and MAC when available. Optionally assign a BitHive display name.
- Compare individual hashrate, power, efficiency, chip temperature, hash-error percentage, status, and last successful update. Real fleet totals exclude stale readings and simulated devices. Efficiency uses paired power/hashrate readings rather than averaging device efficiencies.
- Inspect local historical charts with labeled unit scales and reading/timestamp tooltips (hover, touch, or keyboard) for hashrate, power, and chip temperature, plus shares, errors, regulator temperature, uptime, fan speed, and best difficulty when reported.
- Collect metrics independently of browser sessions. A running Node server is required.
- Configure primary and fallback pools, accounts/payout/workers, and passwords using legacy or slot APIs. Payout formats are determined by the pool.
- Manage fleet-wide pool profiles from the sidebar: create, copy collected settings from a Bitaxe, edit and delete. Choose primary or fallback when copying from a Bitaxe. Load a profile into either pool in miner configuration, review the generated worker and password, and apply with readback verification. Profiles save address, port and account without a worker; passwords are never stored. Up to 100 shared profiles.
- Select device-reported frequency/voltage options or acknowledge custom inputs, and use supported automatic/manual fan controls, including the automatic-cooling target temperature (35–66 °C) when firmware reports `temptarget`. Save and load named operating profiles per miner.
- Refresh or configure up to 50 selected miners with an individual result for each. Configuration fields show current values, highlight unsaved edits, and send only edited fields for a single miner.
- Restart an individual miner explicitly from its configuration after saving. Restart commands are audited, serialized with other device work, never automatically retried, and report acknowledgement separately from an observed uptime reset.
- English and complete Brazilian Portuguese UI, persisted language preference, localized numbers and dates.
- Three simulated miners with persisted configuration and explicit demo labels. No hardware, pool connection, or Bitcoin mining is performed in demo mode.
- Local SQLite persistence for readings, events, profiles, and redacted configuration audits.

### Planned, not implemented

Full-range history downsampling, arbitrary pool-slot administration and fallback activation controls, IPv6, custom miner HTTP ports, discovery, authentication/remote access, firmware upgrades, operating-profile deletion, and miner removal are future work. GIF demonstrations will be added to `docs/media/` after real workflows are recorded.

## Requirements

- **Node.js 24 LTS** and its bundled npm. `.nvmrc` is supplied for version managers.
- Git to clone the repository once its URL is assigned.
- macOS or Windows. Use Terminal on macOS or PowerShell/Windows Terminal on Windows. No Unix utilities, global Prisma, Docker, database server, or firmware tooling are required.
- Reachable miners on the same private IPv4 LAN for real monitoring. Hostnames must resolve through the operating system; `.local` resolution depends on local mDNS/Bonjour support. An IP works without mDNS.

Dependencies are installed from npm on first setup. After installation, runtime assets are bundled locally and normal startup does not require internet access. Demo mode is available without physical miners.

## Install and run

The repository URL has not been selected. Once it is available, clone it, enter the existing `bithive` directory, then run:

```sh
npm ci
npm start
```

Open **http://localhost:3080**. Keep the terminal running. Stop with Ctrl+C. Restarting preserves registered devices, profiles, history, and demo configuration.

`npm ci` installs the locked dependencies and generates Prisma Client. `npm start` generates the client, applies committed migrations with `prisma migrate deploy`, compiles TypeScript and the frontend, and launches **one Node.js/Fastify server** that serves both API and UI. Initial database creation is automatic. Startup never uses `migrate dev`, schema resets, or destructive synchronization.

The compiler and Prisma CLI are intentionally installed locally because normal startup uses them. Do not install with `--omit=dev` or suppress installation scripts for this distribution. Startup stops on migration/build failure instead of silently running an outdated application.

### First run

1. Choose **Try demo** to explore without hardware. The three simulated miners are clearly labeled and excluded from real fleet totals; clicking again refreshes them without adding duplicates.
2. Choose **Add miner**, enter its private address, such as `192.168.1.42`, or hostname, such as `bitaxe.local`. Enter a host only, without a URL, path, or port. Identity and the AxeOS name are read before registration completes. Leave the optional display name empty to use the AxeOS name (falling back to model or address when absent).
3. Select the miner's name to open history, reported statistics, operating controls, primary pool settings, and recent audit activity. Historical collection starts at registration; prior firmware history is not imported.
4. Leave fields empty to preserve current values. **Apply & verify** sends a single change and reads state again. A password is never displayed or stored by BitHive and cannot be verified through readback.
5. Select multiple rows to refresh or configure the group. Options shown originate from the opened miner; each target is checked separately and incompatible targets fail individually.
6. Enter a profile name to save current operating settings, including pending edits, for reuse on that miner. Loading a profile only fills the form; applying it is a separate action. Profiles are not certified stable settings.

### Changing miner names

Open a miner's details and use **Miner names**. **BitHive display name** updates only the local label, including while the miner is offline, and records the edit in local history. **AxeOS name (hostname)** changes the actual miner setting through a single `PATCH /api/system` and verifies it by reading the miner again. Use 1–63 letters, numbers, or hyphens, starting and ending with a letter or number; input is normalized to lowercase. Do not include `.local`.

If a miner's IP changes, open **Miner names** and use **Miner address (IP)** followed by **Change address & verify**. BitHive reads the new address first, refuses it if it is already registered or reports a different MAC, then keeps the miner's history, schedules and profiles. Nothing is written to the miner. Demo miners do not offer this.

Changing the AxeOS hostname changes its network name. When a miner was registered by hostname, BitHive resolves and validates its private IPv4 address before the command and retains that IP for verification and subsequent collection. It refuses the change if that IP belongs to another registered miner. Hostname changes are individual actions and cannot be combined with other settings or applied to multiple miners at once. Unsupported firmware disables the hostname control. Unknown outcomes are reported and never automatically retried.

A display label matching the previous AxeOS hostname follows later hostname changes. Custom labels stay as entered; existing registered names are preserved. Demo miners support hostname edits and retain them across restarts. Physical Starminer rename commands have not been tested; the physical-device validation above covers reads only.

### Chart units and power supply estimates

Hashrate charts automatically use TH/s when any reading in the displayed history exceeds 1,000 GH/s. The chart title, Y-axis ruler, tooltip, and accessible readings use the same unit throughout the history; TH/s readings display three decimal places (for example, `1.712 TH/s`). Histories at or below the threshold retain GH/s. Stored data stays in GH/s. Power and temperature hover readings show exactly one decimal place. Best difficulty in miner details uses M/G/T with three decimal places; hover, focus, or tap to inspect the full localized number. If firmware supplies only an already shortened difficulty, the tooltip identifies the expanded value; precision omitted by the firmware cannot be recovered.

The **Power draw** card normally shows online miners' reported power. Enable **Include power supply losses** to show reported watts + estimated supply loss = estimated wall draw, with distinct colors for the loss and total. **Power supply efficiency (%)** defaults to **85%**, an editable assumption rather than a measurement. Estimated wall draw = reported miner power / (efficiency / 100); loss is the difference. At 85%, 56.7 W becomes approximately `56.7 + 10.0 = 66.7 W`. Efficiency must be greater than 0% and at most 100%. The displayed components are rounded consistently to add up.

Click the total wall watts to enter a wattmeter reading for the online fleet, then select **Use reading** (or press Enter). Supply efficiency is calculated as reported miner watts / measured wall watts × 100. A reading must be positive and at least the reported miner power; calibration requires nonzero miner power. The calculated percentage is saved and used for future estimates as miner power changes.

With supply losses enabled, the fleet **Efficiency** card shows wall J/TH by dividing the paired-reading miner efficiency by the supply efficiency fraction. Invalid supply efficiency leaves this value unavailable.

The estimate uses one fleet-wide efficiency assumption. Missing or stale readings are excluded or marked partial, and demo miners remain outside real totals. This option does not change recorded power, miner configuration, device efficiency, or historical charts. The toggle and efficiency are saved in this browser; if browser storage is unavailable, they work for the current session.

## Compatibility and command semantics

The adapter verifies external responses at runtime and detects optional capabilities rather than assuming a device model supports everything. It uses the official system-info, optional ASIC-info, and settings endpoints. If usable frequency/voltage choices are unavailable, those controls stay read-only. Monitoring can continue with partial metrics.

Official AxeOS is supported through the reviewed API contract, including legacy flat primary-pool fields and modern primary pool slots. Read-only monitoring and capability detection were **validated on a physical Starminer 601** on 2026-10-14 (reported model GammaV2, board 601a-4, firmware V1.0.1-rc.10), including registration and local metric persistence. The owner reported working manual frequency, voltage and fan changes on 2026-10-14; automatic tuning and restoration have not been independently validated on hardware. A version or model name alone does not guarantee compatibility. See [API evidence and implementation decisions](docs/IMPLEMENTATION.md) for the inspected sources and limitations. When reporting a problem, include model/board and firmware versions, sanitized field names, and the failed action. Never upload passwords or full device dumps containing secrets.

Results distinguish **verified**, **not verified**, **unknown outcome**, and **failed**. Verification proves that the device reports the requested public values; it does not prove sustained hashrate, safety, stability, actual payout, or that a firmware restart is unnecessary. Acknowledged writes that do not appear in the subsequent response remain unverified. If a request times out, it is not retried automatically. Check AxeOS before sending it again. Some firmware may require a later restart; use the explicit Restart miner button after saving.

Modern pool edits preserve the active primary slot's validated fields and existing password when left blank. Other pool slots are not modified. Only supported settings are exposed: BitHive never disables thermal protections or changes firmware. API read access to a field is not proof of write capability; unsupported writes are detected through failure/readback.

## Architecture

```text
Browser: React + TypeScript + Vite + i18next
                    |
Local Fastify server: routes -> fleet service -> device adapters -> AxeOS HTTP
                                  |
                           Prisma -> SQLite
                                  |
                         background collector
```

`src/server/app.ts` owns API routing and browser request checks. Adapters normalize validated responses and map settings. The service serializes per-device work, caps concurrency at four, and manages configuration verification. The collector operates with no browser dependency. Persistence and retention live separately. Shared types and calculations are in `src/shared`. React renders comparison, history, manual control, and feedback without remote runtime assets.

Responsive devices are sampled approximately every 15 seconds; unavailable devices back off up to five minutes. Five-second timeouts apply to each HTTP request (a reading may make two), and response sizes are bounded. A failed observation immediately becomes stale; three consecutive failures mark a device offline. Readings older than 90 seconds are also stale. Old values remain visible with their last successful timestamp but do not contribute to current totals. Collection pauses when the machine sleeps or the server stops.

The server binds to `127.0.0.1`. Origin/Host validation and a custom write header protect local browser writes. There is no remote-access or user-account feature. Device traffic is HTTP on port 80, restricted to RFC1918 IPv4 addresses; hostname resolutions are validated and pinned for each request. Pool hostnames are sent as miner configuration and are not contacted by BitHive.

## Local data, backups, and upgrades

By default all application data is in **`data/bithive.db` inside the repository**. This directory and SQLite side files are ignored by Git. Pool passwords are sent directly to the miner, then discarded; only a `passwordChanged` marker is recorded. Local database files can still contain payout/account identifiers and should be treated as personal data.

Optional environment variables (no configuration file is required):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3080` | Production server port |
| `BITHIVE_DATA_DIR` | `<project>/data` | Directory for the SQLite database |

For an override, set variables using your shell's normal syntax before `npm start`. Development uses backend port 3080 and frontend port 5173; keep the default backend port in development.

To back up, stop BitHive with Ctrl+C and copy the **entire data directory** to a protected location. To restore, stop the app and replace that directory from the backup, then start normally. Do not copy a live SQLite file as a backup. Keep data outside the checkout with `BITHIVE_DATA_DIR` if replacing the whole project folder.

To upgrade: stop the server, back up data, update the source, run `npm ci`, then `npm start`. Committed migrations are applied in order and existing data is preserved. If deployment fails, stop and inspect the error; do not reset the database. Future destructive schema changes require explicit upgrade/migration planning.

Retention runs at startup and roughly hourly: metrics **30 days**, connection/action events **90 days**, configuration audits **365 days**. Profiles and device registrations remain. History requests allow 1–720 hours and return at most the latest **1,000 samples**, plus the latest 100 events and 100 configuration changes. Charts may therefore show only the recent part of a long selected period. Missing observations and large collection gaps break chart lines.

## Development and verification

```sh
npm ci
npm run dev
```

Open http://localhost:5173. The Node collector/API runs at 3080 and Vite proxies `/api` requests. Development also deploys committed migrations automatically.

```sh
npm test
npm run typecheck
npm run lint
npm run check:translations
npm run build
npx playwright install chromium
npm run test:e2e
```

Vitest tests device normalization, capabilities, calculations, concurrency, demo behavior, UI flows, error paths, database migration idempotence, retention, API validation, command uncertainty, redaction, profiles, and background collection. Integrations use isolated temporary SQLite databases. The Playwright smoke test starts the normal production server against an isolated temporary database and exercises demo registration, detail, configuration readback, language persistence, and mobile layout. No tests need internet access or physical miners once dependencies and the Playwright browser are installed.

Every new feature requires meaningful passing unit tests. Use `npm run test:watch` during development. GitHub Actions is configured to run the checks on macOS and Windows with Node 24; hosted workflow execution occurs after the repository is published.

Schema contributors can use `npm run db:dev` to create a migration, preferably against an isolated `BITHIVE_DATA_DIR`. Commit schema, migration SQL, and lockfile changes together. Use `npm run db:migrate` only to deploy existing committed migrations. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Troubleshooting

| Symptom | What to check |
|---|---|
| Wrong Node version | Install Node 24 LTS, reopen the terminal, and rerun `npm ci`. |
| Installation cannot reach npm | Check your internet/proxy for initial setup; runtime assets need no CDN. |
| Port 3080 in use | Stop the other process or set `PORT` for production. |
| Miner cannot be registered | Confirm its private IP, power, same-LAN reachability, and system-info endpoint in AxeOS. Try IP instead of `.local`. |
| Starminer fields differ | Monitoring tolerates missing fields; unknown operating options remain read-only. Provide sanitized firmware/model information for adapter updates. |
| Configuration is not verified | Reopen AxeOS and inspect actual state; allow firmware to settle. Never assume a timeout means nothing changed. |
| Manual fan field disabled | Select manual cooling first. Firmware must expose manual fan settings. |
| Target temperature field disabled | Select automatic cooling first. Firmware must report `temptarget`; older or custom firmware may not. |
| Empty charts | Keep the server running for at least two samples; select a period containing observations. |
| Stale or offline values | Last successful data remains visible. Check power/network and backoff; use a manual refresh after recovery. |
| Migration error | Check write access and free disk space, stop duplicate servers, and preserve a backup. Do not reset user data. |
| Browser test cannot launch | Run `npx playwright install chromium` once. |

## Contributing, translations, and license

Read [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md). User-facing text lives in `src/web/locales/en.json` and `pt-BR.json`; update both languages and preserve interpolation names. Dates and numbers use the selected locale. Do not embed device-provided HTML.

This source tree is prepared for a public open-source repository, but **no open-source license or repository URL has been selected**. `UNLICENSED` in package metadata documents this pending status; it does not grant redistribution rights. The owner must choose a license before open-source publication. No GitHub repository or publication is created by this implementation.


## Automatic tuning (demonstration enabled)

Open a miner’s details and **Automatic tuning**. The server owns the run; closing the browser does not interrupt it. Only one miner can tune at a time, and other fleet monitoring continues. Keep the server awake, running and connected: it cannot recover a miner while the host is asleep or unreachable.

Frequency and voltage bounds prefill from the minimum and maximum options reported by AxeOS; custom current settings do not extend those bounds. If options are unavailable, bounds stay empty. The editable setup defaults are 25 MHz frequency steps, 10 mV voltage steps, 2% maximum hash error, 65°C ASIC and 85°C VRM temperature limits. Review these values for each device before starting; they are setup defaults rather than validated hardware limits. Choose firmware automatic fans or a fixed percentage. Complete mode, 120-second stabilization, 300-second measurement and 5% hashrate tolerance are defaults. The preview shows actual grid endpoints (`minimum + n × step`) and a conservative maximum active-duration estimate including all confirmation fallbacks, writes and bounded recoveries; manual pauses and host downtime are unbounded. Expected hashrate comes from supported firmware telemetry (GH/s converted to TH/s), or your TH/s reference scaled by actual MHz. Each result records its source.

The original frequency, voltage and fan profile must pass baseline observation before the sweep begins. Each candidate is verified by readback and monitored every five seconds. Stabilization is excluded from time-weighted measurement averages; J/TH is average watts divided by average TH/s. Three consecutive errors above the limit, a completed average above the limit, or insufficient completed expected-hashrate attainment fail a candidate. Pool rejects use share-counter deltas, are informational and show unavailable without submitted shares. A counter reset invalidates the measurement.

Frequency increases within each voltage sweep; voltage increases between sweeps. A failed candidate ends its sweep and triggers verified stable-profile recovery and stabilization. Complete mode restarts at minimum frequency; fast mode retests the preceding sweep’s last passing frequency, or minimum if none passed. Both winner rankings use deterministic efficiency/hashrate and voltage/frequency tie breaks. Each distinct provisional winner needs fresh stabilization and triple-duration confirmation; failed confirmations fall back through eligible candidates. Fast results are **best among tested configurations**. Neither mode establishes a global optimum or long-term stability.

**Pause** restores originals, preserves the search position and repeats the interrupted candidate on **Resume**. **Stop** restores originals and ends the run. Completion restores originals; **Apply confirmed winner** is a separate explicit action. Paused runs retain the single tuning slot and block manual settings until stopped. Reboots, lost connections, missing telemetry and monitoring gaps invalidate interrupted candidates. Recovery has a 120-second reconnection/verification deadline; verified recovery stabilization is separate. External settings or firmware changes pause for review. Temperature limits and firmware/hardware faults stop the entire run; recovery never raises voltage after a safety stop and never clears firmware protection. A prominent **Recovery required** state retains ownership when restoration cannot be verified. Server restarts invalidate interrupted attempts, attempt original restoration and pause for manual resume. Candidate commands are never automatically replayed after uncertain outcomes.

Runs, immutable configurations, attempts, samples, original/stable checkpoints, deadlines and command-audit links persist in SQLite through committed migrations. Results and summaries survive ordinary metric retention. Device-scoped APIs are `/api/devices/:id/tuning` (GET list / POST `{requestKey, config}`), `/:runId` (progress), `/:runId/results?offset=0&limit=100` (maximum 200), `/:runId/pause`, `/resume`, `/stop` (POST `{}`), and `/:runId/apply` (POST `{category: "hashrate" | "efficiency"}`). Starts are idempotent per device/key; reusing a key with different settings returns a conflict.

Physical automatic tuning is opt-in for each run. Enable the acknowledgement switch in Automatic tuning after verifying manual frequency, voltage and fan changes on the selected miner and reviewing its limits. The owner reported working manual writes on 2026-10-14; automated sweeps and restoration have been tested with an injected transport, not independently validated on physical hardware. Acknowledgement is stored with the device-scoped run and authorizes its background writes and restart recovery. It is required again for each new run and cannot be enabled by an adapter alone. Missing required telemetry or write capabilities blocks a start. Every candidate and confirmed-winner write must match the configured grid and fan policy; recovery targets must match the saved original or stable profile. Firmware changes block all physical writes, including restoration, and can require manual recovery. Firmware protections remain active; no OC/protection flag is written. Telemetry mappings were checked against upstream [ESP-Miner OpenAPI](https://github.com/bitaxeorg/ESP-Miner/blob/master/main/http_server/openapi.yaml) and [system telemetry implementation](https://github.com/bitaxeorg/ESP-Miner/blob/master/main/http_server/system_api_json.c). Tests use demonstration/simulated miners and temporary databases; they never access physical miners.

Manual custom values: in Configuration, enable the risk acknowledgement to replace frequency/voltage presets with whole-number MHz/mV inputs. Blank fields keep current settings. Disabling the switch discards custom drafts; loading a custom saved profile requires acknowledgement again. Each custom request carries its own acknowledgement, recorded in the audit and never forwarded to AxeOS. Values must be positive integers within the API representation (1–65535); this is not a safe hardware operating range. Capability checks, serialized writes and readback remain active. The switch does not change AxeOS OC mode or firmware protections. The owner reported working manual writes; this is not independent validation of automatic sweeps or recovery.

When `actualFrequency` is missing, Start tuning reports that specific field and offers a separate acknowledgement button to use the configured frequency for the run. Accepting does not start a run; review the limits and press Start tuning again. This choice is persisted for candidates, reference-hashrate scaling, confirmation, resume and restart recovery. Samples record the frequency and its source; the selected run displays a configured-frequency notice. Configured frequency is not independent verification of the applied ASIC clock and cannot detect ramping or throttling through `actualFrequency`. Missing temperatures, power, hashrate, error rate, uptime or required expected hashrate still block tuning. Upstream ESP-Miner exposes `actualFrequency` from `POWER_MANAGEMENT_MODULE.actual_frequency` in its [system API implementation](https://github.com/bitaxeorg/ESP-Miner/blob/master/main/http_server/system_api_json.c); the owner’s V1.0.1-rc.10 devices omit this field.

### Primary and fallback pool profiles

In **Pool profiles**, choose **Pool to copy → Primary pool / Fallback pool** before choosing a Bitaxe. Both sources save the same portable address/port/account profile; the copied suffix after the last dot is treated as a worker and removed. In miner configuration, **Load pool profile** fills the primary draft and **Load fallback pool profile** fills the fallback draft. Review the generated worker and password, then **Apply & verify**. Passwords are not saved in profiles.

Legacy fallback fields and distinct reported secondary slots are supported; slot writes preserve validated connection metadata and passwords when omitted. A missing, unknown or aliased fallback slot leaves fallback controls disabled. BitHive does not select new slot indexes, enable forced fallback, or switch active pools. Verification confirms reported configuration, not a successful failover. Custom Starminer fallback writes still need independent physical validation; development tests use fixtures and simulated miners only.

### Saving settings and restarting

Configuration controls are prefilled from the latest reading. An amber border and unsaved-field count mark edits; reverting a value clears its mark. **Discard edits** restores the current reading. Background refreshes update untouched fields and preserve edits. Passwords remain blank because AxeOS does not return them; a blank password preserves the current secret.

**Apply & verify** sends edited settings and checks readback. A verified configuration does not prove that settings are active on firmware requiring a reboot. After saving, use **Restart miner** for the miner whose details are open. Save or discard edits first. Restart pauses mining briefly, is blocked during an active tuning run, and has a persisted 30-second cooldown to prevent duplicate commands. An acknowledgement means the command was received; BitHive reports an observed restart only after a lower uptime reading. Lost acknowledgements remain uncertain and are never automatically retried.

Restart uses the official `POST /api/system/restart` route with both JSON and legacy plain-text acknowledgements. Custom Starminer restart compatibility still requires independent physical validation; development tests use simulated miners and fixtures.

### Worker names in pool profiles

Profiles store **Payout address / account (without worker)**. When copying a Bitaxe’s primary or fallback configuration, the suffix after the last dot is removed; review the resulting account, especially when the account itself contains dots. Dotted account names entered in the new account field are preserved exactly on subsequent saves.

Loading a profile derives the worker from the miner’s reported AxeOS hostname, lowercased with all whitespace removed: `Living Room AXE` becomes `livingroomaxe`, producing `account.livingroomaxe`. The generated username is read-only while that profile is selected. Clearing the profile selection returns to manual username editing. The local BitHive display label is never used; an absent AxeOS hostname blocks profile loading.

For selected batches, each miner’s username is resolved from a fresh AxeOS reading inside its existing serialized configuration workflow. The frontend sends account bases rather than copying the focused miner’s worker to other miners. Primary and fallback workers follow the same rule. A miner with no hostname is rejected individually without a configuration write.

Legacy stored profiles are read as account-only profiles by removing their last worker suffix. Reading does not modify those stored payloads; saving again writes the new account-only format. No database migration or miner reconfiguration is performed automatically.

Fleet contains fleet dashboards and batch configuration. Open a miner for its own dashboard and controls; configuration and autotuning start closed and load on demand. Activity lets you choose a miner, category and time range, with 20 audit entries per page. Charts start with one hour and one metric.

Reorder Your miners using the grip beside each row (drag, touch, or focus the grip and press Up/Down). The order is stored in this browser and survives fleet polling and reloads. With a status filter active, hidden miners retain their positions.

Miner details show status, hashrate (including firmware averages), power, efficiency, chip/VRM temperatures and hash errors first; input voltage and last update follow with hardware facts. Temperature colors interpolate between display reference anchors: chip 40/55/65/75°C and VRM 45/65/85/105°C (low/mid/high/danger). The danger anchors reference upstream ESP-Miner THROTTLE_TEMP and TPS546_THROTTLE_TEMP in `main/tasks/power_management_task.c`; intermediate anchors are UI reference choices, not firmware-reported limits. Firmware variants may differ. No device protection or tuner setting changes. Missing/negative temperature readings are neutral; stale temperatures are desaturated and marked with a dashed border.

Miner details show live fan duty (`fanspeed`, 0–100%) together with RPM; the fleet list shows the same duty in a Fan speed column, with RPM on hover. This comes from firmware telemetry, including automatic cooling; the saved manual fan setting is never substituted. Missing or invalid duty readings show “—”.

### Fleet pool groups and history

The Fleet page groups miners by pool endpoint, port and payout account, independently of the worker suffix. Matching saved profiles supply group names; unmatched endpoints (including local solo pools) still receive their own group. Expand or collapse each group to see miners, hashrate, power and online counts. **All miners** restores the flat list for reordering across groups. Group checkboxes retain selections made in other groups.

Pool selection uses the read-only `isUsingFallbackStratum` report, including reported primary/secondary slots. Missing selection telemetry and stale/offline readings are labeled configured/last known, with active pool unconfirmed. No pool mode is guessed from a hostname, port, profile name or custom firmware brand.

**Fleet history** offers hour/day/week ranges: summed hashrate and device-reported power, plus chip and VRM temperature overlays with consistent colors per miner. Hover, tap or use arrow keys to inspect a sample. Temperature legend buttons show/hide a miner on both temperature charts without changing totals. Simulated and real histories are separate. Totals sum available bucket averages; tooltips report contributor counts so partial totals are explicit. Missing buckets remain gaps. Miner history also offers **VRM temperature** in **Chart metric**.

## Scheduled operating profiles

Open **Schedules** to build a weekly timetable. Save operating profiles in each miner’s configuration first, then select miners and assign each miner’s own profile to every change point. Profiles contain frequency, core voltage, and fan settings only. A period lasts until the next change, including overnight and across the week. One miner may belong to only one enabled schedule.

New schedules start disabled. Review exact settings before enabling; acknowledge custom frequency/voltage values per miner. Changing assigned settings invalidates that acknowledgment. Enabling or saving an enabled timetable applies the current period on the next scheduler cycle (five seconds, plus device queue/network time). Disabling or deleting leaves miner settings in place.

The BitHive server and its host computer must remain running and awake; browser tabs may be closed. After downtime or reconnection, only the currently relevant profile is applied. Manual operating changes, including explicit application of a tuning winner, override scheduling until the next transition; pool-only edits do not. Active tuning/recovery retains device ownership. Firmware protection and hardware faults block scheduled writes.

Every attempted command is durably claimed before dispatch and is never automatically replayed. Uncertain outcomes are checked through reads only; unresolved uncertainty is visible in the schedule status. Activity → Scheduled profile changes retains schedule, period, profile, and outcome for 90 days, including after schedule deletion.

Each schedule stores its IANA timezone. Repeated daylight-saving times run once at their first occurrence; nonexistent local times move to the first valid instant afterward. Schedules, assignments, acknowledgments, overrides, and execution claims persist through committed database migrations. The schedule APIs are `/api/schedules` (GET/POST), `/:id` (GET/POST update), and `/:id/enable`, `/disable`, `/delete` (POST `{}`). Limits are 100 schedules, 32 change points, and 500 miners per schedule. Incomplete drafts can be saved but cannot be enabled.

Fan RPM is also available in each miner’s **Chart metric** selector for hour/day/week histories. The existing 15-second collection now persists firmware-reported `fanrpm`; older samples and unsupported firmware stay unavailable. Zero readings remain zero, and collection gaps break the line. Charts show bucket averages, which may smooth short drops; RPM alone does not confirm a fan failure. RPM history begins after installing this update and follows the 30-day metric retention.
