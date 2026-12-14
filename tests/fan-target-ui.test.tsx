// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import i18n from '../src/web/i18n';
import { Configuration } from '../src/web/Configuration';
import { DemoAdapter } from '../src/server/demo';
import type { DeviceView } from '../src/shared/domain';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); void i18n.changeLanguage('en'); });
const response = (data: unknown) => Promise.resolve({ ok: true, json: async () => data });
async function demoDevice(): Promise<DeviceView> {
  return { id: 'a', name: 'Gamma demo', address: 'demo-1', demo: true, status: 'online', lastSeen: new Date().toISOString(), snapshot: (await new DemoAdapter().read('demo-1')).snapshot };
}
const apply = () => screen.getByRole('button', { name: 'Apply & verify' });

describe('target temperature control', () => {
  it('shows the current target with the firmware range and applies only the edited target', async () => {
    const onApply = vi.fn(); vi.stubGlobal('fetch', vi.fn(() => response([])));
    render(<Configuration device={await demoDevice()} count={1} busy={false} onApply={onApply} />);
    const input = screen.getByLabelText('Target temperature (°C)');
    expect(input).toHaveValue(60); expect(input).toBeEnabled();
    expect(input).toHaveAttribute('min', '35'); expect(input).toHaveAttribute('max', '66');
    expect(screen.getByText(/35–66 °C/)).toBeInTheDocument();
    await userEvent.clear(input); await userEvent.type(input, '55');
    await userEvent.click(apply());
    expect(onApply).toHaveBeenCalledWith({ temptarget: 55 });
  });
  it('blocks applying an out-of-range target', async () => {
    const onApply = vi.fn(); vi.stubGlobal('fetch', vi.fn(() => response([])));
    render(<Configuration device={await demoDevice()} count={1} busy={false} onApply={onApply} />);
    const input = screen.getByLabelText('Target temperature (°C)');
    for (const value of ['30', '70']) {
      await userEvent.clear(input); await userEvent.type(input, value);
      await waitFor(() => expect(apply()).toBeDisabled());
    }
    expect(onApply).not.toHaveBeenCalled();
  });
  it('disables the target in manual cooling and discards a pending target edit', async () => {
    const onApply = vi.fn(); vi.stubGlobal('fetch', vi.fn(() => response([])));
    render(<Configuration device={await demoDevice()} count={1} busy={false} onApply={onApply} />);
    const input = screen.getByLabelText('Target temperature (°C)');
    await userEvent.clear(input); await userEvent.type(input, '50');
    await userEvent.selectOptions(screen.getByLabelText('Cooling mode'), '0');
    expect(input).toBeDisabled(); expect(input).toHaveValue(60);
    expect(screen.getByLabelText('Manual fan speed (%)')).toBeEnabled();
    await userEvent.click(apply());
    expect(onApply).toHaveBeenCalledWith({ autofanspeed: 0 });
  });
  it('stays read-only with an explanation when firmware does not report a target', async () => {
    const device = await demoDevice();
    device.snapshot!.capabilities.writable = device.snapshot!.capabilities.writable.filter(key => key !== 'temptarget');
    delete device.snapshot!.settings.temptarget;
    vi.stubGlobal('fetch', vi.fn(() => response([])));
    render(<Configuration device={device} count={1} busy={false} onApply={vi.fn()} />);
    expect(screen.getByLabelText('Target temperature (°C)')).toBeDisabled();
    expect(screen.getByText('This firmware does not report a target temperature.')).toBeInTheDocument();
  });
  it('is translated in Brazilian Portuguese', async () => {
    await i18n.changeLanguage('pt-BR'); vi.stubGlobal('fetch', vi.fn(() => response([])));
    render(<Configuration device={await demoDevice()} count={1} busy={false} onApply={vi.fn()} />);
    expect(screen.getByLabelText('Temperatura alvo (°C)')).toHaveValue(60);
  });
});
