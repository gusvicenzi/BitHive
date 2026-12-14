// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import i18n from '../src/web/i18n';
import { App } from '../src/web/App';
afterEach(() => { cleanup(); localStorage.clear(); location.hash = ''; vi.unstubAllGlobals(); void i18n.changeLanguage('en'); });
const devices = [
  { id: 'a', name: 'Auto fan', status: 'online', snapshot: { fanPercent: 42.5, fanRpm: 4000, settings: { autofanspeed: 1, manualFanSpeed: 80 } } },
  { id: 'b', name: 'Full fan', status: 'online', snapshot: { fanPercent: 100, fanRpm: 6200 } },
  { id: 'c', name: 'Stopped fan', status: 'online', snapshot: { fanPercent: 0, fanRpm: 0 } },
  { id: 'd', name: 'Missing duty', status: 'online', snapshot: { fanRpm: 3900, settings: { autofanspeed: 0, manualFanSpeed: 70 } } },
  { id: 'e', name: 'Stale fan', status: 'stale', snapshot: { fanPercent: 55 } },
  { id: 'f', name: 'No snapshot', status: 'offline' },
].map(d => ({ address: d.id, demo: false, ...d }));
async function fanCell() {
  vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve({ ok: true, json: async () => url === '/api/devices' ? devices : [] })));
  render(<App />);
  const header = await screen.findByRole('columnheader', { name: 'Fan speed' });
  const column = within(header.closest('tr')!).getAllByRole('columnheader').indexOf(header);
  return (name: string) => within(screen.getByRole('button', { name, exact: true }).closest('tr')!).getAllByRole('cell')[column];
}
it('shows live fan duty in its own fleet column next to temperatures, with RPM on hover', async () => {
  const cell = await fanCell();
  const headers = screen.getAllByRole('columnheader').map(h => h.textContent);
  expect(headers.indexOf('Fan speed')).toBe(headers.indexOf('Temperatures') + 1);
  expect(cell('Auto fan')).toHaveTextContent('42.5%');
  expect(cell('Auto fan')).toHaveAttribute('title', '4,000 RPM');
  expect(cell('Full fan')).toHaveTextContent('100%');
  expect(cell('Stopped fan')).toHaveTextContent(/^0%$/);
  expect(cell('Stopped fan')).toHaveAttribute('title', '0 RPM');
  expect(cell('Stale fan')).toHaveTextContent('55%');
});
it('shows unavailable duty instead of substituting the manual fan setting', async () => {
  const cell = await fanCell();
  expect(cell('Missing duty')).toHaveTextContent('—%');
  expect(cell('Missing duty')).not.toHaveTextContent('70');
  expect(cell('No snapshot')).toHaveTextContent('—%');
  expect(cell('No snapshot')).not.toHaveAttribute('title');
});
it('labels the fan column in Brazilian Portuguese', async () => {
  await fanCell();
  await i18n.changeLanguage('pt-BR');
  expect(await screen.findByRole('columnheader', { name: 'Velocidade da ventoinha' })).toBeInTheDocument();
});
