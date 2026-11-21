import { recordManualScheduleOverride } from './schedule-repository.js';
import type { Device } from '@prisma/client';
import { grid, profileSchema, tuningConfigSchema, tuningTelemetryFailure, type TuningProfile } from '../shared/tuning.js';
import type { Reading } from './adapter.js';
import { Prisma, type PrismaClient } from '@prisma/client';
import { type Settings, type ActionResult, type RestartResult, addressSchema, settingsSchema, displayNameSchema } from '../shared/domain.js';
import { AxeAdapter, type MinerAdapter, validateCapabilities, validateTuningCapabilities } from './adapter.js';
import { DemoAdapter } from './demo.js';
import { Limiter, DeviceLocks } from './concurrency.js';
import { AppError } from './errors.js';
import { poolAccountsSchema, poolUserForAccount, type PoolAccounts } from '../shared/pool-profiles.js';
import { persistReading, snapshotOf, view } from './repository.js';

export class FleetService {
  private limiter = new Limiter(4);
  private locks = new DeviceLocks();
  constructor(public db: PrismaClient, private hardware: MinerAdapter = new AxeAdapter(), private demo = new DemoAdapter()) {}
  private async device(id: string) {
    const device = await this.db.device.findUnique({ where: { id } });
    if (!device) throw new AppError('notFound', 404);
    return device;
  }
  async list() { return (await this.db.device.findMany({ orderBy: { createdAt: 'asc' }, take: 500 })).map(view); }
  async register(address: string, name?: string) {
    address = addressSchema.parse(address);
    return this.limiter.run(async () => {
      if (await this.db.device.count() >= 500) throw new AppError('fleetLimit');
      if (await this.db.device.findUnique({ where: { address } })) throw new AppError('duplicateDevice', 409);
      const reading = await this.hardware.read(address);
      const displayName = name?.trim() ? displayNameSchema.parse(name) : (reading.snapshot.hostname?.trim() || reading.snapshot.model?.trim() || address).slice(0, 80);
      try {
        const device = await this.db.device.create({ data: { address, name: displayName } });
        await persistReading(this.db, device, reading.snapshot);
        return view(await this.device(device.id));
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new AppError('duplicateDevice', 409);
        throw error;
      }
    });
  }
  async renameDisplayName(id: string, name: string) {
    name = displayNameSchema.parse(name);
    return this.locks.run(id, async () => {
      const device = await this.device(id);
      const [updated] = await this.db.$transaction([
        this.db.device.update({ where: { id }, data: { name } }),
        this.db.configChange.create({ data: { deviceId: id, before: JSON.stringify({ displayName: device.name }), requested: JSON.stringify({ displayName: name }), after: JSON.stringify({ displayName: name }), result: 'verified' } }),
        this.db.event.create({ data: { deviceId: id, kind: 'renamed' } }),
      ]);
      return view(updated);
    });
  }
  /**
   * Re-points an existing miner at a new address while keeping its history.
   * The new address must answer as a miner and, when both sides report a MAC,
   * as the same physical device. Nothing is written to the miner.
   */
  async changeAddress(id: string, input: string) {
    const address = addressSchema.parse(input);
    return this.locks.run(id, () => this.limiter.run(async () => {
      const device = await this.device(id);
      if (device.demo) throw new AppError('invalidInput');
      if (address === device.address) throw new AppError('addressUnchanged');
      const existing = await this.db.device.findUnique({ where: { address } });
      if (existing && existing.id !== id) throw new AppError('duplicateDevice', 409);
      if (await this.db.tuningRun.findFirst({ where: { deviceId: id, activeSlot: 1 } })) throw new AppError('tuningOwnsDevice', 409);
      const reading = await this.hardware.read(address);
      const known = snapshotOf(device)?.mac?.toLowerCase();
      const found = reading.snapshot.mac?.toLowerCase();
      if (known && found && known !== found) throw new AppError('differentMiner', 409);
      let updated: Device;
      try {
        [updated] = await this.db.$transaction([
          this.db.device.update({ where: { id }, data: { address } }),
          this.db.configChange.create({ data: { deviceId: id, before: JSON.stringify({ address: device.address }), requested: JSON.stringify({ address }), after: JSON.stringify({ address }), result: 'verified' } }),
          this.db.event.create({ data: { deviceId: id, kind: 'addressChanged' } }),
        ]);
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new AppError('duplicateDevice', 409);
        throw error;
      }
      await persistReading(this.db, updated, reading.snapshot);
      return view(await this.device(id));
    }));
  }
  async enableDemo() {
    for (let index = 1; index <= 3; index++) {
      const address = `demo-${index}`;
      const device = await this.db.device.upsert({ where: { address }, create: { address, name: `Bitaxe ${index}`, demo: true }, update: {} });
      await this.poll(device.id);
    }
    return this.list();
  }
  async poll(id: string) {
    return this.locks.run(id, () => this.limiter.run(async () => {
      const device = await this.device(id);
      const adapter: MinerAdapter = device.demo ? this.demo : this.hardware;
      if (device.demo) {
        const previous = snapshotOf(device);
        if (previous) this.demo.restore(device.address, previous.settings);
      }
      try {
        const reading = await adapter.read(device.address);
        await persistReading(this.db, device, reading.snapshot);
        return { id, result: 'refreshed' } as ActionResult;
      } catch {
        const failures = device.failures + 1;
        await this.db.$transaction([
          this.db.device.update({ where: { id }, data: { failures, nextPoll: new Date(Date.now() + Math.min(300000, 15000 * 2 ** Math.min(failures, 5))) } }),
          ...(device.failures === 0 ? [this.db.event.create({ data: { deviceId: id, kind: 'disconnected' } })] : []),
        ]);
        return { id, result: 'rejected', reason: 'deviceUnavailable' } as ActionResult;
      }
    }));
  }
  async restart(id: string): Promise<RestartResult> {
    return this.locks.run(id, () => this.limiter.run(async () => {
      const device = await this.device(id);
      if (await this.db.tuningRun.findFirst({ where: { deviceId: id, activeSlot: 1 } })) throw new AppError('tuningOwnsDevice', 409);
      if (await this.db.event.findFirst({ where: { deviceId: id, kind: 'restartRequested', timestamp: { gt: new Date(Date.now() - 30000) } } })) throw new AppError('restartCooldown', 409);
      const adapter = device.demo ? this.demo : this.hardware;
      if (!adapter.restart) throw new AppError('unsupported');
      if (device.demo && snapshotOf(device)) this.demo.restore(device.address, snapshotOf(device)!.settings);
      const before = await adapter.read(device.address);
      await persistReading(this.db, device, before.snapshot);
      // Persist intent before sending: a crash or lost acknowledgement must not cause an automatic replay.
      await this.db.event.create({ data: { deviceId: id, kind: 'restartRequested' } });
      let result: RestartResult['result'] = 'acknowledged';
      try { await adapter.restart(device.address); }
      catch (error) { result = error instanceof AppError && ['unsupported', 'deviceRejected'].includes(error.code) ? 'rejected' : 'unknown'; }
      let reachable = false;
      try {
        const after = await adapter.read(device.address);
        reachable = true;
        if (result !== 'rejected' && before.snapshot.uptime !== undefined && after.snapshot.uptime !== undefined && after.snapshot.uptime < before.snapshot.uptime) result = 'restarted';
        await persistReading(this.db, device, after.snapshot);
      } catch {
        await this.db.device.update({ where: { id }, data: { failures: { increment: 1 }, nextPoll: new Date(Date.now() + 5000) } });
      }
      await this.db.event.create({ data: { deviceId: id, kind: `restart${result[0].toUpperCase()}${result.slice(1)}` } });
      return { id, result, reachable };
    }));
  }
  async configure(id: string, input: Settings, customValuesAcknowledged = false, accounts?: PoolAccounts, scheduled?: { prepare: (reading: Reading) => Promise<void> }): Promise<ActionResult> {
    const poolAccounts = accounts === undefined ? undefined : poolAccountsSchema.parse(accounts);
    const baseSettings = poolAccounts && !Object.keys(input).length ? {} : settingsSchema.parse(input);
    if (poolAccounts && (baseSettings.hostname !== undefined || (poolAccounts.primary !== undefined && baseSettings.stratumUser !== undefined) || (poolAccounts.fallback !== undefined && baseSettings.fallbackStratumUser !== undefined))) throw new AppError('invalidInput');
    let settings = baseSettings;
    return this.locks.run(id, () => this.limiter.run(async () => {
      let device = await this.device(id);
      if (await this.db.tuningRun.findFirst({ where: { deviceId: id, activeSlot: 1 } })) throw new AppError('tuningOwnsDevice', 409);
      const adapter: MinerAdapter = device.demo ? this.demo : this.hardware;
      if (device.demo && snapshotOf(device)) this.demo.restore(device.address, snapshotOf(device)!.settings);
      // Hostname changes can invalidate the old mDNS address. Resolve it once,
      // then keep the validated IP for dispatch, verification, and future polls.
      if (settings.hostname !== undefined && adapter.stableAddress) {
        const address = await adapter.stableAddress(device.address);
        if (address !== device.address) {
          const existing = await this.db.device.findUnique({ where: { address } });
          if (existing && existing.id !== id) throw new AppError('duplicateDevice', 409);
          device = await this.db.device.update({ where: { id }, data: { address } });
        }
      }
      // Read immediately before writing so capability checks and pool slots are current.
      const before = await adapter.read(device.address);
      if (poolAccounts) {
        try {
          settings = { ...baseSettings,
            ...(poolAccounts.primary !== undefined ? { stratumUser: poolUserForAccount(poolAccounts.primary, before.snapshot.hostname) } : {}),
            ...(poolAccounts.fallback !== undefined ? { fallbackStratumUser: poolUserForAccount(poolAccounts.fallback, before.snapshot.hostname) } : {}),
          };
        } catch (error) { throw new AppError(error instanceof Error ? error.message : 'poolWorkerInvalid'); }
      }
      validateCapabilities(settings, before.snapshot, customValuesAcknowledged);
      if (scheduled) {
        await scheduled.prepare(before);
        if (Object.entries(settings).every(([key, value]) => before.snapshot.settings[key as keyof typeof before.snapshot.settings] === value)) {
          await persistReading(this.db, device, before.snapshot);
          return { id, result: 'verified' };
        }
      } else if (['frequency', 'coreVoltage', 'autofanspeed', 'manualFanSpeed'].some(key => key in settings)) {
        await recordManualScheduleOverride(this.db, id);
      }
      const { stratumPassword, fallbackStratumPassword, ...publicSettings } = settings;
      const audit = await this.db.configChange.create({ data: { deviceId: id, before: JSON.stringify(before.snapshot.settings),
        requested: JSON.stringify({ ...publicSettings, ...(customValuesAcknowledged ? { customValuesAcknowledged: true } : {}), ...(stratumPassword !== undefined ? { passwordChanged: true } : {}), ...(fallbackStratumPassword !== undefined ? { fallbackPasswordChanged: true } : {}) }), result: 'unknown' } });
      let result: ActionResult['result'];
      let after: string | undefined;
      let acknowledged = false;
      try { await adapter.patch(device.address, settings, before, customValuesAcknowledged); acknowledged = true; } catch { /* Never replay a write with an unknown outcome. */ }
      try {
        const reading = await adapter.read(device.address);
        after = JSON.stringify(reading.snapshot.settings);
        const matches = Object.entries(publicSettings).every(([key, value]) => reading.snapshot.settings[key as keyof typeof publicSettings] === value);
        result = matches && stratumPassword === undefined && fallbackStratumPassword === undefined ? 'verified' : acknowledged ? 'unverified' : 'unknown';
        await persistReading(this.db, device, reading.snapshot);
      } catch {
        result = 'unknown';
        await this.db.$transaction([
          this.db.device.update({ where: { id }, data: { failures: { increment: 1 }, nextPoll: new Date(Date.now() + 30000) } }),
          ...(device.failures === 0 ? [this.db.event.create({ data: { deviceId: id, kind: 'disconnected' } })] : []),
        ]);
      }
      await this.db.$transaction([
        this.db.configChange.update({ where: { id: audit.id }, data: { result, after } }),
        this.db.event.create({ data: { deviceId: id, kind: result } }),
      ]);
      return { id, result };
    }));
  }
  // Uses the same lock and concurrency budget as collection and manual controls.
  async withTuningDevice<T>(id: string, work: (device: Device, adapter: MinerAdapter, reading: Reading) => Promise<T>) {
    return this.locks.run(id, () => this.limiter.run(async () => {
      const device = await this.device(id);
      const adapter = device.demo ? this.demo : this.hardware;
      if (device.demo && snapshotOf(device)) this.demo.restore(device.address, snapshotOf(device)!.settings);
      const reading = await adapter.read(device.address);
      await persistReading(this.db, device, reading.snapshot);
      return work(device, adapter, reading);
    }));
  }
  async tuningWrite(id: string, runId: string, input: TuningProfile, purpose: string, noVoltageIncrease = false, expectedBefore?: TuningProfile, attemptId?: string) {
    const profile = profileSchema.parse(input);
    return this.withTuningDevice(id, async (device, adapter, before) => {
      const owner = await this.db.tuningRun.findFirst({ where: { id: runId, deviceId: id, activeSlot: 1 } });
      if (!owner) throw new AppError('tuningOwnsDevice', 409);
      if (!adapter.patchTuning) throw new AppError('tuningNotValidated');
      const limits = tuningConfigSchema.parse(JSON.parse(owner.config));
      const progress = JSON.parse(owner.state);
      if (!device.demo) {
        if (limits.physicalTuningAcknowledged !== true) throw new AppError('physicalTuningAcknowledgementRequired');
        if (!before.snapshot.firmware || before.snapshot.firmware !== progress.firmware) throw new AppError('firmwareChanged');
        validateTuningCapabilities(profile, before.snapshot);
      }
      if (purpose === 'recovery') {
        const targets = [progress.original, progress.stable].filter(Boolean) as TuningProfile[];
        if (!targets.some(target => Object.entries(profile).every(([key, value]) => target[key as keyof TuningProfile] === value))) throw new AppError('unsupportedProfile');
      } else if (!grid(limits.frequency).includes(profile.frequency) || !grid(limits.voltage).includes(profile.coreVoltage)
        || profile.autofanspeed !== (limits.fan.mode === 'automatic' ? 1 : 0)
        || profile.manualFanSpeed !== (limits.fan.mode === 'fixed' ? limits.fan.percentage : progress.original.manualFanSpeed)) throw new AppError('unsupportedProfile');
      const snapshot = before.snapshot;
      const fault = snapshot.hardwareFault || snapshot.firmwareProtection;
      const hot = (snapshot.temp ?? 0) >= limits.maxAsicTemperature || (snapshot.vrTemp ?? 0) >= limits.maxVrmTemperature;
      if (purpose !== 'recovery') {
        if (snapshot.firmware !== progress.firmware) throw new AppError('firmwareChanged');
        if (progress.uptime !== null && snapshot.uptime !== undefined && snapshot.uptime < progress.uptime || (snapshot.resetReason ?? null) !== progress.resetReason) throw new AppError('reboot');
        if (fault || hot) throw new AppError(hot ? 'temperature' : 'hardwareFault');
        const missing = tuningTelemetryFailure(snapshot, limits);
        if (missing) throw new AppError(missing);
      }
      noVoltageIncrease ||= Boolean(fault || hot);
      if (expectedBefore && !Object.entries(expectedBefore).every(([key, value]) => before.snapshot.settings[key as keyof TuningProfile] === value)) throw new AppError('externalChange', 409);
      if (noVoltageIncrease && (before.snapshot.settings.coreVoltage === undefined || profile.coreVoltage > before.snapshot.settings.coreVoltage)) throw new AppError('unsafeRecovery');
      if (purpose === 'applyWinner') await recordManualScheduleOverride(this.db, id);
      const checkpoint = await this.db.tuningCheckpoint.create({ data: { runId, profile: JSON.stringify(profile), purpose, status: 'intended' } });
      const audit = await this.db.configChange.create({ data: { deviceId: id, before: JSON.stringify(before.snapshot.settings), requested: JSON.stringify({ ...profile, ...(limits.configuredFrequencyAcknowledged === true ? { configuredFrequencyAcknowledged: true } : {}), ...(!device.demo ? { physicalTuningAcknowledged: true } : {}) }), result: 'unknown' } });
      await this.db.tuningCheckpoint.update({ where: { id: checkpoint.id }, data: { auditId: audit.id } });
      if (attemptId) await this.db.tuningAttempt.update({ where: { id: attemptId }, data: { auditId: audit.id } });
      let acknowledged = false;
      try { await adapter.patchTuning(device.address, profile, before); acknowledged = true; } catch { /* Never replay uncertain candidate writes. */ }
      let result: ActionResult['result'] = 'unknown';
      let after: Reading | null = null;
      try {
        after = await adapter.read(device.address);
        const matches = Object.entries(profile).every(([key, value]) => after!.snapshot.settings[key as keyof TuningProfile] === value);
        result = matches ? 'verified' : acknowledged ? 'unverified' : 'unknown';
        await persistReading(this.db, device, after.snapshot);
      } catch { /* Unknown remains unknown until a separate recovery action. */ }
      await this.db.$transaction([
        this.db.configChange.update({ where: { id: audit.id }, data: { result, after: after ? JSON.stringify(after.snapshot.settings) : null } }),
        this.db.tuningCheckpoint.update({ where: { id: checkpoint.id }, data: { status: result } }),
      ]);
      return { result, auditId: audit.id, snapshot: after?.snapshot ?? null };
    });
  }
  async batch(ids: string[], action: 'refresh' | 'configure', settings?: Settings, customValuesAcknowledged = false, poolAccounts?: PoolAccounts) {
    return Promise.all(ids.map(async id => {
      try { return action === 'refresh' ? await this.poll(id) : await this.configure(id, settings ?? {}, customValuesAcknowledged, poolAccounts); }
      catch (error) { return { id, result: 'rejected', reason: error instanceof AppError ? error.code : 'operationFailed' } as ActionResult; }
    }));
  }
}
