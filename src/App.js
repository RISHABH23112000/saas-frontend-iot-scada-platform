/**
 * @file App.js
 * @brief Main React application for the authenticated IoT SCADA console.
 * @details Contains API adapters, telemetry normalizers, dashboard and logger
 * views, alarm evaluation, graph rendering, and browser-persisted preferences.
 * Server-side authorization remains the responsibility of the Node-RED API.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './App.css';

const AUTH_SESSION_KEY = 'scada-auth-session';
const SESSION_DURATION_MS = 30 * 60 * 1000;
const SESSION_WARNING_MS = 5 * 60 * 1000;
let persistedSessionExpired = false;
function readPersistedSession() {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(AUTH_SESSION_KEY) || 'null');
    if (!saved?.token || !saved?.user || !saved?.expiresAt || Number(saved.expiresAt) <= Date.now()) {
      persistedSessionExpired = Boolean(saved?.token && saved?.expiresAt && Number(saved.expiresAt) <= Date.now());
      window.sessionStorage.removeItem(AUTH_SESSION_KEY);
      return null;
    }
    return saved;
  } catch { return null; }
}
/** @brief Restore a tab-scoped session so a page refresh does not sign the user out. */
const persistedAuthSession = readPersistedSession();
let authToken = persistedAuthSession?.token || null;
/** @brief In-memory account ID used for registry scoping and API query metadata. */
let authUserId = persistedAuthSession?.userId || null;
let cashfreeSdkPromise = null;


/** @brief Opt in to cookie credentials when the deployment uses cookie sessions. */
const API_WITH_CREDENTIALS = process.env.REACT_APP_API_WITH_CREDENTIALS === 'true';
/** @brief Optional operator-hosted legal pages displayed in Settings. */
const TERMS_URL = process.env.REACT_APP_TERMS_URL || '';
const PRIVACY_URL = process.env.REACT_APP_PRIVACY_URL || '';
/** @brief API base; HTTPS defaults to same-origin proxy, HTTP to port 1880. */
const API_BASE = process.env.REACT_APP_API_BASE_URL || (
  window.location.protocol === 'https:'
    ? '/api'
    : `${window.location.protocol}//${window.location.hostname}:1880`
);
/** @brief Supported theme IDs and labels used in controls and browser storage. */
const THEMES = [
  { id: 'light', label: 'Classic', color: '#3769b1', description: 'Balanced all-purpose operations palette.' },
  { id: 'ocean', label: 'Ocean', color: '#087e8b', description: 'Calm teal for general monitoring.' },
  { id: 'bloom', label: 'Bloom', color: '#a34e83', description: 'A distinctive customer-facing palette.' },
  { id: 'sunset', label: 'Sunset', color: '#c35c36', description: 'Warm contrast for equipment status.' },
  { id: 'forest', label: 'Forest', color: '#397c57', description: 'Natural green for sustainability views.' },
  { id: 'dark', label: 'Midnight', color: '#5a91ff', description: 'Cool blue control-room palette, available in light or dark mode.' },
  { id: 'solar', label: 'Solar & energy', color: '#b77912', description: 'Gold and deep green for generation, energy and inverter fleets.' },
  { id: 'safety', label: 'Fire & safety', color: '#c33d4b', description: 'High-contrast red and charcoal for alarm-focused operations.' },
  { id: 'air', label: 'Air quality', color: '#13858b', description: 'Fresh cyan and navy for environmental conditions.' },
  { id: 'water', label: 'Water & flow', color: '#1677a6', description: 'Clear blue for tanks, flow and utility systems.' },
  { id: 'industrial', label: 'Industrial', color: '#c2602b', description: 'Slate and orange for pumps, machinery and plant assets.' },
  { id: 'utility', label: 'Utilities', color: '#6553a4', description: 'Professional violet and teal for billing and service portfolios.' },
];
function themeForSolution(solution) {
  const value = String(solution || '').trim().toLowerCase();
  if (/fire|safety|alarm|panel/.test(value)) return 'safety';
  if (/solar|inverter|energy|power|battery|rooftop|electric/.test(value)) return 'solar';
  if (/air|environment|co2|quality/.test(value)) return 'air';
  if (/water|flow|tank|level/.test(value)) return 'water';
  if (/pump|machine|industrial|vibration/.test(value)) return 'industrial';
  if (/billing|utility|cash|money|meter|weigh/.test(value)) return 'utility';
  return 'ocean';
}
/** @brief Dashboard widget IDs used by personalization and persisted preferences. */
const OVERVIEW_WIDGETS = [
  { id: 'summary', label: 'Fleet summary' },
  { id: 'alarms', label: 'Triggered alarms' },
  { id: 'watchdog', label: 'Device watchdog' },
  { id: 'fleetBilling', label: 'Fleet energy & billing' },
  { id: 'powerFactor', label: 'Power-factor maintenance' },
  { id: 'loggerFleet', label: 'Logger fleet' },
];
/** @brief Static example monitoring-solution catalog; not a compatibility guarantee. */
const SOLUTION_CATEGORIES = [
  {
    id: 'environment',
    theme: 'air',
    catalogCategory: 'Environment',
    title: 'Air quality measurement',
    icon: '◌',
    summary: 'Track indoor air conditions and environmental comfort from one live view.',
    measures: 'CO₂ · particulate matter · TVOC · temperature · humidity',
    devices: 'Modbus RTU multi-parameter air-quality sensors and standalone PM transmitters',
  },
  {
    id: 'energy-measurement',
    theme: 'solar',
    catalogCategory: 'Energy & meters',
    title: 'Energy measurement',
    icon: 'ϟ',
    summary: 'Bring electrical consumption and power quality into logger dashboards.',
    measures: 'Voltage · current · kW · kWh · power factor · frequency',
    devices: 'Single/three-phase multifunction meters, smart meters and CT-connected meters',
  },
  {
    id: 'level-flow',
    theme: 'water',
    catalogCategory: 'Level & flow',
    title: 'Tank fluid level measurement',
    icon: '▥',
    summary: 'Monitor tank level and flow for storage, process and utility applications.',
    measures: 'Level · distance · volume · flow · high/low thresholds',
    devices: 'Ultrasonic, radar and hydrostatic level transmitters; Modbus flow meters',
  },
  {
    id: 'safety',
    theme: 'safety',
    catalogCategory: 'Safety & security',
    title: 'Fire alarm system',
    icon: '⌁',
    summary: 'Expose panel status and alarm events to a monitoring dashboard.',
    measures: 'Panel health · zone/device state · alarm and trouble events',
    devices: 'Fire panels or approved panel gateways with a documented RS-485 interface',
  },
  {
    id: 'pump',
    theme: 'industrial',
    catalogCategory: 'Pump & machinery',
    title: 'Pump monitoring system',
    icon: '⟳',
    summary: 'Understand pump operation with electrical, pressure and flow signals.',
    measures: 'Run state · current · pressure · flow · vibration · runtime',
    devices: 'VFDs, pump controllers, pressure/flow transmitters and vibration sensors',
  },
  {
    id: 'inverter-monitoring',
    theme: 'solar',
    catalogCategory: 'Power conversion',
    title: 'Inverter monitoring',
    icon: '▤',
    summary: 'Connect inverter and battery telemetry for solar, backup and power systems.',
    measures: 'AC/DC values · power · energy · frequency · battery state',
    devices: 'Solar/hybrid inverters and battery systems exposing Modbus RTU or a gateway',
  },
  {
    id: 'cash',
    theme: 'utility',
    catalogCategory: 'Cash & weighing',
    title: 'Money monitoring system',
    icon: '₹',
    summary: 'Integrate cash-handling equipment and weight-based inventory signals where available.',
    measures: 'Count totals · denomination totals · weight · equipment status',
    devices: 'Cash counters with a documented serial interface; RS-485 weighing indicators/load cells',
  },
  {
    id: 'billing-system',
    theme: 'utility',
    catalogCategory: 'Billing & utilities',
    title: 'Billing monitoring system',
    icon: '▧',
    summary: 'Collect utility meter readings to support consumption reports and billing workflows.',
    measures: 'Consumption · demand · meter identity · period totals',
    devices: 'RS-485 electricity, water, gas and thermal-energy meters',
  },
];
/** @brief Static RS-485 equipment directory shown by the Solutions page. */
const RS485_DEVICE_CATALOG = [
  { name: 'Multi-parameter air-quality transmitter', category: 'Environment', signals: 'CO₂, temperature, relative humidity, TVOC', interface: 'Commonly Modbus RTU over RS-485' },
  { name: 'Particulate matter transmitter', category: 'Environment', signals: 'PM1, PM2.5, PM10', interface: 'Modbus RTU models available' },
  { name: 'Temperature / humidity probe', category: 'Environment', signals: 'Ambient or duct temperature and humidity', interface: 'Modbus RTU models available' },
  { name: 'Single / three-phase energy meter', category: 'Energy & meters', signals: 'V, A, kW, kWh, PF, frequency, demand', interface: 'Modbus RTU is common; check register map' },
  { name: 'Power-quality analyzer', category: 'Energy & meters', signals: 'Electrical measurements, demand, harmonics, events', interface: 'Modbus RTU on many industrial models' },
  { name: 'CT-connected current / energy meter', category: 'Energy & meters', signals: 'Current, power and energy by circuit', interface: 'Meter or concentrator with RS-485 output' },
  { name: 'Electricity / water / gas meter', category: 'Billing & utilities', signals: 'Cumulative usage, rate and meter status', interface: 'Modbus RTU or vendor-specific RS-485; confirm protocol' },
  { name: 'Thermal-energy / BTU meter', category: 'Billing & utilities', signals: 'Energy, flow, supply/return temperature', interface: 'Modbus RTU models available' },
  { name: 'Ultrasonic level transmitter', category: 'Level & flow', signals: 'Distance, level, configurable range status', interface: 'Modbus RTU models available' },
  { name: 'Radar level transmitter', category: 'Level & flow', signals: 'Non-contact liquid or bulk-solid level', interface: 'RS-485/Modbus versions vary by vendor' },
  { name: 'Hydrostatic level transmitter', category: 'Level & flow', signals: 'Liquid level from pressure/head', interface: 'Modbus RTU models available' },
  { name: 'Pressure transmitter', category: 'Pump & machinery', signals: 'Line pressure, suction/discharge pressure', interface: 'Modbus RTU models available' },
  { name: 'Vibration / condition sensor', category: 'Pump & machinery', signals: 'Vibration, bearing temperature, condition indicators', interface: 'RS-485 Modbus models available' },
  { name: 'Pump controller / VFD', category: 'Pump & machinery', signals: 'Run state, speed, current, faults, runtime', interface: 'Modbus RTU is common; use vendor register map' },
  { name: 'Solar / hybrid inverter', category: 'Power conversion', signals: 'AC/DC power, energy, voltage, frequency, faults', interface: 'RS-485/Modbus support varies by model' },
  { name: 'Battery management system (BMS)', category: 'Power conversion', signals: 'State of charge, voltage, current, temperature, alarms', interface: 'RS-485/Modbus or vendor protocol; verify compatibility' },
  { name: 'Fire panel interface / gateway', category: 'Safety & security', signals: 'Panel, zone and alarm status for monitoring', interface: 'Use only a panel-approved, documented interface' },
  { name: 'Weighing indicator / load-cell platform scale', category: 'Cash & weighing', signals: 'Gross/net weight, stable state, scale faults', interface: 'RS-485 output varies; confirm Modbus support' },
  { name: 'Cash counter / cash-handling machine', category: 'Cash & weighing', signals: 'Count summaries and machine status where exposed', interface: 'Vendor-specific; may require an isolated serial gateway' },
];

/**
 * @brief Render the compact theme selector used by sign-in and the app header.
 * @param {Object} props Component options.
 * @param {string} props.theme Currently selected theme ID.
 * @param {Function} props.onChange Called with the selected theme ID.
 * @returns {JSX.Element} Accessible select control with a theme swatch.
 */
function ThemeModeToggle({ mode, onToggle }) {
  const nextMode = mode === 'dark' ? 'light' : 'dark';
  return <button type="button" className="theme-mode-toggle" aria-label={`Switch to ${nextMode} mode`} title={`Switch to ${nextMode} mode`} onClick={onToggle}>
    <span className="theme-mode-toggle-icon" aria-hidden="true">{mode === 'dark' ? '☀' : '☾'}</span><span>{mode === 'dark' ? 'Dark' : 'Light'}</span>
  </button>;
}

function ThemeSelect({ theme, onChange }) {
  return <label className="theme-select">
    <span aria-hidden="true" className={`theme-select-dot theme-${theme}`} />
    <select aria-label="Color theme" value={theme} onChange={event => onChange(event.target.value)}>
      {THEMES.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
    </select>
  </label>;
}

/**
 * @brief Render the full theme-choice grid used in account settings.
 * @param {Object} props Component options.
 * @param {string} props.theme Currently selected theme ID.
 * @param {Function} props.onChange Called with the selected theme ID.
 * @returns {JSX.Element} Theme buttons with pressed state and color swatches.
 */
function ThemePicker({ theme, onChange, mode, onToggleMode }) {
  return <><div className="theme-mode-settings"><span>Interface brightness: <strong>{mode === 'dark' ? 'Dark' : 'Light'}</strong></span><ThemeModeToggle mode={mode} onToggle={onToggleMode}/></div><div className="theme-picker" role="group" aria-label="Choose a color theme">
    {THEMES.map(option => <button
      key={option.id}
      type="button"
      aria-pressed={theme === option.id}
      className={`theme-option ${theme === option.id ? 'selected' : ''}`}
      onClick={() => onChange(option.id)}
    >
      <span className={`theme-swatch swatch-${option.id}`} aria-hidden="true" />
      <span className="theme-option-copy"><strong>{option.label}</strong><small>{option.description}</small></span>
    </button>)}
  </div></>;
}

function SolutionThemeRecommendation({ solution, theme, onApply }) {
  const recommendation=themeForSolution(solution);
  const preset=THEMES.find(option=>option.id===recommendation);
  if(!preset)return null;
  return <aside className="solution-theme-recommendation"><span className={`theme-swatch swatch-${preset.id}`} aria-hidden="true"/><div><span className="eyebrow">APPLICATION THEME</span><strong>{preset.label} for {solution&&solution!=='—'?solution:'this logger'}</strong><small>{preset.description}</small></div><button type="button" className="btn-secondary" onClick={()=>onApply(recommendation)} disabled={theme===recommendation}>{theme===recommendation?'Applied':'Apply theme'}</button></aside>;
}

/**
 * @brief Show only operator-configured public policy links.
 * @details URLs are supplied at build time; this component deliberately does
 * not invent jurisdiction-specific legal terms or privacy claims.
 * @returns {JSX.Element} Terms and privacy links or a configuration notice.
 */
function LegalSettings() {
  const policies = [
    { label: 'Terms of service', url: TERMS_URL },
    { label: 'Privacy policy', url: PRIVACY_URL },
  ];
  const availablePolicies = policies.filter(policy => /^https?:\/\//i.test(policy.url));
  return <section className="info-card legal-settings-card"><span className="eyebrow">LEGAL & PRIVACY</span><h2 className="card-title">Terms and policies</h2><p className="card-subtitle">Open the policies published by your service operator.</p>
    {availablePolicies.length ? <div className="policy-links">{availablePolicies.map(policy=><a key={policy.label} href={policy.url} target="_blank" rel="noreferrer">{policy.label}<span aria-hidden="true">↗</span></a>)}</div> : <p className="legal-not-configured">Policy links have not been configured by the service operator.</p>}
  </section>;
}

/**
 * @brief Render searchable application and RS-485 device catalogs.
 * @param {Object} props Component options.
 * @param {Function} props.onOpenLoggers Navigate to the registered logger list.
 * @returns {JSX.Element} Solution directory, category filters, and search.
 */
function SolutionsPage({ onOpenLoggers, onApplyTheme }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All device types');
  const categories = ['All device types', ...new Set(RS485_DEVICE_CATALOG.map(device => device.category))];
  const needle = search.trim().toLowerCase();
  const visibleDevices = RS485_DEVICE_CATALOG.filter(device => {
    const matchesCategory = category === 'All device types' || device.category === category;
    const matchesSearch = !needle || [device.name, device.category, device.signals, device.interface].join(' ').toLowerCase().includes(needle);
    return matchesCategory && matchesSearch;
  });
  const focusCategory = selectedCategory => {
    setCategory(selectedCategory);
    document.getElementById('rs485-catalog')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  return <>
    <section className="solutions-hero">
      <div className="solutions-hero-copy"><span className="eyebrow">IOT SCADA · SOLUTIONS</span><h1>One platform.<br/>Many connected operations.</h1><p>Design monitoring solutions around the sensors and equipment your sites already use. Bring field data together for live visibility, history and analysis.</p><div className="solutions-hero-actions"><button className="btn-hero" onClick={onOpenLoggers}>Explore your loggers <span aria-hidden="true">→</span></button><a href="#rs485-catalog">Browse RS-485 device types <span aria-hidden="true">↓</span></a></div></div>
      <div className="solutions-hero-art" aria-hidden="true"><div className="solution-orbit orbit-one"/><div className="solution-orbit orbit-two"/><div className="solution-core"><BrandMark/><span>FIELD<br/>SIGNALS</span></div><span className="solution-node node-one">RS-485</span><span className="solution-node node-two">MODBUS</span><span className="solution-node node-three">DATA</span></div>
      <div className="solutions-hero-stats"><span><strong>{SOLUTION_CATEGORIES.length}</strong> application areas</span><span><strong>{RS485_DEVICE_CATALOG.length}</strong> device types</span><span><strong>RS-485</strong> field connectivity</span></div>
    </section>

    <section className="solutions-section">
      <div className="section-heading"><div><span className="eyebrow">APPLICATIONS</span><h2 className="card-title">Build for the work your site needs to do</h2><p className="card-subtitle">Explore common monitoring solutions and their measurement points.</p></div></div>
      <div className="solution-grid">{SOLUTION_CATEGORIES.map(solution => <article className="solution-card" key={solution.id}>
        <div className="solution-card-top"><span className="solution-icon" aria-hidden="true">{solution.icon}</span><span className="solution-tag">MONITORING</span></div>
        <h3>{solution.title}</h3><p>{solution.summary}</p>
        <div className="solution-detail"><span>MEASURE</span><strong>{solution.measures}</strong></div>
        <div className="solution-detail"><span>CONNECT</span><strong>{solution.devices}</strong></div>
        <div className="solution-card-actions"><button type="button" className="solution-link" onClick={() => focusCategory(solution.catalogCategory)}>See compatible device types <span aria-hidden="true">→</span></button><button type="button" className="solution-theme-link" onClick={()=>onApplyTheme(solution.theme)}><span className={`theme-swatch swatch-${solution.theme}`} aria-hidden="true"/>Use {THEMES.find(option=>option.id===solution.theme)?.label} theme</button></div>
      </article>)}</div>
    </section>

    <section className="info-card rs485-catalog-card" id="rs485-catalog">
      <div className="section-heading catalog-heading"><div><span className="eyebrow">SOLUTION DESIGN DIRECTORY</span><h2 className="card-title">Sensors and devices for RS-485</h2><p className="card-subtitle">Use these device classes as a starting point for your solution design.</p></div><label className="catalog-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Search RS-485 device catalog" placeholder="Search devices or signals…" value={search} onChange={event => setSearch(event.target.value)}/></label></div>
      <div className="catalog-filters" aria-label="Filter device types">{categories.map(item => <button type="button" key={item} aria-pressed={category === item} className={`catalog-filter ${category === item ? 'active' : ''}`} onClick={() => setCategory(item)}>{item}</button>)}</div>
      <div className="rs485-device-grid">{visibleDevices.map((device,index) => <article className="rs485-device-card" key={device.name}><div className="rs485-device-card-top"><span className="device-index">{String(index + 1).padStart(2,'0')}</span><span className="rs485-category">{device.category}</span></div><h3>{device.name}</h3><p>{device.signals}</p><div className="device-interface"><span>INTERFACE</span><strong>{device.interface}</strong></div></article>)}</div>
      {!visibleDevices.length && <p className="empty-state">No device types match this search. Try a different sensor, interface or signal.</p>}
      <div className="compatibility-note"><span aria-hidden="true">i</span><p><strong>Check compatibility before specifying hardware.</strong> RS-485 is the electrical interface, not a guarantee that two devices speak the same protocol. Confirm Modbus RTU (or the vendor protocol), register map, baud rate, parity, addressing, isolation and wiring with the manufacturer. Fire alarm panels must remain certified primary life-safety systems; connect only through a panel-approved monitoring interface.</p></div>
    </section>
  </>;
}

/**
 * @brief Find an account ID in common login response/user field spellings.
 * @param {Object} response Raw `/api/login` response.
 * @param {Object} user User object selected from that response.
 * @returns {?string} Normalized account ID, or null when absent.
 */
function getLoginUserId(response, user) {
  const candidates = [user, response?.data?.user, response?.profile, response?.data, response];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    const id = candidate.user_id ?? candidate.USER_ID ?? candidate.userId ?? candidate.userid ?? candidate.USERID ?? candidate.userID ?? candidate.id ?? candidate._id ?? candidate.uid;
    if (id !== undefined && id !== null && String(id).trim()) return String(id).trim();
  }
  return null;
}

/**
 * @brief Normalize array and common wrapped API result shapes to rows.
 * @param {*} result Parsed API result.
 * @param {...string} keys Preferred array properties to inspect.
 * @returns {Array} First matching row array, or an empty array.
 */
function responseRows(result, ...keys) {
  if (Array.isArray(result)) return result;
  for (const key of keys) if (Array.isArray(result?.[key])) return result[key];
  if (result?.data && !Array.isArray(result.data)) return responseRows(result.data, ...keys);
  return [];
}

/**
 * @brief Read owner/account identity from supported database column names.
 * @param {Object} row API or telemetry row.
 * @returns {?string} Owner ID, or null when the row has no owner field.
 */
function rowOwnerId(row) {
  let owner = row?.user_id ?? row?.USER_ID ?? row?.userId ?? row?.userid ?? row?.USERID ?? row?.userID ?? row?.owner_user_id ?? row?.owner_id ?? row?.OWNER_ID ?? row?.ownerId ?? row?.account_id ?? row?.ACCOUNT_ID ?? row?.accountId ?? row?.user;
  if (owner && typeof owner === 'object') owner = owner.user_id ?? owner.USER_ID ?? owner.userId ?? owner.userid ?? owner.USERID ?? owner.id ?? owner._id;
  return owner === undefined || owner === null || String(owner).trim() === '' ? null : String(owner).trim();
}

/**
 * @brief Require an explicit matching owner for registry rows.
 * @param {Object} row Logger registry row.
 * @param {string} userId Signed-in account ID.
 * @returns {boolean} True only when both owner IDs are present and equal.
 */
function belongsToUser(row, userId) {
  const owner = rowOwnerId(row);
  return owner !== null && userId !== undefined && userId !== null && owner === String(userId);
}

/**
 * @brief Accept ownerless telemetry only after its logger is registry-owned.
 * @param {Object} row Telemetry/history record.
 * @param {string} userId Signed-in account ID.
 * @returns {boolean} False for telemetry explicitly owned by another user.
 */
function telemetryBelongsToUser(row, userId) {
  const owner = rowOwnerId(row);
  return owner === null || owner === String(userId);
}

/**
 * @brief Normalize the logger identifier from common IMEI/device columns.
 * @param {Object} row Registry, telemetry, or history row.
 * @returns {?string} Trimmed logger ID, or null when not found.
 */
function rowDeviceId(row) {
  const id = [row?.device_id,row?.logger_id,row?.LOGGER_ID,row?.IMEI,row?.imei,row?.IMEI_NO,row?.imei_no,row?.mac,row?.deviceId,row?.deviceID,row?.id]
    .find(value=>value!==undefined&&value!==null&&String(value).trim()!=='');
  return id === undefined ? null : String(id).trim();
}

/**
 * @brief Match a search term against logger ID, IMEI, or MAC aliases.
 * @param {Object} row Device or telemetry row.
 * @param {string} search User-entered identity filter.
 * @returns {boolean} True when the normalized search is contained in an ID.
 */
function matchesMeterIdentity(row, search) {
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  const identities = [
    row?.device_id,row?.logger_id,row?.LOGGER_ID,row?.IMEI,row?.imei,row?.IMEI_NO,row?.imei_no,
    row?.mac,row?.MAC,row?.mac_address,row?.MAC_ADDRESS,row?.macAddress,row?.deviceId,row?.deviceID,row?.id,
  ];
  return identities.some(value => value !== undefined && value !== null && String(value).toLowerCase().includes(needle));
}

/**
 * @brief Read a telemetry field while tolerating case differences in SQL keys.
 * @param {Object} row Telemetry record.
 * @param {string} field Preferred field name.
 * @returns {*} Field value, or undefined when absent.
 */
function rowHasField(row, field) {
  if (row[field] !== undefined) return row[field];
  const key = Object.keys(row).find(item => item.toLowerCase() === field.toLowerCase());
  return key === undefined ? undefined : row[key];
}

/**
 * @brief Send an authenticated request to the configured Node-RED API.
 * @details Normalizes `/api` prefixes, adds bearer/account identity metadata,
 * checks for blocked HTTPS-to-HTTP requests, and converts HTTP errors to Error.
 * @param {string} path Relative API path, optionally including `/api`.
 * @param {RequestInit} [options={}] Fetch method, headers, and body.
 * @returns {Promise<*>} Parsed JSON response.
 * @throws {Error} On protocol mismatch, invalid HTTP status, or API rejection.
 */
async function request(path, options = {}) {
  const apiUrl = new URL(API_BASE, window.location.origin);
  if (window.location.protocol === 'https:' && apiUrl.protocol === 'http:' && !['localhost','127.0.0.1'].includes(apiUrl.hostname)) {
    throw new Error(`This page uses HTTPS but the API (${API_BASE}) uses HTTP, which the browser blocks. Remove the HTTP API override to use the same-origin /api proxy, or configure an HTTPS API URL.`);
  }
  const headers = new Headers(options.headers || {});
  if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
  const basePath = apiUrl.pathname.replace(/\/+$/, '');
  const requestPath = path.startsWith('/api/') ? path.slice('/api'.length) : path;
  const urlPath = `${basePath}${basePath.endsWith('/api') ? requestPath : path}`;
  const url = new URL(urlPath, apiUrl.origin);
  if (authUserId && !url.pathname.endsWith('/api/login')) {
    // Send common Node-RED user ID spellings while keeping user_id canonical.
    url.searchParams.set('user_id', authUserId);
    url.searchParams.set('userid', authUserId);
    url.searchParams.set('userId', authUserId);
    url.searchParams.set('userID', authUserId);
  }
  const response = await fetch(url.toString(), { ...options, headers, credentials: API_WITH_CREDENTIALS ? 'include' : 'omit' });
  const responseText = await response.text();
  let data = {};
  try { data = JSON.parse(responseText); } catch {}
  if (!response.ok) {
    const isHtml = /<(?:!doctype|html)\b/i.test(responseText);
    const details = data.error || data.message || (!isHtml && responseText.trim().slice(0, 160)) ||
      (response.status === 504 ? 'The API gateway timed out waiting for Node-RED. Check that Node-RED and its database are reachable.' : '');
    throw new Error(details ? `${options.method || 'GET'} ${url.pathname} failed (${response.status}): ${details}` : `${options.method || 'GET'} ${url.pathname} failed (${response.status})`);
  }
  return data;
}

/** @brief Load the Cashfree hosted-checkout SDK once for the current page. */
function loadCashfreeSdk() {
  if (window.Cashfree) return Promise.resolve(window.Cashfree);
  if (!cashfreeSdkPromise) cashfreeSdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.async = true;
    script.dataset.cashfreeSdk = 'true';
    script.onload = () => window.Cashfree ? resolve(window.Cashfree) : reject(new Error('Cashfree Checkout did not initialize.'));
    script.onerror = () => reject(new Error('Could not load Cashfree Checkout. Check your network connection and retry.'));
    document.head.appendChild(script);
  }).catch(error => { cashfreeSdkPromise = null; throw error; });
  return cashfreeSdkPromise;
}

/** @brief Format empty and timestamp-like cell values for data tables. */
const label = (value, fallback = '—') => value === null || value === undefined || value === '' ? fallback : typeof value === 'string' && /^\d{4}-\d{2}-\d{2}[T ]/.test(value) ? date(value) : value;
/** @brief Format a finite numeric value to a fixed precision or an em dash. */
const number = (value, places = 2) => value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value)) ? Number(value).toFixed(places) : '—';
/** @brief Format a valid timestamp in the browser locale, including its zone. */
const date = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' }) : 'Unknown';
/** @brief Resolve a record time using the database and device timestamp aliases. */
const telemetryTime = row => row.db_stored_at || row.TIMESTAMP || row.timestamp || row.created_at;
const DEFAULT_WATCHDOG_MINUTES = 1;

/**
 * @brief Resolve and bound a logger's watchdog threshold.
 * @param {string} deviceId Logger ID.
 * @param {Object} periods Per-logger threshold map in whole minutes.
 * @returns {number} Configured 1–1440 minute period, defaulting to one minute.
 */
function watchdogMinutes(deviceId, periods) {
  const configured = Number(periods[deviceId]);
  return Number.isFinite(configured) && configured >= 1 && configured <= 1440 ? configured : DEFAULT_WATCHDOG_MINUTES;
}

/**
 * @brief Collapse telemetry rows into one latest snapshot per logger.
 * @param {Array<Object>} rows Telemetry rows returned by `/api/telemetry`.
 * @returns {Array<Object>} Sorted logger models with status, timestamp, and raw row.
 */
function normalizeDevices(rows) {
  const byId = new Map();
  rows.forEach(row => {
    const id = rowDeviceId(row);
    if (!id) return;
    const existing = byId.get(String(id));
    const timestamp = row.db_stored_at || row.TIMESTAMP || row.timestamp;
    if (!existing || (timestamp && new Date(timestamp) > new Date(existing.raw.db_stored_at || existing.raw.TIMESTAMP || existing.raw.timestamp || 0))) {
      byId.set(String(id), {
        id: String(id), raw: row, lastUpdated: date(timestamp),
        status: row.ISTAT === undefined || row.ISTAT === null ? 'Unknown' : Number(row.ISTAT) === 0 ? 'Online' : 'Fault',
        solution: row.solution_type || row.solution || '—',
        version: row.application_version || row.app_version || '—',
        vendor: row.vendor || '—', name: row.device_name || row.name || String(id),
      });
    }
  });
  return Array.from(byId.values()).sort((a, b) => a.id.localeCompare(b.id));
}

/** @brief Render the shared decorative IOT SCADA brand mark. */
function BrandMark({ logo }) {
  return <span className="brand-mark" aria-hidden="true">{logo
    ? <img src={logo} alt="" />
    : <svg viewBox="0 0 40 40" focusable="false"><rect width="40" height="40" rx="12" fill="#3978ee"/><path d="M7 22h7l4-9 6 16 5-11h4" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/><circle cx="33" cy="18" r="2" fill="#9debd1"/></svg>}
  </span>;
}

/**
 * @brief Convert a non-empty telemetry scalar to a number.
 * @param {*} value Raw API value.
 * @returns {number} Numeric value, or NaN for missing/blank input.
 */
function telemetryValue(value) {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return NaN;
  return Number(value);
}

/**
 * @brief Render primary application navigation.
 * @param {Object} props Component options.
 * @param {string} props.activeMenu Current top-level view ID.
 * @param {Function} props.setActiveMenu Opens a top-level view.
 * @returns {JSX.Element} Responsive desktop sidebar or mobile bottom navigation.
 */
function Sidebar({ activeMenu, setActiveMenu, brandLogo, brandTagline }) {
  const menus = [
    ['overview', '⌂', 'Overview'], ['devices', '▣', 'Loggers'],
    ['solutions', '◇', 'Solutions'],
    ['sites', '⌖', 'Sites & map'],
    ['alarms', '!', 'Alarm history'],
    ['reports', '▤', 'Reports'],
    ['commands', '⇧', 'Device config'],
    ['notifications', '⚙', 'Settings'],
  ];
  return <aside className="sidebar">
    <div className="sidebar-brand"><BrandMark logo={brandLogo}/><span className="sidebar-brand-copy"><strong>IOT SCADA</strong>{brandTagline && <small>{brandTagline}</small>}</span></div>
    <nav className="sidebar-nav">{menus.map(([id, icon, title]) =>
      <button key={id} title={title} aria-label={title} aria-current={activeMenu === id ? 'page' : undefined} className={`nav-item ${activeMenu === id ? 'active' : ''}`} onClick={() => setActiveMenu(id)}>
        <span className="nav-item-left"><span>{icon}</span>{title}</span><span>›</span>
      </button>
    )}</nav>
    <div className="sidebar-footer">POWERED BY DATAHEAVEN</div>
  </aside>;
}

/**
 * @brief Render global filtering, sync, notification, help, theme, and account tools.
 * @details Notification rows delegate logger/feature navigation to `onOpenAlarm`.
 * @param {Object} props Header state and navigation callbacks.
 * @returns {JSX.Element} Responsive application header.
 */
function AppHeader({ sectionTitle, imeiFilter, onFilterChange, alarms, onOpenAlarm, theme, onThemeChange, themeMode, onToggleThemeMode, user, onSettings, onSignOut, lastRefresh }) {
  const displayName = user?.full_name || user?.name || user?.email || 'Account';
  const initial = displayName.charAt(0).toUpperCase();
  return <header className="top-header">
    <div className="header-left"><span>⌂</span><span>›</span><span>{sectionTitle}</span></div>
    <label className="global-imei-filter"><span aria-hidden="true">⌕</span><input type="search" aria-label="Filter all views by IMEI, MAC or device ID" placeholder="Filter IMEI / MAC / device ID…" value={imeiFilter} onChange={event=>onFilterChange(event.target.value)}/>{imeiFilter&&<button type="button" aria-label="Clear meter identity filter" onClick={()=>onFilterChange('')}>×</button>}</label>
    <div className="header-right">
      <span className="live-indicator" aria-label={`Device sync${lastRefresh ? ` at ${lastRefresh.toLocaleTimeString()}` : ''}`}><span className="sync-pulse" aria-hidden="true">●</span><span className="sync-label">Device sync</span><time>{lastRefresh ? lastRefresh.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'Syncing'}</time></span>
      <ThemeSelect theme={theme} onChange={onThemeChange}/>
      <ThemeModeToggle mode={themeMode} onToggle={onToggleThemeMode}/>
      <details className="header-popover notifications-popover">
        <summary aria-label={`Notifications, ${alarms.length} triggered alarms`} title="Notifications">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
          {alarms.length > 0 && <span className="header-badge">{alarms.length > 99 ? '99+' : alarms.length}</span>}
        </summary>
        <div className="header-popover-panel notification-panel"><div className="popover-heading"><strong>Triggered alarms</strong><span>{alarms.length}</span></div>
          {alarms.length ? <div className="notification-list">{alarms.slice(0,10).map(alarm=><button type="button" className="notification-row" key={alarm.id} onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');onOpenAlarm(alarm);}}><span className={`alarm-severity ${alarm.priority.toLowerCase()}`}>{alarm.priority}</span><strong>{alarm.device}</strong><small>{alarm.message}</small></button>)}</div> : <p className="notification-empty">No active alarms.</p>}
          {alarms.length > 10 && <small className="notification-more">Showing 10 of {alarms.length} alarms</small>}
        </div>
      </details>
      <details className="header-popover help-popover"><summary aria-label="Help and support" title="Help and support"><span className="help-symbol">?</span></summary><div className="header-popover-panel help-panel"><strong>Help & support</strong><p>For account access, logger assignment, or whitelist issues, contact your platform administrator.</p><button type="button" className="btn-secondary" onClick={onSettings}>Open settings</button></div></details>
      <details className="header-popover account-popover"><summary aria-label="Account menu"><span className="user-avatar">{initial}</span><span className="account-name">{displayName}</span><span className="account-chevron" aria-hidden="true">⌄</span></summary><div className="header-popover-panel account-panel"><strong>{displayName}</strong>{user?.email&&<small>{user.email}</small>}<button type="button" onClick={onSettings}>Settings</button><button type="button" className="sign-out-action" onClick={onSignOut}>Sign out</button></div></details>
    </div>
  </header>;
}

/**
 * @brief Render tabs for a selected logger workspace.
 * @param {Object} props Active tab ID and selection callback.
 * @returns {JSX.Element} Accessible tab list for overview, records, graph, analysis, and operations.
 */
function LoggerTabs({ activeTab, onChange }) {
  const tabs = [
    ['overview', 'Overview'],
    ['data', 'Logged data'],
    ['graph', 'Graph'],
    ['derived', 'Derived columns'],
    ['alarms', 'Alarms'],
    ['energy', 'Energy'],
  ];
  return <nav className="logger-tabs" aria-label="Logger sections" role="tablist">
    {tabs.map(([id, title]) => <button
      key={id}
      type="button"
      role="tab"
      aria-selected={activeTab === id}
      className={`logger-tab ${activeTab === id ? 'active' : ''}`}
      onClick={() => onChange(id)}
    >{title}</button>)}
  </nav>;
}

/**
 * @brief Render the selected logger identity and return navigation.
 * @param {Object} props Logger model and back callback.
 * @returns {JSX.Element} Logger workspace heading and current status.
 */
function DeviceOverview({ device, onBack }) {
  return <section className="logger-heading">
    <button className="back-btn" onClick={onBack}>← All loggers</button>
    <div className="logger-heading-info"><span className="eyebrow">LOGGER WORKSPACE</span><h1>{device.name}</h1><span className="logger-heading-id">{device.id}</span></div>
    <span className={`device-status ${device.status.toLowerCase()}`}>{device.status}</span>
  </section>;
}

/**
 * @brief Render selected live telemetry metrics for one logger.
 * @param {Object} props Logger model, available numeric fields, and saved selection.
 * @returns {JSX.Element} Parameter picker and metric tiles.
 */
function LoggerMetricsPanel({ device, fields, selectedMetrics, onMetricChange }) {
  return <section className="info-card logger-parameters-card">
    <div className="section-heading">
      <div><h2 className="card-title">Latest measurements</h2><p className="card-subtitle">Choose the parameters you want to see for this logger. Your selection is saved per logger.</p></div>
      <details className="logger-parameter-picker">
        <summary>Choose parameters <span>{selectedMetrics.length}</span></summary>
        <div className="overview-metric-options">
          <strong>Visible measurements</strong>
          {fields.map(field => <label key={field}>
            <input type="checkbox" checked={selectedMetrics.includes(field)} onChange={() => onMetricChange(device.id, field)}/>
            <span>{metricName(field)}</span>
            <b>{number(device.raw[field])}</b>
          </label>)}
          {!fields.length && <small>No numeric parameters are available in the latest report.</small>}
        </div>
      </details>
    </div>
    <section className="logger-metrics-grid" aria-label="Latest logger measurements">
      {selectedMetrics.map(field => <article className="logger-metric-card" key={field}><span>{metricName(field)}</span><strong>{number(device.raw[field])}</strong><small>Latest reading</small></article>)}
      {!selectedMetrics.length && <div className="empty-state">Choose at least one numeric parameter to display.</div>}
    </section>
  </section>;
}

/**
 * @brief Render a searchable, sortable, paginated list of owned loggers.
 * @param {Object} props Device models, loading/error state, and row actions.
 * @returns {JSX.Element} Device toolbar, table, and pagination controls.
 */
function DeviceList({ devices, loading, error, refresh, onRowClick, onAdd, onRenew, imeiFilter }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [sort, setSort] = useState({ key: 'id', direction: 1 });
  useEffect(()=>setPage(1),[imeiFilter]);
  const filtered = useMemo(() => devices.filter(d => [d.id,d.name,d.solution,d.vendor,d.version,d.status].join(' ').toLowerCase().includes(query.toLowerCase())).sort((a,b) => String(a[sort.key] || '').localeCompare(String(b[sort.key] || '')) * sort.direction), [devices, query, sort]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice((page - 1) * pageSize, page * pageSize);
  useEffect(() => setPage(current => Math.min(current, pageCount)), [pageCount]);
  const toggleSort = key => { setPage(1); setSort(current => ({ key, direction: current.key === key ? -current.direction : 1 })); };
  return <>
    <div className="toolbar-section"><div className="results-count">{loading ? 'Updating…' : `Showing ${filtered.length ? (page - 1) * pageSize + 1 : 0}–${Math.min(page * pageSize, filtered.length)} of ${filtered.length} devices`}</div>
      <div className="action-buttons"><button className="btn-secondary" onClick={refresh} disabled={loading}>{loading ? '↻ Updating' : '↻ Refresh'}</button><button className="btn-primary" onClick={onAdd}>＋ Add data logger</button></div>
    </div>
    {error && <div className="error-banner" role="alert">{error} <button className="btn-secondary" onClick={refresh}>Retry</button></div>}
    <div className="table-container"><div className="filter-header">⌕ <input aria-label="Filter devices" placeholder="Search devices, vendor, status…" value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} /></div>
      <div className="table-scroll"><table className="data-table"><thead><tr>
        { [['id','Device'],['status','Status'],['validUntil','Valid until'],['lastUpdated','Last update']].map(([key,title]) => <th key={key}><button className="sort-button" onClick={() => toggleSort(key)}>{title} {sort.key === key ? (sort.direction === 1 ? '↑' : '↓') : '↕'}</button></th>)}<th>Renewal</th>
      </tr></thead><tbody>{visible.length ? visible.map(d => <tr key={d.id} onClick={() => onRowClick(d)} tabIndex="0" onKeyDown={e => e.key === 'Enter' && onRowClick(d)}>
        <td><span className="imei-link">{d.name}</span><small className="device-id">{d.id}</small></td><td><span className={`device-status ${d.status.toLowerCase()}`}>{d.status}</span></td><td>{d.validUntil ? new Date(`${d.validUntil}T00:00:00`).toLocaleDateString() : '—'}</td><td>{d.lastUpdated}</td><td><button className="btn-secondary" onClick={e=>{e.stopPropagation();onRenew(d);}}>Renew</button></td>
      </tr>) : <tr><td colSpan="5" className="empty-state">{loading ? 'Loading devices…' : error ? 'Device status is unavailable.' : devices.length ? 'No devices match your search.' : imeiFilter ? 'No loggers match this IMEI filter.' : 'No data loggers have been registered yet.'}</td></tr>}</tbody></table></div>
      <div className="pagination-footer"><label>Rows per page <select value={pageSize} onChange={e => {setPageSize(Number(e.target.value));setPage(1);}}>{[10,25,50,100].map(n => <option key={n}>{n}</option>)}</select></label>
        <div className="page-controls"><button className="page-btn" disabled={page === 1} onClick={() => setPage(1)}>«</button><button className="page-btn" disabled={page === 1} onClick={() => setPage(page - 1)}>‹</button><span>{page} / {pageCount}</span><button className="page-btn" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>›</button><button className="page-btn" disabled={page >= pageCount} onClick={() => setPage(pageCount)}>»</button></div>
      </div>
    </div>
  </>;
}


/**
 * @brief Collect logger identity and submit it for authenticated account linking.
 * @param {Object} props Modal close/create callbacks and save/error state.
 * @returns {JSX.Element} Accessible add-logger dialog.
 */
function AddDataLoggerModal({ onClose, onCreate, saving, error, existingLogger }) {
  const [deviceId,setDeviceId]=useState(existingLogger?.id || ''); const [name,setName]=useState(existingLogger?.name || ''); const [solution,setSolution]=useState(existingLogger?.solution && existingLogger.solution !== '—' ? existingLogger.solution : ''); const [validUntil,setValidUntil]=useState(''); const [phone,setPhone]=useState('');
  const currentDate = new Date();
  const today = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(currentDate.getDate()).padStart(2, '0')}`;
  const toDateInput = value => { const raw=String(value||''); if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0,10); const date=new Date(value); return Number.isNaN(date.getTime()) ? '' : `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; };
  const oldExpiry=toDateInput(existingLogger?.validUntil);
  const oldExpiryIsCurrent=!!oldExpiry && oldExpiry >= today;
  const minValidUntil=existingLogger && oldExpiryIsCurrent ? (()=>{const d=new Date(`${oldExpiry}T00:00:00Z`);d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);})() : today;
  const startDate=existingLogger && oldExpiryIsCurrent ? minValidUntil : today;
  const dayCount=validUntil && validUntil>=startDate ? Math.floor((Date.parse(`${validUntil}T00:00:00Z`)-Date.parse(`${startDate}T00:00:00Z`))/86400000)+1 : 0;
  const estimate=dayCount*15;
  return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="add-logger-title"><div className="modal-heading"><div><span className="eyebrow">DEVICE REGISTRY</span><h2 id="add-logger-title">{existingLogger?'Renew data logger':'Add data logger'}</h2></div><button className="modal-close" aria-label="Close dialog" onClick={onClose}>×</button></div><p className="card-subtitle">{existingLogger?'Extend this logger’s access through the selected expiry date.':'Register a logger to your account.'} Price estimate: ₹15 per logger per day. The server calculates the final amount.</p>{error&&<div className="error-banner" role="alert">{error}</div>}<form className="logger-form" onSubmit={e=>{e.preventDefault();onCreate({device_id:deviceId.trim(),name:name.trim(),solution_type:solution.trim(),valid_until:validUntil,customer_phone:phone.trim(),order_type:existingLogger?'RENEWAL':'NEW'});}}><label>Logger ID<input autoFocus required readOnly={!!existingLogger} value={deviceId} onChange={e=>setDeviceId(e.target.value)} placeholder="IMEI or device identifier"/></label><label>Display name<input required readOnly={!!existingLogger} value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Rooftop inverter 01"/></label>{!existingLogger&&<label>Solution type <span className="optional-label">Optional</span><input value={solution} onChange={e=>setSolution(e.target.value)} placeholder="e.g. on-grid rooftop"/></label>}<label>Payment phone number<input type="tel" inputMode="numeric" autoComplete="tel-national" pattern="[6-9][0-9]{9}" maxLength="10" required value={phone} onChange={e=>setPhone(e.target.value.replace(/\D/g,'').slice(0,10))} placeholder="10-digit Indian mobile number"/></label><label>Valid until<input type="date" required min={minValidUntil} value={validUntil} onChange={e=>setValidUntil(e.target.value)}/></label><div className="logger-price-estimate" aria-live="polite">{dayCount ? <>Estimated charge: <strong>₹{estimate.toFixed(2)} INR</strong> <span>({dayCount} {dayCount===1?'day':'days'} × ₹15)</span></> : <>Choose a valid expiry date to see the estimated charge.</>}</div><div className="modal-actions"><button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button><button type="submit" className="btn-primary" disabled={saving||!dayCount}>{saving?'Opening checkout…':existingLogger?'Pay and renew logger':'Pay and add logger'}</button></div></form><p className="security-hint">Logger access updates after the server confirms payment. Renewal starts after the current expiry date when still active.</p></section></div>;
}

/**
 * @brief Render interactive telemetry series and chart tools.
 * @details Supports five render modes, time presets, X-axis choice, overlays,
 * pointer-anchored wheel zoom, touch pan/pinch, keyboard zoom, hover crosshair,
 * CSV export, and fullscreen.
 * @param {Object} props Chart points, numeric keys, and initial Y-axis key.
 * @returns {JSX.Element} Chart controls and SVG plot, or an insufficient-data state.
 */
function TrendChart({ points, metricFields, initialMetric }) {
  const [xField, setXField] = useState('time');
  const [overlayFields, setOverlayFields] = useState([]);
  const [zoom, setZoom] = useState(1);
  const [rangeStart, setRangeStart] = useState(0);
  const [chartType, setChartType] = useState('area');
  const [rangePreset, setRangePreset] = useState('all');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hovered, setHovered] = useState(null);
  const activePointers = useRef(new Map());
  const gesture = useRef(null);
  const chartRef = useRef(null);
  useEffect(() => {
    const updateFullscreen = () => setIsFullscreen(document.fullscreenElement === chartRef.current);
    document.addEventListener('fullscreenchange', updateFullscreen);
    return () => document.removeEventListener('fullscreenchange', updateFullscreen);
  }, []);
  const metricKeys = Array.from(new Set(metricFields));
  const activeFields = [initialMetric, ...overlayFields].filter((key, index, all) => key && metricKeys.includes(key) && all.indexOf(key) === index);
  const seriesColors = ['#3978ee', '#e27635', '#13a27c', '#9b59b6', '#d14d72', '#68778b'];
  const xValue = point => xField === 'time' ? point.at : xField === 'record' ? point.index : point.values[xField];
  const rangeDurations = { '1h': 60 * 60 * 1000, '6h': 6 * 60 * 60 * 1000, '24h': 24 * 60 * 60 * 1000, '7d': 7 * 24 * 60 * 60 * 1000 };
  const latestTimestamp = points.reduce((latest, point) => Number.isFinite(point.at) ? Math.max(latest, point.at) : latest, -Infinity);
  const rangeCutoff = rangePreset === 'all' || !Number.isFinite(latestTimestamp) ? -Infinity : latestTimestamp - rangeDurations[rangePreset];
  const rangedPoints = points.filter(point => point.at >= rangeCutoff);
  const timeOrderedPoints = rangedPoints.slice().sort((first, second) => first.at - second.at);
  const firstReading = timeOrderedPoints[0]?.values[initialMetric];
  const latestReading = timeOrderedPoints[timeOrderedPoints.length - 1]?.values[initialMetric];
  const readingChange = Number.isFinite(firstReading) && Number.isFinite(latestReading) ? latestReading - firstReading : NaN;
  const valid = rangedPoints
    .map(point => ({ ...point, x: xValue(point) }))
    .filter(point => Number.isFinite(point.x) && activeFields.some(key => Number.isFinite(point.values[key])))
    .sort((a, b) => a.x - b.x || a.at - b.at);

  if (valid.length < 2 || !activeFields.length) return <div className="chart-empty">Not enough numeric records to plot this time range.</div>;

  const xMin = valid[0].x;
  const xMax = valid[valid.length - 1].x;
  const xSpan = xMax - xMin || 1;
  const windowSpan = xSpan / zoom;
  const windowMin = xMin + Math.max(0, Math.min(xSpan - windowSpan, rangeStart));
  const windowMax = windowMin + windowSpan;
  let visible = valid.filter(point => point.x >= windowMin && point.x <= windowMax);
  if (!visible.length) {
    const center = (windowMin + windowMax) / 2;
    visible = [valid.reduce((best, point) => Math.abs(point.x - center) < Math.abs(best.x - center) ? point : best, valid[0])];
  }
  const sampled = visible.filter((_, index) => index % Math.max(1, Math.ceil(visible.length / 800)) === 0 || index === visible.length - 1);
  const values = visible.flatMap(point => activeFields.map(key => point.values[key]).filter(Number.isFinite));
  const rawMin = values.reduce((min, value) => Math.min(min, value), Infinity);
  const rawMax = values.reduce((max, value) => Math.max(max, value), -Infinity);
  const yPadding = (rawMax - rawMin || Math.abs(rawMax) * 0.1 || 1) * 0.08;
  const yMin = rawMin - yPadding;
  const yMax = rawMax + yPadding;
  const width = 720;
  const height = 250;
  const left = 58;
  const right = 14;
  const top = 14;
  const bottom = 38;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const xPosition = value => left + ((value - windowMin) / (windowMax - windowMin || 1)) * plotWidth;
  const yPosition = value => top + ((yMax - value) / (yMax - yMin)) * plotHeight;
  const xLabel = value => xField === 'time'
    ? new Date(value).toLocaleString()
    : xField === 'record' ? `Record ${Math.round(value)}` : Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 });
  const formatValue = value => Number(value).toLocaleString(undefined, { maximumFractionDigits: 3 });
  const xTicks = Array.from({ length: 5 }, (_, index) => windowMin + ((windowMax - windowMin) * index) / 4);
  const yTicks = Array.from({ length: 5 }, (_, index) => yMin + ((yMax - yMin) * index) / 4);
  const seriesData = activeFields.map((key, index) => {
    const series = sampled.filter(point => Number.isFinite(point.values[key]));
    return { key, color: seriesColors[index % seriesColors.length], points: series, coords: series.map(point => `${xPosition(point.x)},${yPosition(point.values[key])}`).join(' ') };
  });
  const barBaseline = yPosition(Math.max(yMin, Math.min(0, yMax)));
  const barWidth = Math.max(2, (plotWidth / Math.max(sampled.length, 1) / activeFields.length) * 0.72);
  const updateHover = event => {
    if (event.pointerType !== 'mouse') return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const pointerX = Math.max(left, Math.min(width - right, ((event.clientX - bounds.left) / bounds.width) * width));
    const targetX = windowMin + ((pointerX - left) / plotWidth) * (windowMax - windowMin);
    const nearest = visible.reduce((best, point) => Math.abs(point.x - targetX) < Math.abs(best.x - targetX) ? point : best, visible[0]);
    setHovered(nearest);
  };
  const clampRangeStart = value => Math.max(0, Math.min(xSpan - windowSpan, value));
  const changeZoom = (amount, anchorRatio = 0.5) => {
    const nextZoom = Math.min(16, Math.max(1, Number((zoom * amount).toFixed(2))));
    const anchor = xMin + rangeStart + windowSpan * anchorRatio;
    const nextSpan = xSpan / nextZoom;
    setRangeStart(Math.max(0, Math.min(xSpan - nextSpan, anchor - xMin - nextSpan * anchorRatio)));
    setZoom(nextZoom);
  };
  const selectRange = preset => {
    setRangePreset(preset);
    setZoom(1);
    setRangeStart(0);
    setHovered(null);
  };
  const toggleFullscreen = () => {
    if (document.fullscreenElement === chartRef.current) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      chartRef.current?.requestFullscreen?.().catch(() => {});
    }
  };
  const handlePointerDown = event => {
    if (event.pointerType === 'mouse') return;
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const currentPointers = Array.from(activePointers.current.values());
    if (currentPointers.length === 2) {
      const bounds = event.currentTarget.getBoundingClientRect();
      const centerX = (currentPointers[0].x + currentPointers[1].x) / 2;
      const svgX = (centerX - bounds.left) / bounds.width * width;
      const anchorRatio = Math.max(0, Math.min(1, (svgX - left) / plotWidth));
      gesture.current = {
        type: 'pinch',
        distance: Math.hypot(currentPointers[1].x - currentPointers[0].x, currentPointers[1].y - currentPointers[0].y),
        zoom,
        rangeStart,
        anchorRatio,
      };
    } else {
      gesture.current = { type: 'pan', x: event.clientX, zoom, rangeStart };
    }
    setHovered(null);
  };
  const handlePointerMove = event => {
    const activePointer = activePointers.current.get(event.pointerId);
    if (!activePointer) {
      updateHover(event);
      return;
    }
    activePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const currentPointers = Array.from(activePointers.current.values());
    const bounds = event.currentTarget.getBoundingClientRect();
    if (currentPointers.length === 2 && gesture.current?.type === 'pinch') {
      const distance = Math.hypot(currentPointers[1].x - currentPointers[0].x, currentPointers[1].y - currentPointers[0].y);
      const nextZoom = Math.min(16, Math.max(1, gesture.current.zoom * distance / Math.max(gesture.current.distance, 1)));
      const nextSpan = xSpan / nextZoom;
      const anchor = xMin + gesture.current.rangeStart + (xSpan / gesture.current.zoom) * gesture.current.anchorRatio;
      setZoom(nextZoom);
      setRangeStart(Math.max(0, Math.min(xSpan - nextSpan, anchor - xMin - nextSpan * gesture.current.anchorRatio)));
    } else if (currentPointers.length === 1 && gesture.current?.type === 'pan') {
      const delta = (gesture.current.x - event.clientX) / bounds.width * width / plotWidth * (xSpan / gesture.current.zoom);
      setRangeStart(clampRangeStart(gesture.current.rangeStart + delta));
    }
  };
  const handlePointerUp = event => {
    activePointers.current.delete(event.pointerId);
    const remaining = Array.from(activePointers.current.values());
    if (remaining.length === 1) gesture.current = { type: 'pan', x: remaining[0].x, zoom, rangeStart };
    else if (!remaining.length) gesture.current = null;
  };
  const toggleOverlay = key => setOverlayFields(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key]);
  const rangeLabel = rangePreset === 'all' ? 'All available data' : `Last ${rangePreset.toUpperCase()}`;
  const areaGradientId = `telemetry-area-${initialMetric.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

  return <div className={`chart-wrap ${isFullscreen ? 'is-fullscreen' : ''}`} ref={chartRef}>
    <div className="chart-summary">
      <div className="chart-summary-metric"><span className="eyebrow">LOGGER TELEMETRY</span><strong>{metricName(initialMetric)}</strong><small>{rangeLabel} · {visible.length.toLocaleString()} points</small></div>
      <div className="chart-summary-reading"><strong>{Number.isFinite(latestReading)?formatValue(latestReading):'—'}</strong><span>Latest reading</span><span className={`chart-reading-change ${!Number.isFinite(readingChange)||readingChange===0?'neutral':readingChange>0?'positive':'negative'}`}>{Number.isFinite(readingChange)?`${readingChange>0?'+':''}${formatValue(readingChange)} in range`:'Change unavailable'}</span></div>
    </div>
    <div className="chart-tools">
      <label className="chart-axis-control">X axis
        <select aria-label="Graph horizontal axis" value={xField} onChange={event => { setXField(event.target.value); setZoom(1); setRangeStart(0); setHovered(null); }}>
          <option value="time">Timestamp</option>
          <option value="record">Record number</option>
          {metricKeys.map(key => <option key={key} value={key}>{metricName(key)}</option>)}
        </select>
      </label>
      <div className="chart-tool-actions">
        <label className="chart-type-control">Chart type<select aria-label="Chart type" value={chartType} onChange={event=>setChartType(event.target.value)}><option value="line">Line</option><option value="area">Area</option><option value="step">Step</option><option value="scatter">Scatter</option><option value="bar">Bars</option></select></label>
        <details className="chart-overlay">
          <summary>Overlay metrics{overlayFields.length ? ` (${overlayFields.length})` : ''}</summary>
          <div className="chart-overlay-options">{metricKeys.filter(key => key !== initialMetric).map(key => <label key={key}><input type="checkbox" checked={overlayFields.includes(key)} onChange={() => toggleOverlay(key)}/>{metricName(key)}</label>)}</div>
        </details>
        <div className="chart-zoom-controls" aria-label="Chart zoom controls">
          <button type="button" className="page-btn" aria-label="Zoom out" title="Zoom out" disabled={zoom <= 1} onClick={() => changeZoom(0.7)}>−</button>
          <span>{zoom.toFixed(1)}×</span>
          <button type="button" className="page-btn" aria-label="Zoom in" title="Zoom in" disabled={zoom >= 16} onClick={() => changeZoom(1.5)}>+</button>
          <button type="button" className="btn-secondary chart-reset" disabled={zoom === 1} onClick={() => {setZoom(1);setRangeStart(0);}}>Reset</button>
        </div>
      </div>
    </div>
    <div className="chart-subtools"><div className="chart-range-control" role="group" aria-label="Chart time range">{[['1h','1H'],['6h','6H'],['24h','1D'],['7d','1W'],['all','ALL']].map(([value,labelText])=><button type="button" key={value} className={rangePreset===value?'active':''} aria-pressed={rangePreset===value} onClick={()=>selectRange(value)}>{labelText}</button>)}</div><div className="chart-export-controls"><button type="button" className="btn-secondary" onClick={()=>downloadCsv(timeOrderedPoints.map(point=>({timestamp:date(point.at),...point.values})),`graph-${initialMetric}-${new Date().toISOString().slice(0,10)}.csv`)} disabled={!timeOrderedPoints.length}>Export CSV</button><button type="button" className="btn-secondary chart-fullscreen" aria-label={isFullscreen?'Exit fullscreen chart':'Expand chart'} title={isFullscreen?'Exit fullscreen chart':'Expand chart'} onClick={toggleFullscreen}>{isFullscreen?'⊡':'⛶'}</button></div></div>
    <div className="chart-caption"><span>Hover for exact X/Y · drag or pinch to pan/zoom · wheel to zoom{overlayFields.length?' · overlays share one Y scale':''}</span></div>
    <div className="chart-legend">{activeFields.map((key,index)=><span key={key}><i style={{background:seriesColors[index % seriesColors.length]}}/>{metricName(key)}</span>)}</div>
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={`Interactive ${chartType} telemetry graph`} tabIndex="0" onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp} onLostPointerCapture={handlePointerUp} onPointerLeave={() => {if (!activePointers.current.size) setHovered(null);}} onWheel={event => { event.preventDefault(); event.stopPropagation(); const bounds=event.currentTarget.getBoundingClientRect(); const svgX=(event.clientX-bounds.left)/bounds.width*width; const anchorRatio=Math.max(0,Math.min(1,(svgX-left)/plotWidth)); changeZoom(event.deltaY < 0 ? 1.2 : 0.83,anchorRatio); }} onKeyDown={event=>{if(event.key==='+'||event.key==='='){event.preventDefault();changeZoom(1.5);}else if(event.key==='-'){event.preventDefault();changeZoom(0.7);}else if(event.key==='Escape'){setZoom(1);setRangeStart(0);}}}>
      <defs><linearGradient id={areaGradientId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#3f6bff" stopOpacity=".44"/><stop offset="100%" stopColor="#3f6bff" stopOpacity=".015"/></linearGradient></defs>
      {yTicks.map((tick, index) => <g key={`y-${index}`}><path className="chart-gridline" d={`M${left} ${yPosition(tick)}H${width-right}`}/><text className="chart-axis-label" x={left-8} y={yPosition(tick)+4} textAnchor="end">{formatValue(tick)}</text></g>)}
      {xTicks.map((tick, index) => <g key={`x-${index}`}><path className="chart-gridline chart-gridline-vertical" d={`M${xPosition(tick)} ${top}V${height-bottom}`}/><text className="chart-axis-label" x={xPosition(tick)} y={height-12} textAnchor={index===0?'start':index===4?'end':'middle'}>{xField==='time'?new Date(tick).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):formatValue(tick)}</text></g>)}
      {seriesData.map(series=>{
        if(!series.points.length) return null;
        if(chartType==='area'){
          const first=series.points[0];const last=series.points[series.points.length-1];
          const areaPath=`M${xPosition(first.x)},${barBaseline} L${series.points.map(point=>`${xPosition(point.x)},${yPosition(point.values[series.key])}`).join(' L')} L${xPosition(last.x)},${barBaseline} Z`;
          return <path key={series.key} d={areaPath} fill={`url(#${areaGradientId})`} stroke={series.color} strokeWidth="2" vectorEffect="non-scaling-stroke"/>;
        }
        if(chartType==='step'){
          const stepPath=series.points.map((point,index)=>index===0?`M${xPosition(point.x)},${yPosition(point.values[series.key])}`:`H${xPosition(point.x)} V${yPosition(point.values[series.key])}`).join(' ');
          return <path key={series.key} d={stepPath} fill="none" stroke={series.color} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>;
        }
        if(chartType==='scatter') return series.points.map((point,index)=><circle key={`${series.key}-${index}`} cx={xPosition(point.x)} cy={yPosition(point.values[series.key])} r="3" fill={series.color} fillOpacity=".78"/>);
        if(chartType==='bar') return series.points.map((point,index)=>{
          const valueY=yPosition(point.values[series.key]);
          const groupWidth=plotWidth/Math.max(sampled.length,1);
          const offset=activeFields.indexOf(series.key)*barWidth;
          return <rect key={`${series.key}-${index}`} x={xPosition(point.x)-groupWidth/2+offset} y={Math.min(valueY,barBaseline)} width={barWidth} height={Math.max(1,Math.abs(barBaseline-valueY))} fill={series.color} fillOpacity=".75"/>;
        });
        return <polyline key={series.key} className="chart-line" points={series.coords} style={{stroke:series.color}}/>;
      })}
      {hovered && <path className="chart-crosshair" d={`M${xPosition(hovered.x)} ${top}V${height-bottom}${Number.isFinite(hovered.values[initialMetric])?` M${left} ${yPosition(hovered.values[initialMetric])}H${width-right}`:''}`}/>}
      {hovered && activeFields.map((key, index) => Number.isFinite(hovered.values[key]) && <circle key={key} cx={xPosition(hovered.x)} cy={yPosition(hovered.values[key])} r="4" fill={seriesColors[index % seriesColors.length]} stroke="white" strokeWidth="2"/>)}
    </svg>
    {hovered && <div className="chart-hover-details" role="status"><strong>{xField==='time'?xLabel(hovered.x):`${xLabel(hovered.x)} · ${new Date(hovered.at).toLocaleString()}`}</strong>{activeFields.map((key,index)=>Number.isFinite(hovered.values[key])&&<span key={key}><i style={{background:seriesColors[index % seriesColors.length]}}/>{metricName(key)}: <b>{formatValue(hovered.values[key])}</b></span>)}</div>}
    <div className="chart-times"><span>{xLabel(windowMin)}</span><span>{xLabel(windowMax)}</span></div>
  </div>;
}

/**
 * @brief Map known telemetry keys to user-facing labels.
 * @param {string} field Raw telemetry/formula key.
 * @returns {string} Friendly label or normalized key name.
 */
function metricName(field) {
  return ({AVERAGE_VOLTAGE_LN:'Voltage (V)',CURRENT_I1:'Current (A)',AVERAGE_PF:'Power factor',FREQUENCY:'Frequency (Hz)',TEMP:'Temperature (°C)',KWH:'Energy (kWh)'})[field] || field.replaceAll('_',' ').toLowerCase();
}

/**
 * @brief Discover numeric telemetry fields while excluding identity/status metadata.
 * @param {Array<Object>} devices Logger models containing raw telemetry.
 * @returns {string[]} Sorted source metric keys.
 */
function getNumericFields(devices) {
  const fields = new Set();
  const ignored = new Set(['id','_id','ISTAT','VD','SIM','RTCTIME','SIMSLOT','device_id','logger_id','LOGGER_ID','IMEI','imei','IMEI_NO','imei_no','mac','deviceId','deviceID','user_id','USER_ID','userId','userid','USERID','userID','owner_user_id','owner_id','OWNER_ID','ownerId','account_id','ACCOUNT_ID','accountId','TIMESTAMP','timestamp','db_stored_at','network_provider']);
  devices.forEach(d=>Object.entries(d.raw || {}).forEach(([key,value])=>{
    if (value !== '' && value !== null && value !== undefined && Number.isFinite(Number(value)) && !ignored.has(key) && !ignored.has(key.toUpperCase())) fields.add(key);
  }));
  return Array.from(fields).sort((a,b)=>metricName(a).localeCompare(metricName(b)));
}

/**
 * @brief Render a logger row with its saved metric pins and open action.
 * @param {Object} props Logger model, selected fields, and interaction callbacks.
 * @returns {JSX.Element} Overview logger card.
 */
function OverviewLoggerCard({ device, selectedMetrics, onMetricChange, onSelect }) {
  const fields = getNumericFields([device]);
  const visibleFields = fields.filter(field => selectedMetrics.includes(field));
  return <article className="overview-logger-card">
    <button className="overview-logger-main" onClick={() => onSelect(device)}>
      <span className="overview-logger-icon" aria-hidden="true">▣</span>
      <span className="overview-logger-name"><strong>{device.name}</strong><small>{device.id}</small></span>
      <span className={`device-status ${device.status.toLowerCase()}`}>{device.status}</span>
      <span className="overview-logger-updated">{device.lastUpdated}</span>
      <span className="overview-logger-arrow" aria-hidden="true">›</span>
    </button>
    <details className="overview-metric-picker">
      <summary>Metrics <span>{visibleFields.length}</span></summary>
      <div className="overview-metric-options">
        <strong>Show on overview</strong>
        {fields.map(field => <label key={field}>
          <input type="checkbox" checked={selectedMetrics.includes(field)} onChange={() => onMetricChange(device.id, field)}/>
          <span>{metricName(field)}</span>
          <b>{number(device.raw[field])}</b>
        </label>)}
        {!fields.length && <small>No numeric parameters in the latest logger report.</small>}
      </div>
    </details>
    <div className="overview-quick-metrics">
      {visibleFields.length ? visibleFields.map(field => <div className="overview-quick-metric" key={field}><span>{metricName(field)}</span><strong>{number(device.raw[field])}</strong></div>) : <span className="muted-note">Select metrics to pin readings here.</span>}
    </div>
  </article>;
}

/**
 * @brief Calculate period energy/cost for the registered logger fleet.
 * @details Fetches history in batches of four, verifies telemetry ownership,
 * excludes reset/insufficient counters, and exports latest snapshots.
 * @param {Object} props Device models, user ID, global tariff, and tariff callback.
 * @returns {JSX.Element} Fleet controls, results, and latest-data export.
 */
function FleetBillingPanel({ devices, userId, tariff, onTariffChange }) {
  const today = new Date();
  const [from, setFrom] = useState(() => localDateInput(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(() => localDateInput(today));
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const resultByDevice = results || {};
  const calculated = Object.values(resultByDevice).filter(result => Number.isFinite(result.usage));
  const totalEnergy = calculated.reduce((sum, result) => sum + result.usage, 0);
  const totalBilling = totalEnergy * tariff;

  const calculate = async event => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      if (from && to && new Date(from) > new Date(to)) throw new Error('The start date must be before the end date.');
      const nextResults = {};
      for (let batchStart = 0; batchStart < devices.length; batchStart += 4) {
        const batch = devices.slice(batchStart, batchStart + 4);
        await Promise.all(batch.map(async device => {
          try {
            const params = new URLSearchParams();
            params.set('device_id', device.id);
            if (from) params.set('from', new Date(from).toISOString());
            if (to) params.set('to', new Date(to).toISOString());
            params.set('limit', '10000');
            const response = await request(`/api/telemetry/history?${params.toString()}`);
            if (response.success === false) throw new Error(response.error || 'History service rejected the request.');
            const records = responseRows(response, 'rows', 'records', 'data');
            if (!Array.isArray(records)) throw new Error('History API returned an invalid response.');
            const ownedRecords = records.filter(row => rowDeviceId(row) === device.id && telemetryBelongsToUser(row, userId))
              .sort((first, second) => new Date(telemetryTime(first) || 0) - new Date(telemetryTime(second) || 0));
            const readings = ownedRecords.map(row => telemetryValue(rowHasField(row, 'KWH'))).filter(Number.isFinite);
            const counterReset = readings.some((reading, index) => index > 0 && reading < readings[index - 1]);
            const usage = readings.length >= 2 && !counterReset ? readings[readings.length - 1] - readings[0] : NaN;
            const status = !readings.length ? 'No KWH readings' : counterReset ? 'Counter reset' : readings.length < 2 ? 'Need 2+ readings' : 'Calculated';
            nextResults[device.id] = { usage, status };
          } catch (deviceError) {
            nextResults[device.id] = { usage: NaN, status: 'History unavailable', error: deviceError.message };
          }
        }));
      }
      setResults(nextResults);
    } catch (calculateError) {
      setError(calculateError.message || 'Could not calculate fleet billing.');
    } finally {
      setLoading(false);
    }
  };

  const downloadLatest = () => {
    const rows = devices.map(device => {
      const result = resultByDevice[device.id];
      return {
        IMEI: device.id,
        device_name: device.name,
        last_report: device.lastUpdated,
        Energy_kWh: rowHasField(device.raw, 'KWH') ?? '',
        Billing_period_kWh: result && Number.isFinite(result.usage) ? result.usage.toFixed(2) : '',
        Billing_amount: result && Number.isFinite(result.usage) ? (result.usage * tariff).toFixed(2) : '',
        Billing_status: result?.status || 'Not calculated',
        ...Object.fromEntries(Object.entries(device.raw || {}).filter(([key]) => !['imei', 'device_id', 'device_name', 'kwh', 'status', 'last_report'].includes(key.toLowerCase()))),
      };
    });
    downloadCsv(rows, `logger-fleet-latest-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  return <section className="info-card fleet-billing-card">
    <div className="section-heading"><div><span className="eyebrow">FLEET COST ESTIMATE</span><h2 className="card-title">Fleet energy & billing</h2><p className="card-subtitle">Calculate period usage for every registered logger using its saved cumulative kWh readings.</p></div></div>
    <form className="fleet-billing-form" onSubmit={calculate}>
      <label className="rate-field">Fleet tariff (₹ / kWh)<input aria-label="Fleet tariff" type="number" min="0" step="0.01" value={tariff} onChange={event => onTariffChange(Number(event.target.value))}/></label>
      <label>Period from<input type="datetime-local" value={from} onChange={event => setFrom(event.target.value)}/></label>
      <label>To<input type="datetime-local" value={to} onChange={event => setTo(event.target.value)}/></label>
      <div className="fleet-billing-actions"><button className="btn-primary" type="submit" disabled={loading || !devices.length}>{loading ? 'Calculating…' : 'Calculate all loggers'}</button><button className="btn-secondary" type="button" onClick={downloadLatest} disabled={!devices.length}>Download latest data</button></div>
    </form>
    {error && <div className="error-banner" role="alert">{error}</div>}
    {results && <>
      <div className="kpi-grid fleet-billing-kpis"><article className="kpi-card"><span>Calculated fleet energy</span><strong>{calculated.length ? `${totalEnergy.toFixed(2)} kWh` : '—'}</strong><small>{calculated.length} of {devices.length} loggers with valid periods</small></article><article className="kpi-card"><span>Estimated fleet billing</span><strong>{calculated.length ? `₹${totalBilling.toFixed(2)}` : '—'}</strong><small>At ₹{tariff.toFixed(2)} / kWh</small></article></div>
      <div className="table-scroll"><table className="data-table"><thead><tr><th>IMEI</th><th>Logger</th><th>Latest energy</th><th>Period energy</th><th>Billing</th><th>Status</th></tr></thead><tbody>{devices.map(device=>{
        const result=resultByDevice[device.id];
        const valid=result&&Number.isFinite(result.usage);
        return <tr key={device.id}><td>{device.id}</td><td>{device.name}</td><td>{number(rowHasField(device.raw,'KWH'))} kWh</td><td>{valid?`${result.usage.toFixed(2)} kWh`:'—'}</td><td>{valid?`₹${(result.usage*tariff).toFixed(2)}`:'—'}</td><td>{result?.status||'Not calculated'}</td></tr>;
      })}</tbody></table></div>
    </>}
    {!devices.length && <p className="empty-state">No registered loggers are available for fleet billing.</p>}
    <p className="muted-note">A period requires at least two valid readings per logger. Counter resets and missing history are excluded from the fleet total.</p>
  </section>;
}

/**
 * @brief Update the displayed platform-local clock without rerendering App.
 * @param {Object} props Last successful telemetry refresh time.
 * @returns {JSX.Element} Clock, timezone label, and sync time.
 */
function PlatformClock({ lastRefresh }) {
  const [platformNow, setPlatformNow] = useState(Date.now());
  useEffect(() => {
    const clock = window.setInterval(() => setPlatformNow(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, []);
  return <div className="overview-hero-date"><strong>{new Date(platformNow).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</strong><span>Platform time · {Intl.DateTimeFormat().resolvedOptions().timeZone}</span><small>{lastRefresh ? `Data updated ${lastRefresh.toLocaleTimeString()}` : 'Waiting for first sync'}</small></div>;
}

/**
 * @brief Compose the fleet dashboard from user-selectable widgets.
 * @details `devices` follows the active identity filter; `allDevices` remains
 * account-wide for alarms, watchdogs, and fleet billing.
 * @param {Object} props Account, device collections, saved preferences, and actions.
 * @returns {JSX.Element} Fleet overview page.
 */
function Overview({ devices, allDevices, userId, fleetTariff, onFleetTariffChange, onSelect, user, imeiFilter, metricPreferences, onMetricChange, onRefresh, refreshing, lastRefresh, powerFactorTargets, onPowerFactorTargetChange, watchdogPeriods, onWatchdogPeriodChange, alarms, widgets, onWidgetToggle }) {
  const online = devices.filter(d=>d.status==='Online').length;
  const faults = devices.filter(d=>d.status==='Fault').length;
  const attention = devices.filter(d=>d.status!=='Online').length;
  const energyReadings = devices.map(device => telemetryValue(rowHasField(device.raw, 'KWH'))).filter(Number.isFinite);
  const lifetimeEnergy = energyReadings.reduce((sum, value) => sum + value, 0);
  const powerFactorReadings = devices.map(device => telemetryValue(device.raw.AVERAGE_PF)).filter(value => Number.isFinite(value) && value >= 0 && value <= 1);
  const averagePowerFactor = powerFactorReadings.length ? powerFactorReadings.reduce((sum,value)=>sum+value,0)/powerFactorReadings.length : NaN;
  const displayName=user?.full_name||user?.name||user?.email?.split('@')[0]||'there';
  const accountName=user?.company||user?.tenant||user?.organization;
  return <>
    <section className="overview-hero"><div className="overview-hero-copy"><span className="eyebrow">FLEET OVERVIEW</span><h1>Good day, {displayName}</h1><p>{accountName ? `${accountName} · ` : ''}A clear view of your connected loggers and device health.</p><div className="overview-hero-actions"><button className="btn-hero" onClick={()=>onSelect('devices')}>Manage loggers <span aria-hidden="true">→</span></button><button type="button" className="btn-secondary overview-refresh" onClick={onRefresh} disabled={refreshing} aria-label="Refresh dashboard">{refreshing ? '↻ Updating' : '↻ Refresh'}</button></div></div><div className="overview-hero-mark" aria-hidden="true"><BrandMark/></div><PlatformClock lastRefresh={lastRefresh}/></section>
    <details className="overview-widget-control"><summary>Personalize dashboard</summary><div className="overview-widget-options">{OVERVIEW_WIDGETS.map(widget=><label key={widget.id}><input type="checkbox" checked={widgets.includes(widget.id)} onChange={()=>onWidgetToggle(widget.id)}/><span>{widget.label}</span></label>)}</div></details>
    {widgets.includes('summary')&&<div className="kpi-grid overview-kpis">
      <article className="kpi-card overview-kpi"><span>Total loggers</span><strong>{devices.length}</strong><small>Registered to your account</small></article>
      <article className="kpi-card overview-kpi"><span>Online</span><strong>{online}</strong><small>Reporting normally</small></article>
      <article className={`kpi-card overview-kpi ${faults?'has-alert':''}`}><span>Faults</span><strong>{faults}</strong><small>{faults?'Requires attention':'No active device faults'}</small></article>
      <article className={`kpi-card overview-kpi ${attention?'has-warning':''}`}><span>Needs attention</span><strong>{attention}</strong><small>Fault or unknown status</small></article>
      <article className="kpi-card overview-kpi"><span>Lifetime meter energy</span><strong>{energyReadings.length ? `${number(lifetimeEnergy)} kWh` : '—'}</strong><small>{energyReadings.length} reporting meter counters · filtered fleet</small></article>
      <article className={`kpi-card overview-kpi ${Number.isFinite(averagePowerFactor)&&averagePowerFactor<.9?'has-warning':''}`}><span>Average fleet PF</span><strong>{Number.isFinite(averagePowerFactor)?number(averagePowerFactor,3):'—'}</strong><small>{powerFactorReadings.length} meters reporting power factor</small></article>
    </div>}
    {widgets.includes('alarms')&&<TriggeredAlarmSummary alarms={alarms} title="Fleet triggered alarms" subtitle="Current alarms across all registered loggers." onOpenAlarms={alarm=>{const selectedAlarm=alarm||alarms[0];const device=allDevices.find(item=>item.id===selectedAlarm?.imei);if(device)onSelect(device);else onSelect('devices');}}/>}
    {widgets.includes('watchdog')&&<DeviceWatchdogTable devices={allDevices} periods={watchdogPeriods} onPeriodChange={onWatchdogPeriodChange}/>}
    {widgets.includes('fleetBilling')&&<FleetBillingPanel devices={allDevices} userId={userId} tariff={fleetTariff} onTariffChange={onFleetTariffChange}/>}
    {widgets.includes('powerFactor')&&<PowerFactorMaintenance devices={devices} targets={powerFactorTargets} onTargetChange={onPowerFactorTargetChange}/>}
    {widgets.includes('loggerFleet')&&<section className="info-card overview-fleet-card"><div className="section-heading"><div><h2 className="card-title">Logger fleet</h2><p className="card-subtitle">Select a logger to open its data, alarms, energy and reports.</p></div><button className="btn-secondary" onClick={()=>onSelect('devices')}>View all</button></div>
      <div className="overview-logger-list">{devices.slice(0,5).map(device=>{
        const fields=getNumericFields([device]);
        const configured=Object.prototype.hasOwnProperty.call(metricPreferences,device.id)
          ? metricPreferences[device.id].filter(field=>fields.includes(field))
          : fields.slice(0,3);
        return <OverviewLoggerCard key={device.id} device={device} selectedMetrics={configured} onMetricChange={onMetricChange} onSelect={onSelect}/>;
      })}{!devices.length&&<div className="empty-state">{imeiFilter?'No loggers match this IMEI filter.':'No data loggers registered yet.'}</div>}</div>
    </section>}
  </>;
}

/**
 * @brief Compute current alarms for a set of logger models.
 * @details Produces stable IDs and destination feature tags for fault, watchdog,
 * PF, and enabled numeric threshold alarms. Used by all alarm surfaces.
 * @param {Array<Object>} devices Logger models with raw telemetry.
 * @param {Object} rulesByDevice Rules keyed by logger ID, with optional `*` fallback.
 * @param {number} now Current epoch time in milliseconds.
 * @param {Object} powerFactorTargets Per-logger PF target ratios.
 * @param {Object} [watchdogPeriods={}] Per-logger watchdog minutes.
 * @returns {Array<Object>} Alarm models with priority, logger ID, message, and feature.
 */
function getTriggeredAlarms(devices, rulesByDevice, now, powerFactorTargets, watchdogPeriods = {}) {
  return devices.flatMap(device => {
    const rows = [];
    const rules = rulesByDevice[device.id] || rulesByDevice['*'] || [];
    const addAlarm = (id, message, priority, feature = 'operations') => rows.push({ id, device: device.name, imei: device.id, message, priority, feature });
    const reportedFault = telemetryValue(rowHasField(device.raw || {}, 'ISTAT'));
    if (device.status === 'Fault' || (Number.isFinite(reportedFault) && reportedFault !== 0)) addAlarm(`${device.id}-fault`, 'Device reports a fault', 'Critical');
    const seen = Date.parse(telemetryTime(device.raw || {}));
    const threshold = watchdogMinutes(device.id, watchdogPeriods);
    if (Number.isFinite(seen) && now - seen > threshold * 60000) {
      addAlarm(`${device.id}-watchdog`, `No telemetry for more than ${threshold} minute${threshold === 1 ? '' : 's'}`, 'High', 'watchdog');
    }
    const target = Number(powerFactorTargets[device.id] ?? 0.95);
    const powerFactor = telemetryValue(rowHasField(device.raw, 'AVERAGE_PF'));
    if (Number.isFinite(powerFactor) && powerFactor < target) {
      addAlarm(`${device.id}-pf-maintenance`, `Power factor ${powerFactor.toFixed(3)} below maintenance target ${target.toFixed(2)}`, 'Medium', 'powerFactor');
    }
    rules.forEach(rule => {
      if (rule.enabled === false) return;
      const value = telemetryValue(rowHasField(device.raw, rule.field));
      if (!Number.isFinite(value)) return;
      if (rule.min !== '' && value < Number(rule.min)) addAlarm(`${device.id}-${rule.id}-low`, `${metricName(rule.field)} ${value} below ${rule.min}`, rule.priority || 'Warning');
      if (rule.max !== '' && value > Number(rule.max)) addAlarm(`${device.id}-${rule.id}-high`, `${metricName(rule.field)} ${value} above ${rule.max}`, rule.priority || 'Warning');
    });
    return rows;
  });
}

/**
 * @brief Render a clickable fleet or logger alarm summary.
 * @param {Object} props Alarm models, optional anchor, title, subtitle, and destination callback.
 * @returns {JSX.Element} Alarm count and rows, or an empty state.
 */
function TriggeredAlarmSummary({ alarms, onOpenAlarms, id, title = 'Triggered alarms', subtitle = 'Current conditions for this logger.' }) {
  return <section id={id} className="info-card triggered-alarm-summary"><div className="section-heading"><div><h2 className="card-title">{title} <span className="alarm-count">{alarms.length}</span></h2><p className="card-subtitle">{subtitle}</p></div>{onOpenAlarms&&<button type="button" className="btn-secondary" onClick={()=>onOpenAlarms()}>Alarm settings</button>}</div>
    {alarms.length ? <div className="triggered-alarm-list">{alarms.map(alarm=><button type="button" className="triggered-alarm-row" key={alarm.id} onClick={()=>onOpenAlarms?.(alarm)}><span className={`alarm-severity ${alarm.priority.toLowerCase()}`}>{alarm.priority}</span><strong>{alarm.device}</strong><span>{alarm.message}</span></button>)}</div> : <p className="notification-empty">No triggered alarms for this logger.</p>}
  </section>;
}

/**
 * @brief Render custom threshold setup and detailed alarms for a logger.
 * @param {Object} props Logger data, editable rules, clock, PF target, and watchdog settings.
 * @returns {JSX.Element} Alarm editor and triggered-alarm table.
 */
function Alarms({ devices, fields, rules, setRules, now, pfTarget, watchdogPeriods }) {
  const [newField, setNewField] = useState(fields[0] || '');
  useEffect(()=>{ if(!fields.includes(newField)) setNewField(fields[0] || ''); },[fields,newField]);
  const alarms = getTriggeredAlarms(devices, devices.length ? { [devices[0].id]: rules } : {}, now, devices.length ? { [devices[0].id]: pfTarget } : {}, watchdogPeriods);
  const updateRule=(id,key,value)=>setRules(rules.map(rule=>rule.id===id?{...rule,[key]:value}:rule));
  return <><section className="info-card"><div className="section-heading"><div><h2 className="card-title">Alarm parameters</h2><p className="card-subtitle">Set optional lower and upper limits for reported numeric values.</p></div><div className="graph-controls"><select aria-label="Choose alarm parameter" value={newField} onChange={e=>setNewField(e.target.value)}>{fields.map(f=><option key={f} value={f}>{metricName(f)}</option>)}</select><button className="btn-primary" disabled={!newField} onClick={()=>setRules([...rules,{id:`rule-${Date.now()}`,field:newField,min:'',max:'',enabled:true,priority:'Warning'}])}>Set alarm</button></div></div>
      <div className="alarm-rules">{rules.map(rule=><div className="alarm-rule" key={rule.id}><strong>{metricName(rule.field)}</strong><label>Low limit<input type="number" value={rule.min} placeholder="Off" onChange={e=>updateRule(rule.id,'min',e.target.value)}/></label><label>High limit<input type="number" value={rule.max} placeholder="Off" onChange={e=>updateRule(rule.id,'max',e.target.value)}/></label><label>Priority<select value={rule.priority||'Warning'} onChange={e=>updateRule(rule.id,'priority',e.target.value)}><option>Critical</option><option>High</option><option>Medium</option><option>Low</option><option>Warning</option></select></label><button type="button" className={`alarm-toggle ${rule.enabled===false?'off':''}`} aria-pressed={rule.enabled!==false} onClick={()=>updateRule(rule.id,'enabled',rule.enabled===false)}>{rule.enabled===false?'Off':'On'}</button><button className="remove-rule" aria-label={`Remove ${metricName(rule.field)} alarm`} onClick={()=>setRules(rules.filter(r=>r.id!==rule.id))}>Remove</button></div>)}{!rules.length&&<div className="empty-state">No custom parameter rules. Device fault and stale-data alarms remain active.</div>}</div>
    </section><section id={devices[0] ? `logger-${devices[0].id}-alarms` : undefined} className="info-card"><div className="section-heading"><h2 className="card-title">Triggered alarms <span className="alarm-count">{alarms.length}</span></h2></div><div className="table-scroll"><table className="data-table"><thead><tr><th>Priority</th><th>Device</th><th>IMEI</th><th>Alarm</th></tr></thead><tbody>{alarms.map(a=><tr key={a.id}><td><span className={`alarm-severity ${a.priority.toLowerCase()}`}>{a.priority}</span></td><td>{a.device}</td><td>{a.imei}</td><td>{a.message}</td></tr>)}{!alarms.length&&<tr><td colSpan="4" className="empty-state">No triggered alarms.</td></tr>}</tbody></table></div></section></>;
}

/**
 * @brief Estimate one logger's period usage and charge from cumulative KWH.
 * @details Loads owned saved readings, rejects counter resets, and reports NaN
 * rather than a false zero when fewer than two valid readings exist.
 * @param {Object} props Logger, registry, account, tariff, and result callbacks.
 * @returns {JSX.Element} Date-range, tariff, consumption, and charge controls.
 */
function EnergyBillingPanel({ device, userId, devices, unitRate, onRateChange, onBillingCalculated }) {
  const now = new Date();
  const [from, setFrom] = useState(() => localDateInput(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(() => localDateInput(now));
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState('');
  const [counterReset, setCounterReset] = useState(false);
  const ordered = [...rows].sort((a,b) => new Date(telemetryTime(a) || 0) - new Date(telemetryTime(b) || 0));
  const energyReadings = ordered.map(row => telemetryValue(rowHasField(row, 'KWH'))).filter(Number.isFinite);
  const firstReading = energyReadings[0];
  const lastReading = energyReadings[energyReadings.length - 1];
  const usage = energyReadings.length >= 2 && !counterReset && lastReading >= firstReading
    ? lastReading - firstReading
    : NaN;
  const energyFieldPresent = ordered.some(row => rowHasField(row, 'KWH') !== undefined && rowHasField(row, 'KWH') !== null);

  const load = async event => {
    if (event) event.preventDefault();
    setLoading(true);
    setError('');
    setCounterReset(false);
    try {
      if (from && to && new Date(from) > new Date(to)) throw new Error('The start date must be before the end date.');
      const params = new URLSearchParams();
      params.set('device_id', device.id);
      if (from) params.set('from', new Date(from).toISOString());
      if (to) params.set('to', new Date(to).toISOString());
      params.set('limit', '10000');
      const result = await request(`/api/telemetry/history?${params.toString()}`);
      if (result.success === false) throw new Error(result.error || 'The history service rejected the request.');
      const records = responseRows(result, 'rows', 'records', 'data');
      if (!Array.isArray(records)) throw new Error('History API must return an array or { rows: [] }.');
      const ownedIds = new Set(devices.map(item => item.id));
      const matching = records.filter(row => ownedIds.has(rowDeviceId(row)) && rowDeviceId(row) === device.id && telemetryBelongsToUser(row, userId))
        .sort((a,b) => new Date(telemetryTime(a) || 0) - new Date(telemetryTime(b) || 0));
      const readings = matching.map(row => telemetryValue(rowHasField(row, 'KWH'))).filter(Number.isFinite);
      const reset = readings.some((reading, index) => index > 0 && reading < readings[index - 1]);
      const periodUsage = readings.length >= 2 && !reset && readings[readings.length - 1] >= readings[0] ? readings[readings.length - 1] - readings[0] : NaN;
      setCounterReset(reset);
      setRows(matching);
      setHasLoaded(true);
      onBillingCalculated({ from, to, usage: periodUsage });
    } catch (err) {
      setRows([]);
      setHasLoaded(true);
      onBillingCalculated(null);
      setError(`Could not load billing-period readings from ${API_BASE}: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  return <section className="info-card">
    <div className="section-heading"><div><span className="eyebrow">METER-BASED ESTIMATE</span><h2 className="card-title">Energy & billing</h2><p className="card-subtitle">Estimate consumption from this meter’s recorded cumulative kWh values.</p></div></div>
    <form className="history-filters billing-filters" onSubmit={load}>
      <label>Billing period from<input type="datetime-local" value={from} onChange={event => setFrom(event.target.value)}/></label>
      <label>To<input type="datetime-local" value={to} onChange={event => setTo(event.target.value)}/></label>
      <button type="submit" className="btn-primary" disabled={loading}>{loading ? 'Loading…' : hasLoaded ? 'Refresh period' : 'Calculate period'}</button>
    </form>
    <label className="rate-field">Tariff (₹ / kWh)<input type="number" min="0" step="0.01" value={unitRate} onChange={event => onRateChange(Number(event.target.value))}/></label>
    <div className="kpi-grid billing-kpis">
      <article className="kpi-card"><span>Lifetime energy counter</span><strong>{number(device.raw.KWH)} kWh</strong><small>Latest live reading</small></article>
      <article className="kpi-card"><span>Period consumption</span><strong>{hasLoaded && Number.isFinite(usage) ? `${usage.toFixed(2)} kWh` : '—'}</strong><small>{hasLoaded ? `${rows.length} saved readings` : 'Load billing-period history'}</small></article>
      <article className="kpi-card"><span>Estimated period charge</span><strong>{hasLoaded && Number.isFinite(usage) ? `₹${(usage * unitRate).toFixed(2)}` : '—'}</strong><small>Consumption × configured tariff</small></article>
    </div>
    {error && <div className="error-banner" role="alert">{error}</div>}
    {hasLoaded && !error && !energyFieldPresent && <div className="notice-banner">The selected history records do not contain a cumulative KWH field. Period billing cannot be calculated for this logger.</div>}
    {hasLoaded && counterReset && <div className="error-banner" role="alert">The meter counter decreased during this period. A reset or rollover was detected; period usage is withheld to avoid an incorrect bill.</div>}
    <p className="muted-note">Estimate only; excludes taxes, demand charges, meter resets and billing rules. Actual invoices require validated meter intervals and your tariff schedule.</p>
  </section>;
}

/**
 * @brief Compare each available AVERAGE_PF ratio with its editable site target.
 * @param {Object} props Device models, target map, update callback, and optional anchor.
 * @returns {JSX.Element} Per-logger PF status table.
 */
function PowerFactorMaintenance({ devices, targets, onTargetChange, id }) {
  return <section id={id} className="info-card pf-maintenance-card">
    <div className="section-heading"><div><span className="eyebrow">POWER QUALITY</span><h2 className="card-title">Power-factor maintenance</h2><p className="card-subtitle">Review meter readings against each logger’s maintenance target.</p></div></div>
    <div className="table-scroll"><table className="data-table"><thead><tr><th>Logger</th><th>Measured PF</th><th>Target</th><th>Status</th></tr></thead><tbody>{devices.map(device=>{
      const value=telemetryValue(rowHasField(device.raw,'AVERAGE_PF'));
      const valid=Number.isFinite(value)&&value>=0&&value<=1;
      const target=Number(targets[device.id]??0.95);
      const belowTarget=valid&&value<target;
      return <tr key={device.id}><td><span className="pf-device-name">{device.name}<small className="device-id">{device.id}</small></span></td><td>{valid?value.toFixed(3):'—'}</td><td><label className="pf-target-input"><span className="sr-only">Maintenance target for {device.name}</span><input aria-label={`Maintenance target for ${device.name}`} type="number" min="0.01" max="1" step="0.01" value={target} onChange={event=>onTargetChange(device.id,Math.max(0.01,Math.min(1,Number(event.target.value))))}/></label></td><td><span className={`device-status ${!valid?'unknown':belowTarget?'fault':'online'}`}>{!valid?'No reading':belowTarget?'Review required':'On target'}</span></td></tr>;
    })}{!devices.length&&<tr><td colSpan="4" className="empty-state">No registered loggers to monitor.</td></tr>}</tbody></table></div>
  </section>;
}

/**
 * @brief Show each logger's last report and editable watchdog in minutes.
 * @details Uses the same per-device period as status derivation and alarm generation.
 * @param {Object} props Device models, period map, update callback, and optional anchor.
 * @returns {JSX.Element} Watchdog settings and Online/Offline/Awaiting table.
 */
function DeviceWatchdogTable({ devices, periods, onPeriodChange, id }) {
  return <section id={id} className="info-card watchdog-card">
    <div className="section-heading"><div><span className="eyebrow">DEVICE HEALTH</span><h2 className="card-title">Device watchdog</h2><p className="card-subtitle">A logger is marked Offline after it misses its editable telemetry period.</p></div></div>
    <div className="table-scroll"><table className="data-table"><thead><tr><th>Logger</th><th>Last report</th><th>Watchdog (minutes)</th><th>Status</th></tr></thead><tbody>{devices.map(device=>{
      const period=watchdogMinutes(device.id,periods);
      const lastSeen=Date.parse(telemetryTime(device.raw||{}));
      const status=device.watchdogOffline?'Offline':device.status;
      return <tr key={device.id} id={`logger-watchdog-${device.id}`}><td><span className="pf-device-name">{device.name}<small className="device-id">{device.id}</small></span></td><td>{Number.isFinite(lastSeen)?device.lastUpdated:'No telemetry yet'}</td><td><label className="watchdog-input"><span className="sr-only">Watchdog period for {device.name} in minutes</span><input aria-label={`Watchdog period for ${device.name} in minutes`} type="number" min="1" max="1440" step="1" value={period} onChange={event=>onPeriodChange(device.id,Number(event.target.value))}/></label></td><td><span className={`device-status ${status.toLowerCase()}`}>{status}</span></td></tr>;
    })}{!devices.length&&<tr><td colSpan="4" className="empty-state">No registered loggers to monitor.</td></tr>}</tbody></table></div>
    <p className="muted-note">Default: 1 minute per logger. Values are saved in this browser.</p>
  </section>;
}

/**
 * @brief Serialize row objects to a quoted CSV and trigger a browser download.
 * @param {Array<Object>} rows Data records; union of keys becomes CSV columns.
 * @param {string} filename Suggested download filename.
 * @returns {void}
 * @throws {Error} When the export contains no rows.
 */
function downloadCsv(rows, filename) {
  if(!rows.length) throw new Error('The export contains no records.');
  const columns=Array.from(new Set(rows.flatMap(row=>Object.keys(row))));
  const csv=[columns.map(v=>`"${v.replaceAll('"','""')}"`).join(','),...rows.map(row=>columns.map(key=>{const value=row[key];const cell=value&&typeof value==='object'?JSON.stringify(value):String(value??'');return `"${cell.replaceAll('"','""')}"`;}).join(','))].join('\r\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download=filename;link.click();URL.revokeObjectURL(url);
}


/**
 * @brief Convert a Date to the local-time string required by datetime-local.
 * @param {Date} dateValue Date to format.
 * @returns {string} Local `YYYY-MM-DDTHH:mm` value.
 */
function localDateInput(dateValue) {
  return new Date(dateValue.getTime()-dateValue.getTimezoneOffset()*60000).toISOString().slice(0,16);
}

/**
 * @brief Fetch and display saved telemetry for a date range and optional logger.
 * @details One mounted instance serves both Graph and Logged data tabs; filters
 * enforce registered ownership before charting, tabulation, or CSV export.
 * @param {Object} props Registry, identity filter, optional fixed logger, and view mode.
 * @returns {JSX.Element} History filters and selected graph/table view.
 */
function HistoryPage({ devices, userId, imeiFilter, fixedDeviceId, graphOnly = false }) {
  const [deviceQuery,setDeviceQuery]=useState('');
  const [from,setFrom]=useState(()=>localDateInput(new Date(Date.now()-86400000)));
  const [to,setTo]=useState(()=>localDateInput(new Date()));
  const [rows,setRows]=useState([]); const [loading,setLoading]=useState(false); const [error,setError]=useState('');
  const [field,setField]=useState(''); const [page,setPage]=useState(1);
  const [hasLoaded,setHasLoaded]=useState(false);
  const autoLoadedDevice=useRef(null);
  useEffect(()=>setPage(1),[imeiFilter,fixedDeviceId]);
  const globalNeedle=imeiFilter.trim().toLowerCase();
  const historyNeedle=(fixedDeviceId||deviceQuery).trim().toLowerCase();
  const visibleRows=rows.filter(row=>matchesMeterIdentity(row,globalNeedle)&&matchesMeterIdentity(row,historyNeedle));
  const recordFields=Array.from(new Set(visibleRows.flatMap(row=>Object.keys(row))));
  const numericFields=Array.from(new Set(visibleRows.flatMap(row=>Object.entries(row).filter(([,value])=>Number.isFinite(telemetryValue(value))).map(([key])=>key).filter(key=>!['id','_id','ISTAT','VD','device_id','logger_id','LOGGER_ID','IMEI','imei','IMEI_NO','imei_no','mac','deviceId','deviceID','user_id','USER_ID','userId','userid','USERID','userID','owner_user_id','owner_id','OWNER_ID','ownerId','account_id','ACCOUNT_ID','accountId','TIMESTAMP','timestamp','db_stored_at'].includes(key))))).sort((a,b)=>metricName(a).localeCompare(metricName(b)));
  const graphField=numericFields.includes(field)?field:(numericFields[0]||'');
  const timeOf=row=>row.db_stored_at||row.TIMESTAMP||row.timestamp||row.created_at;
  const load=useCallback(async e=>{
    if(e)e.preventDefault();setLoading(true);setError('');setPage(1);
    try{
      if(from&&to&&new Date(from)>new Date(to))throw new Error('The start date must be before the end date.');
      const exactDevice=devices.find(device=>device.id.toLowerCase()===(fixedDeviceId||historyNeedle).toLowerCase());
      if(fixedDeviceId&&!exactDevice)throw new Error('This logger is not in your registered device list.');
      const params=new URLSearchParams();if(exactDevice)params.set('device_id',exactDevice.id);if(from)params.set('from',new Date(from).toISOString());if(to)params.set('to',new Date(to).toISOString());params.set('limit','10000');
      const result=await request(`/api/telemetry/history?${params.toString()}`);
      const records=Array.isArray(result)?result:(result.rows||result.records||result.data);
      if(!Array.isArray(records))throw new Error('History API must return an array or { rows: [] }.');
      const ownedIds=new Set(devices.map(device=>device.id));
      setRows(records.filter(row=>ownedIds.has(rowDeviceId(row))&&(!fixedDeviceId||rowDeviceId(row)===fixedDeviceId)&&telemetryBelongsToUser(row,userId)));setHasLoaded(true);setField('');
    }catch(err){setError(`Could not load saved telemetry from ${API_BASE}: ${err.message}`);setRows([]);setHasLoaded(true);}
    finally{setLoading(false);}
  },[devices,fixedDeviceId,from,historyNeedle,to,userId]);
  useEffect(()=>{
    if(!fixedDeviceId){autoLoadedDevice.current=null;return;}
    if(autoLoadedDevice.current===fixedDeviceId)return;
    autoLoadedDevice.current=fixedDeviceId;
    load();
  },[fixedDeviceId,load]);
  const ordered=[...visibleRows].sort((a,b)=>new Date(timeOf(b)||0)-new Date(timeOf(a)||0));
  const pageSize=50;const pageCount=Math.max(1,Math.ceil(ordered.length/pageSize));
  const points=ordered.slice().reverse().map((row,index)=>({at:Date.parse(timeOf(row)),index:index+1,values:Object.fromEntries(numericFields.map(key=>[key,telemetryValue(row[key])]))}));
  const columns=['device_id','IMEI','db_stored_at','TIMESTAMP',...recordFields].filter((key,index,all)=>all.indexOf(key)===index);
  return <>
    <section className="info-card"><h2 className="card-title">{fixedDeviceId?'Logger history':'Saved telemetry'}</h2><p className="card-subtitle">{fixedDeviceId?`Database-recorded readings for logger ${fixedDeviceId}.`:'Load historical records stored by your telemetry backend.'}</p><form className="history-filters" onSubmit={load}>{fixedDeviceId?<label>Logger<span className="history-fixed-device">{fixedDeviceId}</span></label>:<label>IMEI<input type="search" value={deviceQuery} onChange={e=>{setDeviceQuery(e.target.value);setPage(1);}} placeholder="All IMEIs or search by IMEI"/></label>}<label>From<input type="datetime-local" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To<input type="datetime-local" value={to} onChange={e=>setTo(e.target.value)}/></label><button className="btn-primary" type="submit" disabled={loading}>{loading?'Loading…':fixedDeviceId?'Refresh records':'Load data'}</button></form>{error&&<div className="error-banner" role="alert">{error}</div>}</section>
    {hasLoaded&&<>
      {graphOnly && <section className="info-card"><div className="section-heading"><div><h2 className="card-title">Telemetry graph</h2><p className="card-subtitle">{visibleRows.length.toLocaleString()} matching saved records</p></div><label className="graph-parameter-control">Y axis<select aria-label="Graph vertical axis" value={graphField} onChange={e=>setField(e.target.value)} disabled={!numericFields.length}><option value="">{numericFields.length?'Choose a parameter':'No numeric data'}</option>{numericFields.map(key=><option key={key} value={key}>{metricName(key)}</option>)}</select></label></div><TrendChart points={points} metricFields={numericFields} initialMetric={graphField}/></section>}
      {!graphOnly && <section className="info-card"><div className="section-heading"><div><h2 className="card-title">Telemetry records</h2><p className="card-subtitle">Scroll within the table to inspect all columns and records.</p></div><button className="btn-secondary" onClick={()=>downloadCsv(visibleRows,`telemetry-history-${new Date().toISOString().slice(0,10)}.csv`)} disabled={!visibleRows.length}>Download {visibleRows.length.toLocaleString()} rows</button></div><div className="table-scroll history-records-scroll" role="region" aria-label="Scrollable telemetry records" tabIndex="0"><table className="data-table"><thead><tr>{columns.map(key=><th key={key}>{key}</th>)}</tr></thead><tbody>{ordered.slice((page-1)*pageSize,page*pageSize).map((row,index)=><tr key={`${rowDeviceId(row)||index}-${timeOf(row)||index}`}>{columns.map(key=><td key={key}>{row[key]&&typeof row[key]==='object'?JSON.stringify(row[key]):label(row[key])}</td>)}</tr>)}{!visibleRows.length&&<tr><td colSpan={Math.max(columns.length,1)} className="empty-state">No saved telemetry found for this logger and date range.</td></tr>}</tbody></table></div><div className="pagination-footer"><span>{visibleRows.length.toLocaleString()} records · page {page} of {pageCount}</span><div className="page-controls"><button className="page-btn" disabled={page<=1} onClick={()=>setPage(page-1)}>‹</button><button className="page-btn" disabled={page>=pageCount} onClick={()=>setPage(page+1)}>›</button></div></div></section>}
    </>}
  </>;
}

/**
 * @brief Allowlisted pure math functions callable from derived formulas.
 * @details Restricting calls to this table avoids executing arbitrary JavaScript.
 */
const FORMULA_FUNCTIONS = {
  abs: values => Math.abs(values[0]),
  ceil: values => Math.ceil(values[0]),
  floor: values => Math.floor(values[0]),
  max: values => Math.max(...values),
  min: values => Math.min(...values),
  pow: values => Math.pow(values[0], values[1]),
  round: values => values.length > 1
    ? Number(values[0].toFixed(Math.max(0, Math.min(8, Math.trunc(values[1])))))
    : Math.round(values[0]),
  sqrt: values => Math.sqrt(values[0]),
};

/**
 * @brief Parse and evaluate a restricted numeric expression without eval().
 * @details Tokenizes an allowlisted grammar, resolves only known numeric fields
 * and approved math functions, and returns null for non-finite results.
 * @param {string} expression User-defined formula text.
 * @param {Object} row Source telemetry row used to resolve identifiers.
 * @param {Set<string>} [knownKeys] Optional validation-time identifier allowlist.
 * @returns {?number} Finite computed value, or null when arithmetic is non-finite.
 * @throws {Error} For unknown identifiers, invalid tokens, or malformed syntax.
 */
function evaluateFormula(expression, row, knownKeys) {
  const tokens = [];
  let remaining = expression;
  while (remaining.length) {
    const whitespace = remaining.match(/^\s+/);
    if (whitespace) {
      remaining = remaining.slice(whitespace[0].length);
      continue;
    }
    const numberToken = remaining.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
    const identifier = remaining.match(/^[A-Za-z_][A-Za-z0-9_]*/);
    const operator = '+-*/%^(),'.includes(remaining[0]) ? [remaining[0]] : null;
    if (numberToken) {
      tokens.push({ type: 'number', value: Number(numberToken[0]) });
      remaining = remaining.slice(numberToken[0].length);
    } else if (identifier) {
      tokens.push({ type: 'identifier', value: identifier[0] });
      remaining = remaining.slice(identifier[0].length);
    } else if (operator) {
      tokens.push({ type: operator[0], value: operator[0] });
      remaining = remaining.slice(operator[0].length);
    } else {
      throw new Error(`Unexpected character "${remaining[0]}" in formula.`);
    }
  }
  if (!tokens.length) throw new Error('Enter a formula.');

  let position = 0;
  const peek = () => tokens[position];
  const consume = type => {
    const token = tokens[position];
    if (!token || token.type !== type) throw new Error(`Expected "${type}" in formula.`);
    position += 1;
    return token;
  };
  const parsePrimary = () => {
    if (peek()?.type === 'number') return consume('number').value;
    if (peek()?.type === '(') {
      consume('(');
      const value = parseAdditive();
      consume(')');
      return value;
    }
    if (peek()?.type === 'identifier') {
      const name = consume('identifier').value;
      if (peek()?.type === '(') {
        if (!Object.prototype.hasOwnProperty.call(FORMULA_FUNCTIONS, name)) throw new Error(`Unsupported formula function: ${name}.`);
        consume('(');
        const args = [];
        if (peek()?.type !== ')') {
          args.push(parseAdditive());
          while (peek()?.type === ',') {
            consume(',');
            args.push(parseAdditive());
          }
        }
        consume(')');
        const expected = name === 'min' || name === 'max' ? args.length > 0 : name === 'pow' ? args.length === 2 : args.length >= 1 && args.length <= 2;
        if (!expected) throw new Error(`Check the number of arguments for ${name}().`);
        return FORMULA_FUNCTIONS[name](args);
      }
      if (name === 'PI') return Math.PI;
      if (name === 'E') return Math.E;
      if (knownKeys && !knownKeys.has(name)) throw new Error(`Unknown parameter: ${name}.`);
      const value = telemetryValue(row[name]);
      return value;
    }
    throw new Error('Expected a number, parameter, or parenthesized expression.');
  };
  const parseUnary = () => {
    if (peek()?.type === '+') {
      consume('+');
      return parseUnary();
    }
    if (peek()?.type === '-') {
      consume('-');
      return -parseUnary();
    }
    return parsePrimary();
  };
  const parsePower = () => {
    const base = parseUnary();
    if (peek()?.type === '^') {
      consume('^');
      return Math.pow(base, parsePower());
    }
    return base;
  };
  const parseMultiplicative = () => {
    let value = parsePower();
    while (['*', '/', '%'].includes(peek()?.type)) {
      const operator = tokens[position++].type;
      const right = parsePower();
      if (operator === '*') value *= right;
      if (operator === '/') value /= right;
      if (operator === '%') value %= right;
    }
    return value;
  };
  const parseAdditive = () => {
    let value = parseMultiplicative();
    while (['+', '-'].includes(peek()?.type)) {
      const operator = tokens[position++].type;
      const right = parseMultiplicative();
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  };
  const value = parseAdditive();
  if (position !== tokens.length) throw new Error(`Unexpected "${tokens[position].value}" in formula.`);
  return Number.isFinite(value) ? value : null;
}

/**
 * @brief Apply saved formulas in dependency order to cloned source rows.
 * @param {Array<Object>} rows Sorted telemetry rows.
 * @param {Array<Object>} formulas Ordered formula definitions.
 * @returns {Array<Object>} Rows augmented with each formula's computed field.
 */
function applyDerivedColumns(rows, formulas) {
  return formulas.reduce((result, formula) => result.map(row => ({
    ...row,
    [formula.name]: evaluateFormula(formula.expression, row),
  })), rows);
}

/**
 * @brief Load logger history, validate formula definitions, and render derived analysis.
 * @details Formula evaluation stays client-side; saved definitions are supplied
 * by `App` and persisted per logger in browser storage.
 * @param {Object} props Logger/registry data, formulas, account ID, and update callbacks.
 * @returns {JSX.Element} Formula editor, aggregate summaries, graph, and results table.
 */
function DerivedColumns({ device, devices, userId, formulas, onAddFormula, onRemoveFormula }) {
  const [from, setFrom] = useState(() => localDateInput(new Date(Date.now() - 86400000)));
  const [to, setTo] = useState(() => localDateInput(new Date()));
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [expression, setExpression] = useState('');
  const [formulaError, setFormulaError] = useState('');
  const [analysisField, setAnalysisField] = useState('');
  const [page, setPage] = useState(1);
  const numericFields = useMemo(() => getNumericFields(rows.map(row => ({ raw: row }))), [rows]);
  const formulaKeys = formulas.map(formula => formula.name);
  const computedRows = useMemo(
    () => applyDerivedColumns([...rows].sort((a,b) => new Date(telemetryTime(a) || 0) - new Date(telemetryTime(b) || 0)), formulas),
    [rows, formulas]
  );
  const validDerivedKeys = formulaKeys.filter(key => computedRows.some(row => Number.isFinite(row[key])));
  const selectedField = validDerivedKeys.includes(analysisField) ? analysisField : validDerivedKeys[0] || '';
  const points = computedRows.map((row, index) => ({
    at: Date.parse(telemetryTime(row)),
    index: index + 1,
    values: Object.fromEntries(formulaKeys.map(key => [key, telemetryValue(row[key])])),
  }));
  const summaries = formulas.map(formula => {
    const values = computedRows.map(row => telemetryValue(row[formula.name])).filter(Number.isFinite);
    if (!values.length) return { ...formula, count: 0, latest: null, average: null, total: null, minimum: null, maximum: null };
    return {
      ...formula,
      count: values.length,
      latest: values[values.length - 1],
      average: values.reduce((sum, value) => sum + value, 0) / values.length,
      total: values.reduce((sum, value) => sum + value, 0),
      minimum: Math.min(...values),
      maximum: Math.max(...values),
    };
  });

  const load = async event => {
    if (event) event.preventDefault();
    setLoading(true);
    setError('');
    setPage(1);
    try {
      if (from && to && new Date(from) > new Date(to)) throw new Error('The start date must be before the end date.');
      const params = new URLSearchParams();
      params.set('device_id', device.id);
      if (from) params.set('from', new Date(from).toISOString());
      if (to) params.set('to', new Date(to).toISOString());
      params.set('limit', '10000');
      const result = await request(`/api/telemetry/history?${params.toString()}`);
      if (result.success === false) throw new Error(result.error || 'The history service rejected the request.');
      const records = responseRows(result, 'rows', 'records', 'data');
      if (!Array.isArray(records)) throw new Error('History API must return an array or { rows: [] }.');
      const ownedIds = new Set(devices.map(item => item.id));
      setRows(records.filter(row => ownedIds.has(rowDeviceId(row)) && rowDeviceId(row) === device.id && telemetryBelongsToUser(row, userId)));
      setHasLoaded(true);
    } catch (err) {
      setRows([]);
      setHasLoaded(true);
      setError(`Could not load saved telemetry from ${API_BASE}: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const addFormula = event => {
    event.preventDefault();
    setFormulaError('');
    const cleanName = name.trim();
    const cleanExpression = expression.trim();
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(cleanName)) {
      setFormulaError('Use a column name that starts with a letter and contains only letters, numbers, or underscores.');
      return;
    }
    if (formulas.length >= 12) {
      setFormulaError('You can save up to 12 derived columns for each logger.');
      return;
    }
    if (formulas.some(formula => formula.name.toLowerCase() === cleanName.toLowerCase())) {
      setFormulaError('A derived column with that name already exists.');
      return;
    }
    if (numericFields.some(field => field.toLowerCase() === cleanName.toLowerCase()) ||
      Object.prototype.hasOwnProperty.call(FORMULA_FUNCTIONS, cleanName.toLowerCase()) ||
      ['pi', 'e'].includes(cleanName.toLowerCase())) {
      setFormulaError('Choose a name that does not match a source parameter or reserved formula function.');
      return;
    }
    try {
      const knownKeys = new Set([...numericFields, ...formulaKeys, 'PI', 'E']);
      evaluateFormula(cleanExpression, {}, knownKeys);
      onAddFormula({ id: `derived-${Date.now()}`, name: cleanName, expression: cleanExpression });
      setName('');
      setExpression('');
    } catch (err) {
      setFormulaError(err.message);
    }
  };
  const removeFormula = formulaId => {
    const formula = formulas.find(item => item.id === formulaId);
    if (!formula) return;
    const dependents = formulas.filter(item => item.id !== formulaId && new RegExp(`\\b${formula.name}\\b`).test(item.expression));
    if (dependents.length) {
      setFormulaError(`Remove dependent columns first: ${dependents.map(item => item.name).join(', ')}.`);
      return;
    }
    setFormulaError('');
    onRemoveFormula(formulaId);
  };

  const pageSize = 50;
  const pageCount = Math.max(1, Math.ceil(computedRows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  return <>
    <section className="info-card">
      <div className="section-heading"><div><span className="eyebrow">CUSTOM ANALYSIS</span><h2 className="card-title">Derived columns · {device.name}</h2><p className="card-subtitle">Create reusable columns from this logger’s saved data. Formulas run in your browser and are saved for this logger.</p></div></div>
      <form className="history-filters" onSubmit={load}>
        <label>From<input type="datetime-local" value={from} onChange={event => setFrom(event.target.value)}/></label>
        <label>To<input type="datetime-local" value={to} onChange={event => setTo(event.target.value)}/></label>
        <button className="btn-primary" type="submit" disabled={loading}>{loading ? 'Loading…' : hasLoaded ? 'Refresh analysis data' : 'Load analysis data'}</button>
      </form>
      <p className="formula-help">Available numeric parameters: {numericFields.length ? numericFields.map(metricName).join(', ') : 'Load records to discover parameters.'} Use +, -, *, /, %, ^, parentheses, and abs(), ceil(), floor(), min(), max(), pow(), round(), or sqrt().</p>
      {error && <div className="error-banner" role="alert">{error}</div>}
    </section>

    <section className="info-card">
      <div className="section-heading"><div><h2 className="card-title">Build a derived column</h2><p className="card-subtitle">Names can also be used in later formulas after they are created.</p></div></div>
      <form className="derived-form" onSubmit={addFormula}>
        <label>Column name<input value={name} onChange={event => setName(event.target.value)} placeholder="e.g. POWER_KW" maxLength="40" required/></label>
        <label>Formula<input value={expression} onChange={event => setExpression(event.target.value)} placeholder="CURRENT_I1 * AVERAGE_VOLTAGE_LN / 1000" maxLength="240" required/></label>
        <button className="btn-primary" type="submit">＋ Add column</button>
      </form>
      {formulaError && <div className="error-banner" role="alert">{formulaError}</div>}
      <div className="derived-formula-list">
        {formulas.map(formula => <div className="derived-formula" key={formula.id}><div><strong>{formula.name}</strong><code>{formula.expression}</code></div><button type="button" className="remove-rule" onClick={() => removeFormula(formula.id)} aria-label={`Remove ${formula.name} derived column`}>Remove</button></div>)}
        {!formulas.length && <p className="empty-state">No derived columns yet. Add a formula above, then load saved records to analyze it.</p>}
      </div>
    </section>

    {hasLoaded && <>
      <section className="info-card">
        <div className="section-heading"><div><span className="eyebrow">PLATFORM-COMPUTED RESULTS</span><h2 className="card-title">Overall values</h2><p className="card-subtitle">{computedRows.length.toLocaleString()} logger records · aggregates use the selected date range</p></div><label className="graph-parameter-control">Analyze column<select aria-label="Choose derived analysis parameter" value={selectedField} onChange={event => setAnalysisField(event.target.value)} disabled={!validDerivedKeys.length}><option value="">Choose a derived column</option>{validDerivedKeys.map(key => <option key={key} value={key}>{metricName(key)}</option>)}</select></label></div>
        {summaries.length ? <div className="derived-summary-grid">{summaries.map(summary => <article className="derived-summary-card" key={summary.id}><span>{metricName(summary.name)}</span><small className="formula-expression">{summary.expression}</small><div className="derived-stats"><span>Latest<strong>{number(summary.latest)}</strong></span><span>Average<strong>{number(summary.average)}</strong></span><span>Total<strong>{number(summary.total)}</strong></span><span>Min / max<strong>{number(summary.minimum)} / {number(summary.maximum)}</strong></span></div><small>{summary.count.toLocaleString()} valid values</small></article>)}</div> : <p className="empty-state">Add a derived column to calculate platform values from these records.</p>}
        <p className="formula-help">Totals sum every valid row in this date range; use average for rate-like values.</p>
      </section>
      {selectedField && <section className="info-card"><div className="section-heading"><div><h2 className="card-title">Custom analysis</h2><p className="card-subtitle">Explore the selected derived value across the loaded records.</p></div></div><TrendChart points={points} metricFields={validDerivedKeys} initialMetric={selectedField}/></section>}
      <section className="info-card">
        <div className="section-heading"><div><h2 className="card-title">Derived data table</h2><p className="card-subtitle">Computed columns are included in downloads.</p></div><button className="btn-secondary" onClick={() => downloadCsv(computedRows, `derived-${device.id}-${new Date().toISOString().slice(0,10)}.csv`)} disabled={!computedRows.length || !formulas.length}>Download derived data</button></div>
        {formulas.length ? <><div className="table-scroll history-records-scroll" role="region" aria-label="Derived analysis results" tabIndex="0"><table className="data-table"><thead><tr><th>Timestamp</th><th>Logger</th>{formulas.map(formula => <th key={formula.id}>{metricName(formula.name)}</th>)}</tr></thead><tbody>{computedRows.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((row,index) => <tr key={`${rowDeviceId(row)}-${telemetryTime(row) || index}`}><td>{date(telemetryTime(row))}</td><td>{rowDeviceId(row)}</td>{formulas.map(formula => <td key={formula.id}>{number(row[formula.name])}</td>)}</tr>)}{!computedRows.length && <tr><td colSpan={formulas.length + 2} className="empty-state">No saved telemetry found for this logger and date range.</td></tr>}</tbody></table></div><div className="pagination-footer"><span>{computedRows.length.toLocaleString()} records · page {currentPage} of {pageCount}</span><div className="page-controls"><button className="page-btn" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>‹</button><button className="page-btn" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>›</button></div></div></> : <p className="empty-state">Create a derived column to see computed values alongside your logger records.</p>}
      </section>
    </>}
  </>;
}

/**
 * @brief Manage account-specific sites and plot logger locations from site coordinates.
 */
function SitesMapPage({ devices, accountId }) {
  const storageKey = `scada-sites-${accountId || 'unknown'}`;
  const [model,setModel] = useState(() => { try { const v=JSON.parse(localStorage.getItem(storageKey)||'{}'); return {sites:Array.isArray(v.sites)?v.sites:[],assignments:v.assignments&&typeof v.assignments==='object'?v.assignments:{}}; } catch { return {sites:[],assignments:{}}; } });
  const [siteName,setSiteName] = useState(''); const [latitude,setLatitude] = useState(''); const [longitude,setLongitude] = useState('');
  const [siteFilter,setSiteFilter] = useState('all'); const [groupFilter,setGroupFilter] = useState('all');
  const commit = next => { setModel(next); localStorage.setItem(storageKey,JSON.stringify(next)); };
  const groups=[...new Set(Object.values(model.assignments).map(item=>String(item.group||'').trim()).filter(Boolean))].sort();
  const visible=devices.filter(device=>{const assignment=model.assignments[device.id]||{};return (siteFilter==='all'||assignment.siteId===siteFilter)&&(groupFilter==='all'||assignment.group===groupFilter);});
  const addSite=e=>{e.preventDefault();const lat=Number(latitude),lon=Number(longitude);if(!siteName.trim()||!Number.isFinite(lat)||lat < -90||lat>90||!Number.isFinite(lon)||lon < -180||lon>180)return;const site={id:`site-${Date.now()}`,name:siteName.trim(),latitude:lat,longitude:lon};commit({...model,sites:[...model.sites,site]});setSiteName('');setLatitude('');setLongitude('');};
  const updateAssignment=(deviceId,key,value)=>commit({...model,assignments:{...model.assignments,[deviceId]:{...(model.assignments[deviceId]||{}),[key]:value}}});
  const points=model.sites.filter(site=>Number.isFinite(Number(site.latitude))&&Number.isFinite(Number(site.longitude)));
  const minLat=points.length?Math.min(...points.map(x=>Number(x.latitude))):0,maxLat=points.length?Math.max(...points.map(x=>Number(x.latitude))):1,minLon=points.length?Math.min(...points.map(x=>Number(x.longitude))):0,maxLon=points.length?Math.max(...points.map(x=>Number(x.longitude))):1;
  const xFor=lon=>80+(maxLon===minLon?0.5:(Number(lon)-minLon)/(maxLon-minLon))*840;
  const yFor=lat=>40+(maxLat===minLat?0.5:1-(Number(lat)-minLat)/(maxLat-minLat))*340;
  return <div className="page-stack"><section className="info-card"><div className="section-heading"><div><span className="eyebrow">FLEET LOCATIONS</span><h1 className="card-title">Sites & logger map</h1><p className="card-subtitle">Create sites with coordinates, then assign owned loggers and groups. Map markers show loggers per site.</p></div></div>
    <form className="site-create-form" onSubmit={addSite}><label>Site name<input required value={siteName} onChange={e=>setSiteName(e.target.value)} placeholder="Factory, building, or customer site"/></label><label>Latitude<input required type="number" min="-90" max="90" step="any" value={latitude} onChange={e=>setLatitude(e.target.value)} placeholder="e.g. 19.0760"/></label><label>Longitude<input required type="number" min="-180" max="180" step="any" value={longitude} onChange={e=>setLongitude(e.target.value)} placeholder="e.g. 72.8777"/></label><button className="btn-primary" type="submit">Add site</button></form>
    <div className="site-map-filters"><label>Site<select value={siteFilter} onChange={e=>setSiteFilter(e.target.value)}><option value="all">All sites</option>{model.sites.map(site=><option key={site.id} value={site.id}>{site.name}</option>)}</select></label><label>Group<select value={groupFilter} onChange={e=>setGroupFilter(e.target.value)}><option value="all">All groups</option>{groups.map(group=><option key={group}>{group}</option>)}</select></label><span>{visible.length} of {devices.length} loggers</span></div>
    <div className="logger-coordinate-map" role="img" aria-label="Logger site coordinate map"><svg viewBox="0 0 1000 430" preserveAspectRatio="none"><defs><pattern id="map-grid" width="50" height="43" patternUnits="userSpaceOnUse"><path d="M 50 0 L 0 0 0 43" fill="none" stroke="currentColor" strokeOpacity=".12" strokeWidth="1"/></pattern></defs><rect width="1000" height="430" fill="url(#map-grid)"/>{[...new Set(visible.map(d=>model.assignments[d.id]?.siteId).filter(Boolean))].map(siteId=>{const site=points.find(x=>x.id===siteId);if(!site)return null;const count=visible.filter(d=>model.assignments[d.id]?.siteId===siteId).length;return <g key={site.id} transform={`translate(${xFor(site.longitude)},${yFor(site.latitude)})`}><circle r="17" className="site-map-marker"/><text y="5" textAnchor="middle" className="site-map-count">{count}</text><text y="34" textAnchor="middle" className="site-map-label">{site.name}</text></g>;})}</svg><span className="map-coordinate-note">Coordinate overview · not a road/navigation map</span></div>
  </section><section className="info-card"><div className="section-heading"><div><h2 className="card-title">Logger site and group assignments</h2><p className="card-subtitle">Assignments are saved in this browser for the signed-in account.</p></div></div><div className="table-scroll"><table className="data-table"><thead><tr><th>Logger</th><th>Site</th><th>Group</th><th>Coordinates</th></tr></thead><tbody>{visible.map(device=>{const assignment=model.assignments[device.id]||{};const site=points.find(x=>x.id===assignment.siteId);return <tr key={device.id}><td>{device.name}<small className="device-id">{device.id}</small></td><td><select aria-label={`Site for ${device.id}`} value={assignment.siteId||''} onChange={e=>updateAssignment(device.id,'siteId',e.target.value)}><option value="">Unassigned</option>{model.sites.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></td><td><input aria-label={`Group for ${device.id}`} value={assignment.group||''} onChange={e=>updateAssignment(device.id,'group',e.target.value)} placeholder="e.g. Floor 1, Pump room"/></td><td>{site?`${site.latitude}, ${site.longitude}`:'—'}</td></tr>;})}{!visible.length&&<tr><td colSpan="4" className="empty-state">No loggers match these filters.</td></tr>}</tbody></table></div></section></div>;
}

/**
 * @brief Display active and cleared alarms with browser-persisted acknowledgement history.
 */
function AlarmHistoryPage({ events, onAcknowledge }) {
  const [filter,setFilter]=useState('all');
  const rows=events.filter(item=>filter==='all'||(filter==='active'&&!item.clearedAt)||(filter==='cleared'&&item.clearedAt));
  return <section className="info-card"><div className="section-heading"><div><span className="eyebrow">EVENT REGISTER</span><h1 className="card-title">Alarm acknowledgement & history</h1><p className="card-subtitle">Active events, acknowledgements, and clear times for this account in this browser.</p></div><label>Show<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All events</option><option value="active">Active</option><option value="cleared">Cleared</option></select></label></div><div className="table-scroll"><table className="data-table"><thead><tr><th>Priority</th><th>Logger</th><th>Alarm</th><th>Started</th><th>Acknowledged by</th><th>Cleared</th><th>Action</th></tr></thead><tbody>{rows.map(item=><tr key={item.eventId}><td><span className={`alarm-severity ${(item.priority||'warning').toLowerCase()}`}>{item.priority}</span></td><td>{item.device}<small className="device-id">{item.imei}</small></td><td>{item.message}</td><td>{date(item.startedAt)}</td><td>{item.acknowledgedAt?`${item.acknowledgedBy} · ${date(item.acknowledgedAt)}`:'—'}</td><td>{item.clearedAt?date(item.clearedAt):'Active'}</td><td>{!item.clearedAt&&!item.acknowledgedAt&&<button className="btn-secondary" onClick={()=>onAcknowledge(item.eventId)}>Acknowledge</button>}</td></tr>)}{!rows.length&&<tr><td colSpan="7" className="empty-state">No alarm history yet. Active alarms will appear here as logger telemetry updates.</td></tr>}</tbody></table></div></section>;
}

/** @brief Export an account's current logger fleet and active alarm snapshot. */
function ReportsPage({ devices, alarms }) {
  const [message,setMessage]=useState('');
  const downloadFleetReport=()=>{
    const rows=devices.map(device=>({
      logger_id:device.id, name:device.name, status:device.status,
      solution:device.solution, vendor:device.vendor, valid_until:device.validUntil,
      last_update:device.lastUpdated, energy_kwh:rowHasField(device.raw||{},'KWH')??'',
      power_factor:rowHasField(device.raw||{},'AVERAGE_PF')??'',
      active_alarms:alarms.filter(alarm=>alarm.imei===device.id).map(alarm=>alarm.message).join(' | '),
    }));
    if(!rows.length){setMessage('No owned loggers are available to report.');return;}
    downloadCsv(rows,`fleet-report-${new Date().toISOString().slice(0,10)}.csv`);
    setMessage(`Downloaded a snapshot of ${rows.length} owned logger${rows.length===1?'':'s'}.`);
  };
  return <div className="page-stack"><section className="info-card"><div className="section-heading"><div><span className="eyebrow">FLEET REPORTS</span><h1 className="card-title">Reports</h1><p className="card-subtitle">Export an account-scoped snapshot with validity, current energy readings, and active alarm summaries.</p></div><button className="btn-primary" onClick={downloadFleetReport} disabled={!devices.length}>Download fleet CSV</button></div><div className="derived-summary-grid"><article className="derived-summary-card"><span>Owned loggers</span><strong>{devices.length}</strong></article><article className="derived-summary-card"><span>Active alarms</span><strong>{alarms.length}</strong></article><article className="derived-summary-card"><span>Generated</span><strong>{new Date().toLocaleString()}</strong></article></div>{message&&<p className="notice-banner" role="status">{message}</p>}</section><section className="info-card"><div className="section-heading"><div><h2 className="card-title">Scheduled delivery</h2><p className="card-subtitle">Automatic email schedules need a server-side scheduler and verified mail transport. This installation does not expose that service yet.</p></div></div><div className="command-safety-note">For now, download a fresh report when needed. Scheduling from this browser would stop when you sign out or close it, so no misleading local schedule is shown.</div></section></div>;
}

/**
 * @brief Build and publish a user-authored configuration message to an owned logger.
 */
function DeviceCommandDraftPage({ devices, accountId }) {
  const [deviceId,setDeviceId]=useState(devices[0]?.id||''); const [topic,setTopic]=useState(''); const [payload,setPayload]=useState('{\n  "config": {}\n}'); const [notice,setNotice]=useState(''); const [publishing,setPublishing]=useState(false);
  useEffect(()=>{if(!devices.some(d=>d.id===deviceId))setDeviceId(devices[0]?.id||'');},[devices,deviceId]);
  const parseDraft=()=>{const parsed=JSON.parse(payload);const cleanTopic=topic.trim();if(!cleanTopic)throw new Error('Enter a publish topic.');if(cleanTopic.length>200||/[+#\s\x00-\x1f\x7f]/.test(cleanTopic))throw new Error('Topic must be 1–200 characters with no spaces, control characters, or MQTT wildcards.');if(!cleanTopic.split('/').includes(String(deviceId)))throw new Error('Include the selected logger ID as a topic segment to bind this command to that logger.');if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('Payload must be a JSON object.');if(new TextEncoder().encode(JSON.stringify(parsed)).length>16000)throw new Error('Payload must be 16 KB or smaller.');return {parsed,cleanTopic};};
  const saveDraft=()=>{try{const {parsed,cleanTopic}=parseDraft();const key=`scada-command-draft-${accountId||'unknown'}`;localStorage.setItem(key,JSON.stringify({deviceId,topic:cleanTopic,payload:parsed,savedAt:new Date().toISOString()}));setNotice('Draft saved in this browser.');}catch(e){setNotice(e.message==='Unexpected end of JSON input'||e instanceof SyntaxError?'Payload must be valid JSON.':e.message);}};
  const publish=async()=>{setNotice('');try{const {parsed,cleanTopic}=parseDraft();setPublishing(true);const result=await request('/api/devices/config/publish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({device_id:deviceId,topic:cleanTopic,payload:parsed})});setNotice(result.message||'Publish request accepted; check the broker status in Node-RED.');}catch(e){setNotice(e.message==='Unexpected end of JSON input'||e instanceof SyntaxError?'Payload must be valid JSON.':e.message||'Could not queue command.');}finally{setPublishing(false);}};
  let formatted='';try{formatted=JSON.stringify(JSON.parse(payload),null,2);}catch{}
  const selected=devices.find(device=>device.id===deviceId);
  return <section className="info-card"><div className="section-heading"><div><span className="eyebrow">DEVICE CONFIGURATION</span><h1 className="card-title">Command topic & payload</h1><p className="card-subtitle">Publish a JSON configuration message to a logger registered to your account.</p></div></div><div className="command-safety-note">Use only documented device topics and configuration fields. The API verifies logger ownership and routes the message through the MQTT broker that most recently delivered telemetry for that logger. Node-RED must show that broker as connected; device acknowledgement is not available through this publish endpoint.</div><div className="command-draft-form"><label>Owned logger<select value={deviceId} onChange={e=>setDeviceId(e.target.value)}>{devices.map(d=><option key={d.id} value={d.id}>{d.name} · {d.id}</option>)}</select></label><p className="formula-help">Application: {selected?.solution||'—'} · Use the topic and payload schema documented for this application/device.</p><label>Publish topic<input value={topic} onChange={e=>setTopic(e.target.value)} placeholder={`e.g. devices/${deviceId||'<logger-id>'}/config`}/></label><label>JSON payload<textarea rows="8" value={payload} onChange={e=>setPayload(e.target.value)}/></label><div className="command-actions"><button className="btn-secondary" onClick={saveDraft} disabled={!deviceId||publishing}>Save draft</button><button className="btn-primary" onClick={publish} disabled={!deviceId||publishing}>{publishing?'Sending…':'Publish configuration'}</button></div></div>{notice&&<p className="notice-banner" role="status">{notice}</p>}<div className="command-preview"><strong>Preview</strong><p>Topic: <code>{topic||'—'}</code></p><pre>{formatted||'Invalid JSON payload'}</pre></div></section>;
}

/**
 * @brief Convert an owned registry row to the logger model used before telemetry arrives.
 * @param {Object} row Verified `/api/devices` row.
 * @returns {Object} Logger model in Awaiting state with its registry metadata.
 */
function normalizeOwnedLogger(row) {
  const id=rowDeviceId(row)||'';
  return {id,name:row.name||row.device_name||id,status:'Awaiting',solution:row.solution_type||row.solution||'—',version:row.application_version||'—',vendor:row.vendor||'—',validUntil:row.valid_until||row.validity_date||row.expires_at||'',lastUpdated:'—',raw:row.raw||{}};
}

/**
 * @brief Own authentication, registry, live telemetry, preferences, and view routing.
 * @details Loads the owned registry after login, polls telemetry while visible,
 * derives watchdog/alarm state, and passes data/actions to page components.
 * @returns {JSX.Element} Sign-in screen or the authenticated SCADA application.
 */
function App() {
  const requestInFlight = useRef(false);
  const ownedDeviceIds = useRef(new Set());
  const foreignDeviceIds = useRef(new Set());
  const ownershipLoaded = useRef(false);
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [user, setUser] = useState(() => persistedAuthSession?.user || null); const [loginError, setLoginError] = useState(()=>persistedSessionExpired?'Your session timed out. Sign in again to continue.':''); const [loginLoading, setLoginLoading] = useState(false);
  const [sessionExpiresAt,setSessionExpiresAt]=useState(()=>persistedAuthSession?.expiresAt||null); const [sessionNow,setSessionNow]=useState(Date.now()); const [extendingSession,setExtendingSession]=useState(false);
  const [activeMenu, setActiveMenu] = useState('overview'); const [devices, setDevices] = useState([]);
  const [registeredDevices,setRegisteredDevices]=useState([]); const [showAddLogger,setShowAddLogger]=useState(false); const [registryLoading,setRegistryLoading]=useState(false);
  const [savingLogger,setSavingLogger]=useState(false); const [loggerError,setLoggerError]=useState(''); const [loggerToRenew,setLoggerToRenew]=useState(null); const [registryError,setRegistryError]=useState('');
  const [alarmEvents,setAlarmEvents]=useState([]);
  const [theme, setTheme] = useState(() => {
    const savedTheme = localStorage.getItem('scada-theme');
    return THEMES.some(option => option.id === savedTheme) ? savedTheme : 'light';
  });
  const [themeMode, setThemeMode] = useState(() => localStorage.getItem('scada-theme-mode') === 'dark' ? 'dark' : 'light');
  const [brandLogo, setBrandLogo] = useState(() => localStorage.getItem('scada-brand-logo') || '');
  const [brandTagline, setBrandTagline] = useState(() => localStorage.getItem('scada-brand-tagline') || '');
  const [brandingNotice, setBrandingNotice] = useState('');
  const [overviewMetricPreferences, setOverviewMetricPreferences] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('scada-overview-metrics') || '{}');
      return saved && typeof saved === 'object' && !Array.isArray(saved)
        ? Object.fromEntries(Object.entries(saved).filter(([, fields]) => Array.isArray(fields)).map(([id, fields]) => [id, fields.filter(field => typeof field === 'string')]))
        : {};
    } catch { return {}; }
  });
  const [overviewWidgets, setOverviewWidgets] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('scada-overview-widgets') || 'null');
      const allowed = new Set(OVERVIEW_WIDGETS.map(widget => widget.id));
      return Array.isArray(saved) ? [...new Set(saved.filter(widget => allowed.has(widget)))] : OVERVIEW_WIDGETS.map(widget => widget.id);
    } catch { return OVERVIEW_WIDGETS.map(widget => widget.id); }
  });
  const [derivedColumnsByDevice, setDerivedColumnsByDevice] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('scada-derived-columns') || '{}');
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
      return Object.fromEntries(Object.entries(saved).filter(([, formulas]) => Array.isArray(formulas)).map(([id, formulas]) => [id, formulas.filter(formula => {
        if (!formula || typeof formula !== 'object' || typeof formula.id !== 'string' ||
          typeof formula.name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(formula.name) ||
          typeof formula.expression !== 'string' || formula.expression.length > 240) return false;
        try { evaluateFormula(formula.expression, {}); return true; } catch { return false; }
      }).slice(0,12)]));
    } catch { return {}; }
  });
  const [now, setNow] = useState(Date.now());
  const [billingSnapshotsByDevice, setBillingSnapshotsByDevice] = useState({});
  const [alarmRulesByDevice, setAlarmRulesByDevice] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('scada-alarm-rules') || '[]');
      return Array.isArray(saved) ? { '*': saved } : saved;
    } catch { return {}; }
  });
  const [unitRatesByDevice, setUnitRatesByDevice] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('scada-unit-rate') || '8');
      return typeof saved === 'number' ? { '*': saved } : saved;
    } catch { return { '*': 8 }; }
  });
  const [powerFactorTargets, setPowerFactorTargets] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('scada-pf-targets') || '{}');
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch { return {}; }
  });
  const [watchdogPeriodsByDevice, setWatchdogPeriodsByDevice] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('scada-watchdog-periods') || '{}');
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch { return {}; }
  });
  const [notification, setNotification] = useState(() => { try { return {...{email:'',lineUserId:''},...JSON.parse(localStorage.getItem('scada-notifications')||'{}')}; } catch { return {email:'',lineUserId:''}; } });
  const [notice, setNotice] = useState('');
  const [imeiFilter, setImeiFilter] = useState('');
  const [selectedDeviceId, setSelectedDeviceId] = useState(null); const [telemetryError, setTelemetryError] = useState(''); const [refreshing, setRefreshing] = useState(false); const [lastRefresh, setLastRefresh] = useState(null);
  const [selectedDeviceTab, setSelectedDeviceTab] = useState('overview');
  const [pendingAlarmFocus, setPendingAlarmFocus] = useState(null);

  const refresh = useCallback(async () => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    setRefreshing(true);
    try {
      const rows = await request('/api/telemetry');
      if (!Array.isArray(rows)) throw new Error('Telemetry API returned an invalid response.');
      const conflicts = rows.filter(row=>{const owner=rowOwnerId(row);return owner!==null&&owner!==String(authUserId);}).map(rowDeviceId).filter(Boolean);
      conflicts.forEach(id=>foreignDeviceIds.current.add(id));
      foreignDeviceIds.current.forEach(id=>ownedDeviceIds.current.delete(id));
      if(conflicts.length){
        setRegisteredDevices(current=>current.filter(device=>!foreignDeviceIds.current.has(device.id)));
        setRegistryError('A logger was hidden because its telemetry is linked to a different user ID. Check the logger assignment in Node-RED.');
      }
      const userRows = rows.filter(row=>telemetryBelongsToUser(row,authUserId)&&!foreignDeviceIds.current.has(rowDeviceId(row)));
      const normalized = ownershipLoaded.current ? normalizeDevices(userRows).filter(device=>ownedDeviceIds.current.has(device.id)&&!foreignDeviceIds.current.has(device.id)) : []; setDevices(normalized); setNow(Date.now()); setTelemetryError(''); setLastRefresh(new Date());
    } catch (err) { setTelemetryError(err.message || 'Could not load device telemetry.'); }
    finally { requestInFlight.current = false; setRefreshing(false); }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('scada-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.mode = themeMode;
    localStorage.setItem('scada-theme-mode', themeMode);
  }, [themeMode]);

  useEffect(() => {
    if (!user || !authUserId) { setAlarmEvents([]); return; }
    try { const stored=JSON.parse(localStorage.getItem(`scada-alarm-events-${authUserId}`)||'[]'); setAlarmEvents(Array.isArray(stored)?stored:[]); }
    catch { setAlarmEvents([]); }
  }, [user]);

  useEffect(() => {
    if (!user) return undefined;
    let cancelled=false;
    ownershipLoaded.current=false;ownedDeviceIds.current=new Set();setRegistryError('');setRegistryLoading(true);
    if(!authUserId){setRegistryLoading(false);setRegistryError('Your login response did not include a user ID. Return user_id, userId, userid, userID, id, _id, or uid from /api/login.');return undefined;}
    request('/api/devices').then(result=>{
      if(result.success===false)throw new Error(result.error||'Could not load your data loggers.');
      const apiRows=responseRows(result,'devices','rows','data');
      apiRows.forEach(row=>{const owner=rowOwnerId(row);const id=rowDeviceId(row);if(id&&owner!==null&&owner!==String(authUserId))foreignDeviceIds.current.add(id);});
      const mismatchedOwnerCount=apiRows.filter(row=>rowDeviceId(row)&&rowOwnerId(row)!==null&&rowOwnerId(row)!==String(authUserId)).length;
      const rows=apiRows.filter(row=>belongsToUser(row,authUserId)&&!foreignDeviceIds.current.has(rowDeviceId(row)));
      const list=rows.map(normalizeOwnedLogger).filter(d=>d.id);
      if(!cancelled){
        ownedDeviceIds.current=new Set(list.map(d=>d.id));ownershipLoaded.current=true;setRegisteredDevices(list);
        setDevices(current=>current.filter(d=>ownedDeviceIds.current.has(d.id)));setRegistryLoading(false);
        const missingOwner=apiRows.some(row=>rowOwnerId(row)===null);
        setRegistryError(mismatchedOwnerCount?`${mismatchedOwnerCount} logger row${mismatchedOwnerCount===1?' was':'s were'} returned with an owner that does not match this signed-in account, so ${mismatchedOwnerCount===1?'it was':'they were'} hidden. Check the user_id saved on authorized_devices and returned by /api/login.`:missingOwner?'Logger rows without an owner ID are hidden. Return user_id or userid with every /api/devices row.':'');
      }
    }).catch(err=>{if(!cancelled){ownedDeviceIds.current=new Set();ownershipLoaded.current=false;setRegisteredDevices([]);setRegistryError(err.message||'Could not load your registered data loggers.');setRegistryLoading(false);}});
    return () => { cancelled=true; };
  }, [user]);

  useEffect(() => {
    if (!user) return undefined;
    const syncWhenVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    syncWhenVisible();
    const interval = window.setInterval(syncWhenVisible, 5000);
    document.addEventListener('visibilitychange', syncWhenVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', syncWhenVisible);
    };
  }, [user, refresh]);

  const handleLogin = async e => {
    e.preventDefault(); setLoginError(''); setLoginLoading(true);
    try {
      const data = await request('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
      const loginUser=data.user||data.data?.user||data.profile||data.data||(data.success?data:null);
      if (!data.success || !loginUser) throw new Error(data.error || 'Access denied. Check your email and password.');
      authToken=data.token||data.access_token||data.accessToken||data.data?.token||data.data?.access_token||loginUser.token||null;
      authUserId=getLoginUserId(data,loginUser);
      if(!authToken)throw new Error('The sign-in service did not return a session token.');
      const expiryValue=data.expires_at||data.expiresAt;
      const expiresAt=Number(expiryValue)||Date.parse(expiryValue)||Date.now()+SESSION_DURATION_MS;
      sessionStorage.setItem(AUTH_SESSION_KEY,JSON.stringify({token:authToken,user:loginUser,userId:authUserId,expiresAt}));
      setSessionExpiresAt(expiresAt);setSessionNow(Date.now());
      setUser(loginUser); setPassword('');
    } catch (err) { setLoginError(err instanceof TypeError ? `Could not connect to the sign-in service at ${API_BASE}. Check that Node-RED is running and reachable.` : err.message || `Could not connect to the sign-in service at ${API_BASE}.`); }
    finally { setLoginLoading(false); }
  };

  const displayedDevices = useMemo(() => {
    const byId = new Map(registeredDevices.map(device => [device.id, device]));
    devices.filter(device => ownedDeviceIds.current.has(device.id)).forEach(device => byId.set(device.id, { ...byId.get(device.id), ...device, validUntil: byId.get(device.id)?.validUntil || device.validUntil || '' }));
    return Array.from(byId.values()).map(device => {
      const threshold = watchdogMinutes(device.id, watchdogPeriodsByDevice);
      const lastSeen = Date.parse(telemetryTime(device.raw || {}));
      const watchdogOffline = Number.isFinite(lastSeen) && now - lastSeen > threshold * 60000;
      return { ...device, watchdogMinutes: threshold, watchdogOffline, status: watchdogOffline ? 'Offline' : device.status };
    }).sort((first, second) => first.id.localeCompare(second.id));
  }, [devices, registeredDevices, watchdogPeriodsByDevice, now]);
  const imeiNeedle=imeiFilter.trim().toLowerCase();
  const filteredDevices=useMemo(()=>imeiNeedle?displayedDevices.filter(device=>matchesMeterIdentity({...device.raw,device_id:device.id,device_name:device.name},imeiNeedle)):displayedDevices,[displayedDevices,imeiNeedle]);
  const selectedDevice = filteredDevices.find(d => d.id === selectedDeviceId);
  const selectedNumericFields = selectedDevice ? getNumericFields([selectedDevice]) : [];
  const selectedOverviewMetrics = selectedDevice
    ? Object.prototype.hasOwnProperty.call(overviewMetricPreferences, selectedDevice.id)
      ? overviewMetricPreferences[selectedDevice.id].filter(field => selectedNumericFields.includes(field))
      : selectedNumericFields.slice(0,3)
    : [];
  const unitRate = selectedDevice ? (unitRatesByDevice[selectedDevice.id] ?? unitRatesByDevice['*'] ?? 8) : 8;
  const fleetTariff = Number(unitRatesByDevice['*'] ?? 8);
  const powerFactorTarget = selectedDevice ? Number(powerFactorTargets[selectedDevice.id] ?? 0.95) : 0.95;
  const billingSnapshot = selectedDevice ? billingSnapshotsByDevice[selectedDevice.id] : null;
  const notificationAlarms = getTriggeredAlarms(displayedDevices, alarmRulesByDevice, now, powerFactorTargets, watchdogPeriodsByDevice);
  const alarmSignature=notificationAlarms.map(item=>`${item.id}|${item.priority}|${item.message}`).join('~');
  useEffect(()=>{
    if(!user||!authUserId)return;
    const active=new Map(notificationAlarms.map(item=>[item.id,item]));
    setAlarmEvents(current=>{
      const next=current.map(event=>!event.clearedAt&&!active.has(event.alarmId)?{...event,clearedAt:new Date().toISOString()}:event);
      active.forEach(alarm=>{
        if(!next.some(event=>event.alarmId===alarm.id&&!event.clearedAt))next.unshift({eventId:`${alarm.id}-${Date.now()}`,alarmId:alarm.id,device:alarm.device,imei:alarm.imei,message:alarm.message,priority:alarm.priority,startedAt:new Date().toISOString(),acknowledgedAt:null,acknowledgedBy:'',clearedAt:null});
      });
      const bounded=next.slice(0,500);localStorage.setItem(`scada-alarm-events-${authUserId}`,JSON.stringify(bounded));return bounded;
    });
  },[user,alarmSignature]);

  const activeAlarmRules = selectedDevice ? (alarmRulesByDevice[selectedDevice.id] || alarmRulesByDevice['*'] || []) : [];
  const setAndSaveAlarmRules = value => {
    if (!selectedDevice) return;
    setAlarmRulesByDevice(current => {
      const updated = { ...current, [selectedDevice.id]: value };
      localStorage.setItem('scada-alarm-rules', JSON.stringify(updated));
      return updated;
    });
  };
  const updateOverviewMetric = (deviceId, field) => {
    setOverviewMetricPreferences(current => {
      const currentFields = Object.prototype.hasOwnProperty.call(current, deviceId)
        ? current[deviceId]
        : getNumericFields([displayedDevices.find(device => device.id === deviceId)].filter(Boolean)).slice(0,3);
      const nextFields = currentFields.includes(field)
        ? currentFields.filter(item => item !== field)
        : [...currentFields, field];
      const updated = { ...current, [deviceId]: nextFields };
      localStorage.setItem('scada-overview-metrics', JSON.stringify(updated));
      return updated;
    });
  };
  const updateOverviewWidget = widgetId => {
    setOverviewWidgets(current => {
      const updated = current.includes(widgetId) ? current.filter(item => item !== widgetId) : [...current, widgetId];
      localStorage.setItem('scada-overview-widgets', JSON.stringify(updated));
      return updated;
    });
  };
  const updateDerivedColumns = (deviceId, update) => {
    setDerivedColumnsByDevice(current => {
      const existing = current[deviceId] || [];
      const next = update(existing);
      const updated = { ...current, [deviceId]: next };
      localStorage.setItem('scada-derived-columns', JSON.stringify(updated));
      return updated;
    });
  };
  const updatePowerFactorTarget = (deviceId, target) => {
    if (!Number.isFinite(target) || target < 0.01 || target > 1) return;
    setPowerFactorTargets(current => {
      const updated = { ...current, [deviceId]: target };
      localStorage.setItem('scada-pf-targets', JSON.stringify(updated));
      return updated;
    });
  };
  const updateWatchdogPeriod = (deviceId, period) => {
    if (!Number.isInteger(period) || period < 1 || period > 1440) return;
    setWatchdogPeriodsByDevice(current => {
      const updated = { ...current, [deviceId]: period };
      localStorage.setItem('scada-watchdog-periods', JSON.stringify(updated));
      return updated;
    });
  };
  const updateFleetTariff = value => {
    if (!Number.isFinite(value) || value < 0) return;
    setUnitRatesByDevice(current => {
      const updated = { ...current, '*': value };
      localStorage.setItem('scada-unit-rate', JSON.stringify(updated));
      return updated;
    });
  };
  const createLogger = async payload => {
    if (!authUserId) {
      setLoggerError('Could not link this logger because your account ID is missing. Sign out and sign in again.');
      return;
    }
    setSavingLogger(true);
    setLoggerError('');
    try {
      const checkout = await request('/api/payments/logger/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!checkout.order_id || !checkout.payment_session_id) throw new Error(checkout.error || 'The payment service did not return a checkout session.');
      const Cashfree = await loadCashfreeSdk();
      const cashfree = Cashfree({ mode: checkout.mode === 'production' ? 'production' : 'sandbox' });
      await cashfree.checkout({ paymentSessionId: checkout.payment_session_id, redirectTarget: '_modal' });
      const created = await request('/api/payments/logger/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_id: checkout.order_id }),
      });
      if (created.success === false || created.payment_status !== 'SUCCESS') throw new Error(created.error || 'Payment is not confirmed yet. Complete checkout and retry.');
      const result = await request('/api/devices');
      if (result.success === false) throw new Error(result.error || 'Could not verify logger ownership.');
      const rows = responseRows(result, 'devices', 'rows', 'data')
        .filter(row => belongsToUser(row, authUserId) && !foreignDeviceIds.current.has(rowDeviceId(row)));
      const list = rows.map(normalizeOwnedLogger).filter(device => device.id);
      const createdId = rowDeviceId(created.device || created.logger || created.data?.device || created.data?.logger || created) || payload.device_id;
      if (!list.some(device => device.id === createdId)) {
        throw new Error('The logger was not confirmed in your account. Check that the device table saved the user ID before retrying.');
      }
      setRegisteredDevices(list);
      ownedDeviceIds.current = new Set(list.map(device => device.id));
      ownershipLoaded.current = true;
      setShowAddLogger(false);
    } catch (err) {
      setLoggerError(err.message || 'Could not add this logger.');
    } finally {
      setSavingLogger(false);
    }
  };
  const acknowledgeAlarm=eventId=>setAlarmEvents(current=>{
    const next=current.map(event=>event.eventId===eventId&&!event.clearedAt&&!event.acknowledgedAt?{...event,acknowledgedAt:new Date().toISOString(),acknowledgedBy:user?.full_name||user?.name||user?.email||'Account user'}:event);
    localStorage.setItem(`scada-alarm-events-${authUserId}`,JSON.stringify(next));return next;
  });

  const selectedSnapshot = selectedDevice ? {
    IMEI: selectedDevice.id,
    Energy_kWh: rowHasField(selectedDevice.raw, 'KWH') ?? '',
    Billing_value: billingSnapshot && Number.isFinite(billingSnapshot.usage) ? (billingSnapshot.usage * unitRate).toFixed(2) : '',
    ...Object.fromEntries(Object.entries(selectedDevice.raw).filter(([key]) => !['IMEI', 'Energy_kWh', 'Billing_value', 'device_id', 'device_name', 'status', 'last_updated'].includes(key))),
    device_id: selectedDevice.id,
    device_name: selectedDevice.name,
    status: selectedDevice.status,
    last_updated: selectedDevice.lastUpdated,
  } : null;
  const openMenu = menu => {
    setActiveMenu(menu);
    setSelectedDeviceId(null);
    setSelectedDeviceTab('overview');
  };
  const selectDevice = device => {
    setActiveMenu('devices');
    setSelectedDeviceId(device.id);
    setSelectedDeviceTab('overview');
  };
  const signOut = useCallback((reason = '') => {
    if(authToken)request('/api/session/logout',{method:'POST'}).catch(()=>{});
    sessionStorage.removeItem(AUTH_SESSION_KEY);
    authToken=null;authUserId=null;ownershipLoaded.current=false;ownedDeviceIds.current=new Set();foreignDeviceIds.current=new Set();
    setUser(null);setSessionExpiresAt(null);setDevices([]);setRegisteredDevices([]);setSelectedDeviceId(null);setSelectedDeviceTab('overview');setActiveMenu('overview');setImeiFilter('');setTelemetryError('');setRegistryError('');setLoginError(reason);setPassword('');
  },[]);
  const extendSession=async()=>{
    if(extendingSession)return;
    setExtendingSession(true);
    try{
      const result=await request('/api/session/extend',{method:'POST'});
      const expiresAt=Number(result.expires_at||result.expiresAt);
      if(!result.success||!Number.isFinite(expiresAt))throw new Error(result.error||'Could not extend session. Please sign in again.');
      setSessionExpiresAt(expiresAt);setSessionNow(Date.now());
      sessionStorage.setItem(AUTH_SESSION_KEY,JSON.stringify({token:authToken,user,userId:authUserId,expiresAt}));
      setNotice('Session extended for 30 minutes.');
    }catch(error){signOut(error.message||'Your session could not be extended. Please sign in again.');}
    finally{setExtendingSession(false);}
  };
  useEffect(()=>{
    if(!user||!sessionExpiresAt)return undefined;
    const tick=()=>{
      const current=Date.now();setSessionNow(current);
      if(current>=Number(sessionExpiresAt))signOut('Your session timed out. Sign in again to continue.');
    };
    tick();const timer=window.setInterval(tick,1000);
    return()=>window.clearInterval(timer);
  },[user,sessionExpiresAt,signOut]);
  const openAlarm = alarm => {
    const device = displayedDevices.find(item => item.id === alarm.imei);
    if (!device) {
      openMenu('devices');
      return;
    }
    setActiveMenu('devices');
    setSelectedDeviceId(device.id);
    setSelectedDeviceTab(alarm.feature === 'operations' ? 'alarms' : 'overview');
    setImeiFilter('');
    setPendingAlarmFocus({ deviceId: device.id, feature: alarm.feature || 'operations' });
  };
  useEffect(() => {
    if (!pendingAlarmFocus || !selectedDevice || selectedDevice.id !== pendingAlarmFocus.deviceId) return;
    const anchorId = pendingAlarmFocus.feature === 'watchdog'
      ? `logger-watchdog-${pendingAlarmFocus.deviceId}`
      : pendingAlarmFocus.feature === 'powerFactor'
        ? `logger-${pendingAlarmFocus.deviceId}-power-factor`
        : `logger-${pendingAlarmFocus.deviceId}-alarms`;
    const anchor = document.getElementById(anchorId);
    if (!anchor) return;
    anchor.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setPendingAlarmFocus(null);
  }, [pendingAlarmFocus, selectedDevice, selectedDeviceTab]);
  const sessionRemainingMs=Math.max(0,Number(sessionExpiresAt||0)-sessionNow);
  const sessionCountdown=`${String(Math.floor(sessionRemainingMs/60000)).padStart(2,'0')}:${String(Math.floor((sessionRemainingMs%60000)/1000)).padStart(2,'0')}`;
  if (!user) return <div className="login-container"><div className="login-card"><div className="login-card-top"><span className="login-brand"><BrandMark logo={brandLogo}/><span>IOT SCADA</span></span><div className="login-appearance-controls"><ThemeSelect theme={theme} onChange={setTheme}/><ThemeModeToggle mode={themeMode} onToggle={()=>setThemeMode(current=>current==='dark'?'light':'dark')}/></div></div><span className="eyebrow">{brandTagline || 'YOUR OPERATIONS, IN FOCUS'}</span><h2>IOT SCADA</h2><p>Sign in to your control center</p>{loginError && <div className="error-banner" role="alert">{loginError}</div>}<form onSubmit={handleLogin}>
    <div className="form-group"><label htmlFor="email">Email</label><input id="email" type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required /></div>
    <div className="form-group"><label htmlFor="password">Password</label><input id="password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required /></div>
    <button type="submit" className="btn-submit" disabled={loginLoading}>{loginLoading ? 'Authenticating…' : 'Sign In'}</button>
  </form></div></div>;

  const sectionTitle = selectedDevice ? `${selectedDevice.name} · ${({ overview: 'Overview', data: 'Logged data', graph: 'Graph', derived: 'Derived columns', alarms: 'Alarms', energy: 'Energy' })[selectedDeviceTab]}` : ({ overview: 'Overview', devices: 'Loggers', solutions: 'Solutions', sites: 'Sites & map', alarms: 'Alarm history', reports: 'Reports', commands: 'Device config', notifications: 'Settings' })[activeMenu];
  return <div className={`app-layout theme-${theme}`}><Sidebar activeMenu={activeMenu} setActiveMenu={openMenu} brandLogo={brandLogo} brandTagline={brandTagline} /><main className="main-content">
    <AppHeader sectionTitle={sectionTitle} imeiFilter={imeiFilter} onFilterChange={setImeiFilter} alarms={notificationAlarms} onOpenAlarm={openAlarm} theme={theme} onThemeChange={setTheme} themeMode={themeMode} onToggleThemeMode={()=>setThemeMode(current=>current==='dark'?'light':'dark')} user={user} onSettings={()=>openMenu('notifications')} onSignOut={signOut} lastRefresh={lastRefresh}/>
    <div className="page-content">
      <div className={`session-status-bar ${sessionRemainingMs<=SESSION_WARNING_MS?'warning':''}`} role="status" aria-live="polite"><span>Session expires in <strong>{sessionCountdown}</strong>{sessionRemainingMs<=SESSION_WARNING_MS?' · Extend now to avoid interruption.':''}</span><button type="button" className="btn-secondary" onClick={extendSession} disabled={extendingSession}>{extendingSession?'Extending…':'Extend session by 30 minutes'}</button></div>
      {registryError&&<div className="error-banner" role="alert">{registryError}</div>}
      {activeMenu === 'overview' && <Overview user={user} devices={filteredDevices} allDevices={displayedDevices} userId={authUserId} fleetTariff={fleetTariff} onFleetTariffChange={updateFleetTariff} imeiFilter={imeiFilter} metricPreferences={overviewMetricPreferences} onMetricChange={updateOverviewMetric} onRefresh={refresh} refreshing={refreshing} lastRefresh={lastRefresh} powerFactorTargets={powerFactorTargets} onPowerFactorTargetChange={updatePowerFactorTarget} watchdogPeriods={watchdogPeriodsByDevice} onWatchdogPeriodChange={updateWatchdogPeriod} alarms={notificationAlarms} widgets={overviewWidgets} onWidgetToggle={updateOverviewWidget} onSelect={value=>{if(typeof value==='string')openMenu(value);else selectDevice(value);}} />}
      {activeMenu === 'notifications' && <LegalSettings/>}
      {activeMenu === 'solutions' && <SolutionsPage onOpenLoggers={() => openMenu('devices')} onApplyTheme={setTheme}/>}
      {activeMenu === 'sites' && <SitesMapPage devices={displayedDevices} accountId={authUserId}/>}
      {activeMenu === 'alarms' && <AlarmHistoryPage events={alarmEvents} onAcknowledge={acknowledgeAlarm}/>}
      {activeMenu === 'reports' && <ReportsPage devices={displayedDevices} alarms={notificationAlarms}/>}
      {activeMenu === 'commands' && <DeviceCommandDraftPage devices={displayedDevices} accountId={authUserId}/>} 
      {activeMenu === 'devices' && (selectedDevice ? <>
        <DeviceOverview device={selectedDevice} onBack={() => {setSelectedDeviceId(null);setSelectedDeviceTab('overview');}} />
        <SolutionThemeRecommendation solution={selectedDevice.solution} theme={theme} onApply={setTheme}/>
        <LoggerTabs activeTab={selectedDeviceTab} onChange={setSelectedDeviceTab}/>
        {selectedDeviceTab === 'overview' && <>
          <section className="info-card logger-summary-card"><div className="section-heading"><div><span className="eyebrow">DEVICE SUMMARY</span><h2 className="card-title">At a glance</h2></div><span className={`device-status ${selectedDevice.status.toLowerCase()}`}>{selectedDevice.status}</span></div><div className="logger-summary-grid">{[['Logger ID',selectedDevice.id],['Last report',selectedDevice.lastUpdated],['Solution',selectedDevice.solution],['Vendor',selectedDevice.vendor]].map(([key,value])=><div className="logger-summary-item" key={key}><span>{key}</span><strong>{label(value)}</strong></div>)}</div></section>
          <LoggerMetricsPanel device={selectedDevice} fields={selectedNumericFields} selectedMetrics={selectedOverviewMetrics} onMetricChange={updateOverviewMetric}/>
          <DeviceWatchdogTable id={`watchdog-panel-${selectedDevice.id}`} devices={[selectedDevice]} periods={watchdogPeriodsByDevice} onPeriodChange={updateWatchdogPeriod}/>
          <PowerFactorMaintenance id={`logger-${selectedDevice.id}-power-factor`} devices={[selectedDevice]} targets={powerFactorTargets} onTargetChange={updatePowerFactorTarget}/>
          <TriggeredAlarmSummary id={`logger-${selectedDevice.id}-overview-alarms`} alarms={getTriggeredAlarms([selectedDevice], { [selectedDevice.id]: activeAlarmRules }, now, { [selectedDevice.id]: powerFactorTarget }, watchdogPeriodsByDevice)} onOpenAlarms={alarm=>alarm?openAlarm(alarm):setSelectedDeviceTab('alarms')}/>
          <section className="info-card"><div className="section-heading"><div><h2 className="card-title">Logger report</h2><p className="card-subtitle">Latest snapshot for {selectedDevice.name}; billing is shown after a period is calculated.</p></div><button className="btn-primary" disabled={!selectedSnapshot} onClick={()=>downloadCsv([selectedSnapshot],`logger-${selectedDevice.id}-${new Date().toISOString().slice(0,10)}.csv`)}>Download snapshot</button></div><div className="logger-summary-grid">{[['IMEI',selectedDevice.id],['Energy',`${number(rowHasField(selectedDevice.raw,'KWH'))} kWh`],['Billing',billingSnapshot&&Number.isFinite(billingSnapshot.usage)?`₹${(billingSnapshot.usage*unitRate).toFixed(2)}`:'—'],['Last report',selectedDevice.lastUpdated]].map(([key,value])=><div className="logger-summary-item" key={key}><span>{key}</span><strong>{value}</strong></div>)}</div></section>
        </>}
        {(selectedDeviceTab === 'data' || selectedDeviceTab === 'graph') && <HistoryPage key={selectedDevice.id} devices={displayedDevices} userId={authUserId} imeiFilter={imeiFilter} fixedDeviceId={selectedDevice.id} graphOnly={selectedDeviceTab === 'graph'}/>}
        {selectedDeviceTab === 'derived' && <DerivedColumns
          key={selectedDevice.id}
          device={selectedDevice}
          devices={displayedDevices}
          userId={authUserId}
          formulas={derivedColumnsByDevice[selectedDevice.id] || []}
          onAddFormula={formula => updateDerivedColumns(selectedDevice.id, current => [...current, formula])}
          onRemoveFormula={formulaId => updateDerivedColumns(selectedDevice.id, current => current.filter(formula => formula.id !== formulaId))}
        />}
        {selectedDeviceTab === 'alarms' && <Alarms devices={[selectedDevice]} fields={selectedNumericFields} rules={activeAlarmRules} setRules={setAndSaveAlarmRules} now={now} pfTarget={powerFactorTarget} watchdogPeriods={watchdogPeriodsByDevice}/>
        }
        {selectedDeviceTab === 'energy' && <EnergyBillingPanel
            key={`${selectedDevice.id}-billing`}
            device={selectedDevice}
            devices={displayedDevices}
            userId={authUserId}
            unitRate={unitRate}
            onRateChange={value=>setUnitRatesByDevice(current=>{const updated={...current,[selectedDevice.id]:value};localStorage.setItem('scada-unit-rate',JSON.stringify(updated));return updated;})}
            onBillingCalculated={value=>setBillingSnapshotsByDevice(current=>({...current,[selectedDevice.id]:value}))}
          />}
      </> : <DeviceList devices={filteredDevices} loading={(refreshing||registryLoading) && !filteredDevices.length} error={telemetryError} refresh={refresh} imeiFilter={imeiFilter} onRowClick={selectDevice} onAdd={()=>{setLoggerError('');setLoggerToRenew(null);setShowAddLogger(true);}} onRenew={device=>{setLoggerError('');setLoggerToRenew(device);setShowAddLogger(true);}} />)}
      {showAddLogger&&<AddDataLoggerModal existingLogger={loggerToRenew} onClose={()=>{setShowAddLogger(false);setLoggerToRenew(null);}} onCreate={createLogger} saving={savingLogger} error={loggerError}/>}
      {activeMenu === 'notifications' && <><section className="info-card branding-settings-card"><span className="eyebrow">WHITE-LABEL BRANDING</span><h2 className="card-title">Make this workspace yours</h2><p className="card-subtitle">Add your logo and tagline to the sign-in screen and sidebar. Branding is saved in this browser.</p>{brandingNotice&&<div className="notice-banner" role="status">{brandingNotice}</div>}<form className="branding-form" onSubmit={event=>{event.preventDefault();if(brandLogo)localStorage.setItem('scada-brand-logo',brandLogo);else localStorage.removeItem('scada-brand-logo');const cleanTagline=brandTagline.trim().slice(0,120);setBrandTagline(cleanTagline);if(cleanTagline)localStorage.setItem('scada-brand-tagline',cleanTagline);else localStorage.removeItem('scada-brand-tagline');setBrandingNotice('Branding saved in this browser.');}}><label>Tagline<input type="text" maxLength={120} placeholder="e.g. Smarter energy for every site" value={brandTagline} onChange={event=>setBrandTagline(event.target.value)}/></label><label>Logo image<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={event=>{const file=event.target.files?.[0];if(!file)return;if(!file.type.startsWith('image/')){setBrandingNotice('Choose a supported image file.');return;}if(file.size>1024*1024){setBrandingNotice('Logo must be 1 MB or smaller.');event.target.value='';return;}const reader=new FileReader();reader.onload=()=>{setBrandLogo(String(reader.result||''));setBrandingNotice('Logo ready to save.');};reader.onerror=()=>setBrandingNotice('Could not read this image. Try another file.');reader.readAsDataURL(file);}}/></label><div className="branding-preview"><span className="eyebrow">PREVIEW</span><div className="branding-preview-brand"><BrandMark logo={brandLogo}/><div><strong>IOT SCADA</strong><small>{brandTagline.trim()||'Your tagline will appear here'}</small></div></div></div><div className="branding-actions"><button className="btn-primary" type="submit">Save branding</button><button className="btn-secondary" type="button" onClick={()=>{setBrandLogo('');setBrandTagline('');localStorage.removeItem('scada-brand-logo');localStorage.removeItem('scada-brand-tagline');setBrandingNotice('Default branding restored.');}}>Restore default</button></div></form></section><section className="info-card appearance-card"><span className="eyebrow">SOLUTION-READY WORKSPACE</span><h2 className="card-title">Choose a dashboard theme</h2><p className="card-subtitle">Choose a solution palette and switch the whole workspace between light and dark. Your palette and brightness preference are saved on this device.</p><ThemePicker theme={theme} onChange={setTheme} mode={themeMode} onToggleMode={()=>setThemeMode(current=>current==='dark'?'light':'dark')}/></section><section className="info-card"><span className="eyebrow">ACCOUNT SETTINGS</span><h2 className="card-title">Notification preferences</h2><p className="card-subtitle">Configure account-wide recipients. Logger-specific alarms and thresholds are managed inside each logger workspace.</p>{notice&&<div className="notice-banner">{notice}</div>}<form className="notification-form" onSubmit={async e=>{e.preventDefault();localStorage.setItem('scada-notifications',JSON.stringify(notification));try{await request('/api/notifications/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(notification)});setNotice('Recipients saved on the notification service.');}catch(err){setNotice(`Saved in this browser; server setup unavailable: ${err.message}`);}}}><label>Email recipient<input type="email" placeholder="ops@example.com" value={notification.email} onChange={e=>setNotification(v=>({...v,email:e.target.value}))}/></label><label>LINE recipient ID<input type="text" placeholder="LINE user or group ID" value={notification.lineUserId} onChange={e=>setNotification(v=>({...v,lineUserId:e.target.value}))}/></label><div className="notification-actions"><button className="btn-primary" type="submit">Save recipients</button><button className="btn-secondary" type="button" onClick={async()=>{try{await request('/api/notifications/test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(notification)});setNotice('Test notification accepted by the server.');}catch(err){setNotice(`Notification test unavailable: ${err.message}`);}}}>Send test</button></div></form></section></>}
    </div>
  </main></div>;
}

export default App;
