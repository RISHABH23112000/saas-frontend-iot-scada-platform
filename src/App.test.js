import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';

const originalFetch = global.fetch;

beforeEach(() => {
  localStorage.removeItem('scada-overview-metrics');
  localStorage.removeItem('scada-derived-columns');
  localStorage.removeItem('scada-pf-targets');
  localStorage.removeItem('scada-alarm-rules');
  localStorage.removeItem('scada-unit-rate');
  localStorage.removeItem('scada-overview-widgets');
  localStorage.removeItem('scada-watchdog-periods');
  localStorage.setItem('scada-theme', 'light');
  global.fetch = jest.fn().mockResolvedValue({
    ok: false,
    status: 504,
    text: () => Promise.resolve('<!DOCTYPE html><html><body>Gateway Timeout</body></html>'),
  });
});

afterEach(() => {
  global.fetch = originalFetch;
});

test('lets users choose and saves a color theme from sign-in', async () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText('Color theme'), { target: { value: 'ocean' } });

  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('ocean'));
  expect(localStorage.getItem('scada-theme')).toBe('ocean');
  expect(screen.getByRole('option', { name: 'Ocean' }).selected).toBe(true);
});

function useLoggerApi(historyRows, telemetryTimestamp) {
  const history = historyRows || [
    { device_id: 'logger-1', TIMESTAMP: '2026-10-05T10:00:00Z', CURRENT_I1: 2, AVERAGE_VOLTAGE_LN: 230, KWH: 100 },
    { device_id: 'logger-1', TIMESTAMP: '2026-10-05T11:00:00Z', CURRENT_I1: 3, AVERAGE_VOLTAGE_LN: 230, KWH: 105 },
  ];
  global.fetch = jest.fn(async input => {
    const path = new URL(input).pathname;
    const payload = path.endsWith('/api/login')
      ? { success: true, user: { id: 'user-1', full_name: 'Alex' } }
      : path.endsWith('/api/devices')
        ? { devices: [{ device_id: 'logger-1', user_id: 'user-1', name: 'Main logger' }] }
        : path.endsWith('/api/telemetry/history')
          ? history
          : [{ ...history[history.length - 1], ...(telemetryTimestamp ? { TIMESTAMP: telemetryTimestamp } : {}), device_name: 'Main logger', mac_address: 'AA-BB-CC-DD', ISTAT: 0, TEMP: 28, AVERAGE_PF: 0.82 }];
    return { ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(payload)) };
  });
}

async function signInToLoggerDashboard() {
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'user@example.com' } });
  fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  await screen.findByRole('heading', { name: 'Good day, Alex' });
}

test('lets users choose per-logger overview parameters and saves their selection', async () => {
  useLoggerApi();
  render(<App />);
  await signInToLoggerDashboard();
  await screen.findByText('Main logger');
  fireEvent.click(screen.getByText(/Metrics/));
  const temperature = screen.getByRole('checkbox', { name: /Temperature/ });
  fireEvent.click(temperature);

  await waitFor(() => expect(JSON.parse(localStorage.getItem('scada-overview-metrics'))['logger-1']).toContain('TEMP'));
});

test('calculates a derived formula and overall values from logger history', async () => {
  useLoggerApi();
  render(<App />);
  await signInToLoggerDashboard();
  await screen.findByText('Main logger');
  fireEvent.click(screen.getByRole('button', { name: /Main logger/ }));
  fireEvent.click(screen.getByRole('tab', { name: 'Derived columns' }));
  fireEvent.click(screen.getByRole('button', { name: 'Load analysis data' }));
  await screen.findByText('PLATFORM-COMPUTED RESULTS');

  fireEvent.change(screen.getByLabelText('Column name'), { target: { value: 'POWER_KW' } });
  fireEvent.change(screen.getByLabelText('Formula'), { target: { value: 'CURRENT_I1 * AVERAGE_VOLTAGE_LN / 1000' } });
  fireEvent.click(screen.getByRole('button', { name: /Add column/ }));

  expect(await screen.findByText('1.15')).toBeInTheDocument();
  expect(screen.getByText('POWER_KW')).toBeInTheDocument();
});

test('shows charts in a separate logger tab without reloading history when switching to records', async () => {
  useLoggerApi();
  render(<App />);
  await signInToLoggerDashboard();
  await screen.findByText('Main logger');
  fireEvent.click(screen.getByRole('button', { name: /Main logger/ }));
  fireEvent.click(screen.getByRole('tab', { name: 'Graph' }));
  expect(await screen.findByRole('heading', { name: 'Telemetry graph' })).toBeInTheDocument();
  for (const chartType of ['line', 'area', 'step', 'scatter', 'bar']) {
    fireEvent.change(screen.getByLabelText('Chart type'), { target: { value: chartType } });
    expect(screen.getByRole('img', { name: `Interactive ${chartType} telemetry graph` })).toBeInTheDocument();
  }
  expect(screen.getByRole('group', { name: 'Chart time range' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Export CSV' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Expand chart' })).toBeInTheDocument();
  const historyCalls = global.fetch.mock.calls.filter(([input]) => new URL(input).pathname.endsWith('/api/telemetry/history')).length;
  fireEvent.click(screen.getByRole('tab', { name: 'Logged data' }));
  expect(await screen.findByRole('heading', { name: 'Telemetry records' })).toBeInTheDocument();
  expect(global.fetch.mock.calls.filter(([input]) => new URL(input).pathname.endsWith('/api/telemetry/history'))).toHaveLength(historyCalls);
});

test('shows triggered alarms in the notification menu and logger overview', async () => {
  useLoggerApi();
  render(<App />);
  await signInToLoggerDashboard();
  await screen.findByText('Main logger');

  fireEvent.click(screen.getByRole('button', { name: /Notifications, \d+ triggered alarms/ }));
  expect(screen.getByText(/Power factor 0\.820 below maintenance target 0\.95/)).toBeInTheDocument();
  fireEvent.click(document.querySelector('.notification-panel .notification-row'));
  expect(await screen.findByRole('heading', { name: 'Device watchdog' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Power-factor maintenance' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Notifications, \d+ triggered alarms/ }));
  fireEvent.click(Array.from(document.querySelectorAll('.notification-panel .notification-row')).find(row => row.textContent.includes('Power factor')));
  expect(await screen.findByRole('heading', { name: 'Power-factor maintenance' })).toBeInTheDocument();
});

test('uses an editable one-minute per-logger watchdog to mark offline and raise notifications', async () => {
  useLoggerApi(undefined, new Date(Date.now() - 120000).toISOString());
  const { container } = render(<App />);
  await signInToLoggerDashboard();
  await screen.findByText('Main logger');

  expect(screen.getByRole('spinbutton', { name: 'Watchdog period for Main logger in minutes' })).toHaveValue(1);
  await waitFor(() => expect(container.querySelector('.watchdog-card .device-status.offline')).toBeInTheDocument());
  expect(screen.getByText('No telemetry for more than 1 minute')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Watchdog period for Main logger in minutes' }), { target: { value: '5' } });

  await waitFor(() => expect(container.querySelector('.watchdog-card .device-status.offline')).not.toBeInTheDocument());
  expect(JSON.parse(localStorage.getItem('scada-watchdog-periods'))['logger-1']).toBe(5);
});

test('saves dashboard widget visibility preferences', async () => {
  useLoggerApi();
  render(<App />);
  await signInToLoggerDashboard();
  expect(screen.getByRole('heading', { name: 'Fleet energy & billing' })).toBeInTheDocument();
  fireEvent.click(screen.getByText('Personalize dashboard'));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Fleet energy & billing' }));

  expect(screen.queryByRole('heading', { name: 'Fleet energy & billing' })).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem('scada-overview-widgets'))).not.toContain('fleetBilling');
});

test('links a new logger to the signed-in user and verifies it in the device table', async () => {
  useLoggerApi();
  const telemetryFetch = global.fetch;
  let loggerCreated = false;
  global.fetch = jest.fn(async (input, options = {}) => {
    const url = new URL(input);
    if (url.pathname.endsWith('/api/devices') && options.method === 'POST') {
      const payload = JSON.parse(options.body);
      expect(payload.user_id).toBe('user-1');
      loggerCreated = true;
      return { ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({ success: true, device: { device_id: 'logger-2', user_id: 'user-1', name: 'Second logger' } })) };
    }
    if (url.pathname.endsWith('/api/devices') && loggerCreated) {
      return { ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({ devices: [
        { device_id: 'logger-1', user_id: 'user-1', name: 'Main logger' },
        { device_id: 'logger-2', user_id: 'user-1', name: 'Second logger' },
      ] })) };
    }
    return telemetryFetch(input, options);
  });

  render(<App />);
  await signInToLoggerDashboard();
  fireEvent.click(screen.getByRole('button', { name: /Add data logger/ }));
  fireEvent.change(screen.getByLabelText('Logger ID'), { target: { value: 'logger-2' } });
  fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Second logger' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add logger' }));

  expect(await screen.findByText('Second logger')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('filters by a logger MAC address and estimates billing-period energy', async () => {
  useLoggerApi();
  render(<App />);
  await signInToLoggerDashboard();
  fireEvent.change(screen.getByLabelText('Filter all views by IMEI, MAC or device ID'), { target: { value: 'aa-bb-cc-dd' } });
  expect(await screen.findByText('Main logger')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Main logger/ }));
  fireEvent.click(screen.getByRole('tab', { name: 'Alarms & energy' }));
  expect(await screen.findByText(/Power factor 0.820 below maintenance target 0.95/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Calculate period' }));
  expect(await screen.findByText('5.00 kWh')).toBeInTheDocument();
  expect(screen.getByText('₹40.00')).toBeInTheDocument();
});

test('does not show a zero bill from only one saved energy counter reading', async () => {
  useLoggerApi([{ device_id: 'logger-1', TIMESTAMP: '2026-10-05T10:00:00Z', KWH: 100 }]);
  render(<App />);
  await signInToLoggerDashboard();
  await screen.findByText('Main logger');
  fireEvent.click(screen.getByRole('button', { name: /Main logger/ }));
  fireEvent.click(screen.getByRole('tab', { name: 'Alarms & energy' }));
  fireEvent.click(screen.getByRole('button', { name: 'Calculate period' }));

  expect(await screen.findByText('1 saved readings')).toBeInTheDocument();
  expect(screen.queryByText('0.00 kWh')).not.toBeInTheDocument();
  expect(screen.queryByText('₹0.00')).not.toBeInTheDocument();
});

test('calculates all logger energy and billing from the Overview fleet tariff', async () => {
  useLoggerApi();
  render(<App />);
  await signInToLoggerDashboard();
  await screen.findByText('Main logger');

  fireEvent.change(screen.getByRole('spinbutton', { name: 'Fleet tariff' }), { target: { value: '10' } });
  expect(JSON.parse(localStorage.getItem('scada-unit-rate'))['*']).toBe(10);
  fireEvent.click(screen.getByRole('button', { name: 'Calculate all loggers' }));

  expect(await screen.findAllByText('5.00 kWh')).toHaveLength(2);
  expect(screen.getAllByText('₹50.00')).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Download latest data' })).toBeEnabled();
});

test('shows refresh, platform time and PF maintenance on Overview, with logger report in its Overview tab', async () => {
  useLoggerApi();
  render(<App />);
  await signInToLoggerDashboard();
  await screen.findByText('Main logger');

  expect(screen.getByText(/Platform time/)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Power-factor maintenance' })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh dashboard' })).toBeEnabled());
  const refreshCalls = global.fetch.mock.calls.filter(([input]) => new URL(input).pathname.endsWith('/api/telemetry')).length;
  fireEvent.click(screen.getByRole('button', { name: 'Refresh dashboard' }));
  await waitFor(() => expect(global.fetch.mock.calls.filter(([input]) => new URL(input).pathname.endsWith('/api/telemetry')).length).toBeGreaterThan(refreshCalls));

  fireEvent.change(screen.getByRole('spinbutton', { name: 'Maintenance target for Main logger' }), { target: { value: '0.9' } });
  expect(JSON.parse(localStorage.getItem('scada-pf-targets'))['logger-1']).toBe(0.9);
  fireEvent.click(screen.getByRole('button', { name: /Main logger/ }));
  expect(screen.getByRole('heading', { name: 'Logger report' })).toBeInTheDocument();
  expect(screen.getByText('IMEI')).toBeInTheDocument();
  expect(screen.getByText('Billing')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: 'Alarms & energy' }));
  fireEvent.click(screen.getByRole('button', { name: 'Set alarm' }));
  fireEvent.change(screen.getByLabelText('High limit'), { target: { value: '0.5' } });
  fireEvent.change(screen.getByLabelText('Priority'), { target: { value: 'Critical' } });
  expect(await screen.findByText(/above 0\.5/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'On' }));
  await waitFor(() => expect(screen.queryByText(/above 0\.5/)).not.toBeInTheDocument());
  expect(JSON.parse(localStorage.getItem('scada-alarm-rules'))['logger-1'][0].enabled).toBe(false);
});

test('shows application solutions and a searchable RS-485 device catalog', async () => {
  useLoggerApi();
  render(<App />);
  await signInToLoggerDashboard();
  fireEvent.click(screen.getByRole('button', { name: 'Solutions' }));

  expect(screen.getByRole('heading', { name: 'One platform. Many connected operations.' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Air quality measurement' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Fire alarm system' })).toBeInTheDocument();
  expect(screen.getByText(/certified primary life-safety systems/i)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Search RS-485 device catalog'), { target: { value: 'water' } });
  expect(screen.getByRole('heading', { name: 'Electricity / water / gas meter' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Particulate matter transmitter' })).not.toBeInTheDocument();
});

test('sends sign-in to the Node-RED API without duplicating the /api prefix', async () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'user@example.com' } });
  fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));

  await screen.findByRole('alert');
  await waitFor(() => expect(global.fetch).toHaveBeenCalled());
  expect(screen.getByRole('alert').textContent).toContain('timed out waiting for Node-RED');
  expect(screen.getByRole('alert').textContent).not.toContain('<!DOCTYPE html>');
  expect(global.fetch).toHaveBeenCalledWith(
    'http://localhost:1880/api/login',
    expect.objectContaining({ method: 'POST' })
  );
});
