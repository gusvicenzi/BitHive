import { z } from 'zod';

export const addressSchema = z.string().trim().toLowerCase().max(253).regex(/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/).refine(s => !s.includes('..'));
export const displayNameSchema = z.string().trim().min(1).max(80);
export const hostnameSchema = z.string().trim().toLowerCase().min(1).max(63).regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/);
/** Upstream ESP-Miner NVS bounds for `temptarget`; out-of-range writes are rejected, not clamped. */
export const TEMP_TARGET_MIN = 35;
export const TEMP_TARGET_MAX = 66;
export const settingsSchema = z.object({
  hostname: hostnameSchema.optional(),
  frequency: z.number().int().min(1).max(65535).optional(),
  coreVoltage: z.number().int().min(1).max(65535).optional(),
  autofanspeed: z.union([z.literal(0), z.literal(1)]).optional(),
  manualFanSpeed: z.number().int().min(0).max(100).optional(),
  /** Automatic-cooling target in °C; upstream ESP-Miner enforces 35–66. */
  temptarget: z.number().int().min(TEMP_TARGET_MIN).max(TEMP_TARGET_MAX).optional(),
  stratumURL: z.string().trim().min(1).max(255).regex(/^[a-zA-Z0-9._:-]+$/).optional(),
  stratumPort: z.number().int().min(1).max(65535).optional(),
  stratumUser: z.string().trim().min(1).max(255).optional(),
  stratumPassword: z.string().max(255).optional(),
  fallbackStratumURL: z.string().trim().min(1).max(255).regex(/^[a-zA-Z0-9._:-]+$/).optional(),
  fallbackStratumPort: z.number().int().min(1).max(65535).optional(),
  fallbackStratumUser: z.string().trim().min(1).max(255).optional(),
  fallbackStratumPassword: z.string().max(255).optional(),
}).strict().refine(s => Object.keys(s).length > 0)
  .refine(s => s.hostname === undefined || Object.keys(s).length === 1);
export type Settings = z.infer<typeof settingsSchema>;

export interface Snapshot {
  model?: string;
  board?: string;
  firmware?: string;
  mac?: string;
  hostname?: string;
  /** Reported live pool selection; absent means firmware did not report it. */
  isUsingFallbackStratum?: boolean;
  expectedHashrate?: number;
  actualFrequency?: number;
  hardwareFault?: boolean;
  firmwareProtection?: boolean;
  resetReason?: string;
  hashRate?: number;
  /** Firmware-reported rolling averages, in GH/s. */
  hashRate_1m?: number;
  hashRate_10m?: number;
  hashRate_1h?: number;
  power?: number;
  /** Measured supply input voltage in volts. */
  inputVoltage?: number;
  temp?: number;
  vrTemp?: number;
  errorRate?: number;
  accepted?: number;
  rejected?: number;
  uptime?: number;
  fanRpm?: number;
  /** Live fan duty percentage reported by firmware, independent of the manual setting. */
  fanPercent?: number;
  bestDiff?: string;
  settings: Omit<Settings, 'stratumPassword' | 'fallbackStratumPassword'>;
  capabilities: { frequencies: number[]; voltages: number[]; writable: (keyof Settings)[]; poolMode: 'legacy' | 'slots' | 'none'; fallbackPoolMode?: 'legacy' | 'slots' | 'none' };
}
export interface DeviceView {
  id: string;
  address: string;
  name: string;
  demo: boolean;
  lastSeen: string | null;
  status: 'online' | 'stale' | 'offline';
  snapshot: Snapshot | null;
}
export interface MetricView {
  /** Absent in older clients; null when firmware supplies no RPM reading. */
  fanRpm?: number | null;
  timestamp: string;
  hashRate: number | null;
  power: number | null;
  temp: number | null;
  vrTemp: number | null;
  errorRate: number | null;
}
export type RestartResult = { id: string; result: 'restarted' | 'acknowledged' | 'unknown' | 'rejected'; reachable: boolean };
export type ActionResult = { id: string; result: 'verified' | 'unverified' | 'unknown' | 'rejected' | 'refreshed'; reason?: string };
export function efficiency(hashRate?: number | null, power?: number | null) {
  return hashRate != null && hashRate > 0 && power != null ? power * 1000 / hashRate : null;
}
export const hashratePeriods = ['1m', '10m', '1h'] as const;
export function averageHashrates(snapshots: (Snapshot | null)[]) {
  return hashratePeriods.map(period => {
    const values = snapshots.map(snapshot => snapshot?.[`hashRate_${period}`])
      .filter((value): value is number => value != null && Number.isFinite(value) && value >= 0);
    return { period, value: values.length ? values.reduce((sum, value) => sum + value, 0) : null, count: values.length };
  });
}
export function aggregate(devices: DeviceView[]) {
  const online = devices.filter(d => d.status === 'online');
  const hashRate = online.reduce((n, d) => n + (d.snapshot?.hashRate ?? 0), 0);
  const power = online.reduce((n, d) => n + (d.snapshot?.power ?? 0), 0);
  const paired = online.filter(d => d.snapshot?.hashRate != null && d.snapshot.power != null);
  return {
    online: online.length, total: devices.length, hashRate, power,
    averageHashrates: averageHashrates(online.map(device => device.snapshot)),
    efficiency: efficiency(paired.reduce((n, d) => n + d.snapshot!.hashRate!, 0), paired.reduce((n, d) => n + d.snapshot!.power!, 0)),
    incomplete: online.some(d => d.snapshot?.hashRate == null || d.snapshot.power == null),
  };
}
export function status(lastSeen: Date | null, failures: number, now = Date.now()): DeviceView['status'] {
  if (!lastSeen) return 'offline';
  return failures > 0 || now - lastSeen.getTime() > 90000 ? (failures >= 3 ? 'offline' : 'stale') : 'online';
}
