import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AxeAdapter, infoSchema, normalize, validateCapabilities } from '../src/server/adapter';
import { createApp } from '../src/server/app';
import { FleetService } from '../src/server/service';
import { DemoAdapter } from '../src/server/demo';
import { AppError } from '../src/server/errors';
import { settingsSchema } from '../src/shared/domain';
import { draftChanges } from '../src/web/configuration-draft';
import { testDatabase } from './helpers';

const info = { ASICModel: 'BM1370', version: 'fixture', frequency: 525, coreVoltage: 1150, autofanspeed: 1, manualFanSpeed: 60, temptarget: 60 };
const asic = { deviceModel: 'Gamma', frequencyOptions: [525], voltageOptions: [1150] };

describe('automatic fan target temperature', () => {
  it('accepts only whole degrees within the upstream ESP-Miner 35–66 °C range', () => {
    for (const temptarget of [35, 60, 66]) expect(settingsSchema.safeParse({ temptarget }).success).toBe(true);
    for (const temptarget of [34, 67, 0, 100, 55.5, NaN, Infinity, '60']) expect(settingsSchema.safeParse({ temptarget }).success).toBe(false);
  });
  it('reads the reported target and marks it writable only when firmware reports it', () => {
    const snapshot = normalize(infoSchema.parse(info), asic);
    expect(snapshot.settings.temptarget).toBe(60);
    expect(snapshot.capabilities.writable).toContain('temptarget');
    const older: Partial<typeof info> = { ...info }; delete older.temptarget;
    const legacy = normalize(infoSchema.parse(older), asic);
    expect(legacy.settings).not.toHaveProperty('temptarget');
    expect(legacy.capabilities.writable).not.toContain('temptarget');
    expect(() => validateCapabilities({ temptarget: 60 }, legacy)).toThrow('unsupported');
  });
  it('rejects malformed reported targets as an invalid device response', () => {
    for (const temptarget of [-1, '60', Infinity]) expect(infoSchema.safeParse({ ...info, temptarget }).success).toBe(false);
  });
  it('requires automatic cooling, either current or requested in the same write', () => {
    const auto = normalize(infoSchema.parse(info), asic);
    const manual = normalize(infoSchema.parse({ ...info, autofanspeed: 0 }), asic);
    expect(() => validateCapabilities({ temptarget: 55 }, auto)).not.toThrow();
    expect(() => validateCapabilities({ temptarget: 55 }, manual)).toThrow('tempTargetRequiresAutoMode');
    expect(() => validateCapabilities({ temptarget: 55, autofanspeed: 0 }, auto)).toThrow('tempTargetRequiresAutoMode');
    expect(() => validateCapabilities({ temptarget: 55, autofanspeed: 1 }, manual)).not.toThrow();
    expect(() => validateCapabilities({ temptarget: 70 }, auto)).toThrow();
  });
  it('sends only the temptarget field to PATCH /api/system and never writes invalid values', async () => {
    const send = vi.fn(async (_host: string, path: string) => path.endsWith('/asic') ? asic : info);
    const adapter = new AxeAdapter(send); const reading = await adapter.read('bitaxe.local');
    await adapter.patch('bitaxe.local', { temptarget: 55 }, reading);
    expect(send).toHaveBeenLastCalledWith('bitaxe.local', '/api/system', 'PATCH', { temptarget: 55 });
    for (const temptarget of [34, 67, 55.5]) await expect(adapter.patch('bitaxe.local', { temptarget }, reading)).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(3);
  });
  it('drops the inactive fan value from configuration drafts', () => {
    const auto = { autofanspeed: 1 as const, manualFanSpeed: 60, temptarget: 60 };
    expect(draftChanges({ temptarget: '55', manualFanSpeed: '40' }, auto)).toEqual({ settings: { temptarget: 55 }, dirty: ['temptarget'], valid: true });
    expect(draftChanges({ autofanspeed: '0', temptarget: '55', manualFanSpeed: '40' }, auto).settings).toEqual({ autofanspeed: 0, manualFanSpeed: 40 });
    expect(draftChanges({ autofanspeed: '1', temptarget: '50' }, { ...auto, autofanspeed: 0 }).settings).toEqual({ autofanspeed: 1, temptarget: 50 });
    for (const temptarget of ['', '30', '70', '50.5']) expect(draftChanges({ temptarget }, auto).valid).toBe(false);
  });
  it('applies through the demonstration miner contract', async () => {
    const adapter = new DemoAdapter(); const reading = await adapter.read('demo-1');
    expect(reading.snapshot.settings.temptarget).toBe(60);
    await adapter.patch('demo-1', { temptarget: 52 }, reading);
    expect((await adapter.read('demo-1')).snapshot.settings.temptarget).toBe(52);
  });
});

describe('target temperature API workflow', () => {
  let fixture: Awaited<ReturnType<typeof testDatabase>>;
  let app: Awaited<ReturnType<typeof createApp>>;
  let state: Record<string, unknown>;
  let ignoreWrites = false;
  const headers = { host: 'localhost:3080', 'x-bithive': '1' };
  // Simulated firmware mirroring the upstream handler: 35–66 enforced, rejected with 400, never clamped.
  const send = vi.fn(async (_host: string, path: string, _method?: string, payload?: unknown) => {
    if (path.endsWith('/asic')) return asic;
    if (path === '/api/system') {
      const body = payload as Record<string, unknown>;
      const value = body.temptarget;
      if (typeof value === 'number' && (value < 35 || value > 66)) throw new AppError('deviceUnavailable', 400);
      if (!ignoreWrites) state = { ...state, ...body };
      return {};
    }
    return state;
  });
  const post = (payload: unknown) => app.inject({ method: 'POST', url: '/api/batch', payload, headers });
  beforeAll(async () => { fixture = await testDatabase(); app = await createApp(fixture.db, { service: new FleetService(fixture.db, new AxeAdapter(send)) }); });
  beforeEach(async () => { await fixture.db.device.deleteMany(); state = { ...info }; ignoreWrites = false; send.mockClear(); });
  afterAll(async () => { await app?.close(); await fixture?.close(); });
  const register = async () => (await app.inject({ method: 'POST', url: '/api/devices', payload: { address: '192.168.1.42', name: 'Fixture' }, headers })).json().id as string;

  it('verifies a written target by readback and audits the change', async () => {
    const id = await register();
    const result = (await post({ ids: [id], action: 'configure', settings: { temptarget: 55 } })).json()[0];
    expect(result).toMatchObject({ id, result: 'verified' });
    const audit = await fixture.db.configChange.findFirstOrThrow({ where: { deviceId: id } });
    expect(JSON.parse(audit.before)).toMatchObject({ temptarget: 60 });
    expect(JSON.parse(audit.requested)).toEqual({ temptarget: 55 });
    expect(JSON.parse(audit.after!)).toMatchObject({ temptarget: 55 });
    const devices = (await app.inject({ url: '/api/devices', headers })).json();
    expect(devices[0].snapshot.settings.temptarget).toBe(55);
  });
  it('records an acknowledged write that does not read back as unverified, without retrying', async () => {
    const id = await register(); ignoreWrites = true;
    expect((await post({ ids: [id], action: 'configure', settings: { temptarget: 50 } })).json()[0].result).toBe('unverified');
    expect(send.mock.calls.filter(([, path, method]) => path === '/api/system' && method === 'PATCH')).toHaveLength(1);
  });
  it('rejects out-of-range or mode-conflicting targets before contacting the miner', async () => {
    const id = await register(); send.mockClear();
    for (const temptarget of [34, 67, 55.5, '55']) expect((await post({ ids: [id], action: 'configure', settings: { temptarget } })).statusCode).toBe(400);
    state = { ...state, autofanspeed: 0 };
    expect((await post({ ids: [id], action: 'configure', settings: { temptarget: 55 } })).json()[0]).toMatchObject({ result: 'rejected', reason: 'tempTargetRequiresAutoMode' });
    expect(send.mock.calls.some(([, , method]) => method === 'PATCH')).toBe(false);
    expect(await fixture.db.configChange.count({ where: { deviceId: id } })).toBe(0);
  });
});
