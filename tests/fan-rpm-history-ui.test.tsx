// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import i18n from '../src/web/i18n';
import { MinerHistory } from '../src/web/MinerHistory';
import { api } from '../src/web/api';
vi.mock('../src/web/api', () => ({ api: vi.fn() }));
beforeEach(async () => { await i18n.changeLanguage('en'); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const reading = (i: number, fanRpm: number | null) => ({ timestamp: new Date(i * 15000).toISOString(), hashRate: 1200, power: 20, temp: 50, vrTemp: 60, errorRate: 0, fanRpm });
it('selects fan history with RPM units, zero readings and broken lines for missing values', async () => {
  vi.mocked(api).mockResolvedValue({ bucketMinutes: 1, metrics: [reading(0, 4000), reading(1, 0), reading(2, null), reading(3, 4200)], events: [], changes: [], limit: 1000 });
  const { container } = render(<MinerHistory id="fan" revision={0} />);
  await screen.findByRole('slider');
  fireEvent.change(screen.getByLabelText('Chart metric'), { target: { value: 'fanRpm' } });
  const chart = screen.getByRole('slider', { name: 'Inspect Fan RPM history' });
  expect(screen.getByLabelText('Fan RPM scale (RPM)')).toBeInTheDocument();
  expect(container.querySelectorAll('polyline')).toHaveLength(2);
  fireEvent.focus(chart); fireEvent.keyDown(chart, { key: 'Home' }); fireEvent.keyDown(chart, { key: 'ArrowRight' });
  expect(screen.getByRole('tooltip')).toHaveTextContent('0.0 RPM');
  expect(screen.getByText(/Bucket averages can smooth brief drops/)).toBeInTheDocument();
});
it('keeps old and unsupported samples unavailable instead of graphing zero', async () => {
  vi.mocked(api).mockResolvedValue({ bucketMinutes: 1, metrics: [reading(0, null), reading(1, null)], events: [], changes: [], limit: 1000 });
  render(<MinerHistory id="old" revision={0} />);
  await screen.findByRole('slider');
  fireEvent.change(screen.getByLabelText('Chart metric'), { target: { value: 'fanRpm' } });
  expect(screen.queryByRole('slider')).not.toBeInTheDocument();
  expect(screen.getByText('Collecting history. At least two readings are needed.')).toBeInTheDocument();
});
it('shows a localized error when history cannot load', async () => {
  vi.mocked(api).mockRejectedValue(new Error('operationFailed'));
  render(<MinerHistory id="failed" revision={0} />);
  expect(await screen.findByRole('alert')).toBeInTheDocument();
});
