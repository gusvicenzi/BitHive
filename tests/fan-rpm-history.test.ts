import { afterAll, beforeAll, expect, it } from 'vitest';
import { testDatabase } from './helpers';
import { createApp } from '../src/server/app';
import { infoSchema, normalize } from '../src/server/adapter';
import { persistReading } from '../src/server/repository';
let fixture: Awaited<ReturnType<typeof testDatabase>>;
let app: Awaited<ReturnType<typeof createApp>>;
beforeAll(async () => { fixture = await testDatabase(); app = await createApp(fixture.db); });
afterAll(async () => { await app?.close(); await fixture?.close(); });
it('upgrades a database with existing metrics without inventing historical RPM', async () => {
  await fixture.db.$executeRawUnsafe('ALTER TABLE "Metric" DROP COLUMN "fanRpm"');
  await fixture.db.$executeRaw`DELETE FROM "_prisma_migrations" WHERE migration_name = '202611120001_fan_rpm_history'`;
  const device = await fixture.db.device.create({ data: { name: 'Legacy', address: 'legacy' } });
  await fixture.db.$executeRaw`INSERT INTO "Metric" ("deviceId", "hashRate") VALUES (${device.id}, 1200)`;
  fixture.migrate();
  fixture.migrate();
  expect(await fixture.db.metric.findFirst({ where: { deviceId: device.id } })).toMatchObject({ hashRate: 1200, fanRpm: null });
});
it('persists RPM, zero and unavailable readings and exposes averages and gaps through both history APIs', async () => {
  const device = await fixture.db.device.create({ data: { name: 'Fan', address: 'fan' } });
  const start = Math.floor((Date.now() - 600000) / 60000) * 60000;
  for (const [delta, rpm] of [[1000, 4000], [16000, 0], [61000, undefined], [181000, 4200]] as const) {
    await persistReading(fixture.db, device, normalize(infoSchema.parse({ ASICModel: 'BM1370', fanrpm: rpm })), new Date(start + delta));
  }
  expect((await fixture.db.metric.findMany({ where: { deviceId: device.id }, orderBy: { timestamp: 'asc' } })).map(m => m.fanRpm)).toEqual([4000, 0, null, 4200]);
  const response = await app.inject({ url: `/api/devices/${device.id}/history?hours=1&section=metrics` });
  expect(response.statusCode).toBe(200);
  expect(response.json().metrics.map((m: { fanRpm: number | null }) => m.fanRpm)).toEqual([2000, null, null, 4200]);
  const fleet = await app.inject({ url: '/api/fleet/history?hours=1' });
  expect(fleet.statusCode).toBe(200);
  expect(fleet.json().series.find((s: { id: string }) => s.id === device.id).metrics.map((m: { fanRpm: number | null }) => m.fanRpm)).toEqual([2000, null, null, 4200]);
  expect((await app.inject({ url: `/api/devices/${device.id}/history?hours=0` })).statusCode).toBe(400);
});
it.each([4000, 0, undefined])('normalizes device-reported fanrpm %s', rpm => {
  expect(normalize(infoSchema.parse({ ASICModel: 'BM1370', fanrpm: rpm })).fanRpm).toBe(rpm);
});
it.each([-1, Infinity, NaN, '4000', null])('rejects invalid fanrpm %s', fanrpm => {
  expect(infoSchema.safeParse({ ASICModel: 'BM1370', fanrpm }).success).toBe(false);
});
