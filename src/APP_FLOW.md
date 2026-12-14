# Frontend Code Flow

This document describes the React application in [`App.js`](App.js), including its view routing, data ownership, refresh loop, per-logger watchdog, alarm navigation, graph gestures, and persistence boundaries.

## Application Flow

```mermaid
flowchart TD
    A[App mounts] --> B{Authenticated user?}
    B -- No --> C[Sign-in form]
    C --> D[POST /api/login]
    D -- success --> E[Store token and user ID in memory]
    D -- failure --> C
    B -- Yes --> F[GET /api/devices]
    E --> F
    F --> G[Build owned logger registry]
    G --> H[GET /api/telemetry]
    H --> I[Keep telemetry for owned logger IDs]
    I --> J[Apply per-logger watchdog period]
    J --> K[Overview, logger list, or selected logger]
    H --> L[Refresh every 5 seconds while visible]
    L --> H
    K --> M[Evaluate fault, watchdog, PF, and custom alarms]
    M --> N[Overview alarm widget and header notification bell]
    N --> O[Open matching logger and destination feature]
    K --> P[Logger Graph or Logged Data]
    P --> Q[GET /api/telemetry/history]
    Q --> R[Filter owner and date range]
    R --> S[Chart, records table, or CSV]
    K --> T[Fleet energy & billing]
    T --> U[Bounded parallel history requests]
    U --> V[Calculate valid cumulative kWh deltas]
    V --> W[Apply fleet tariff and export]
```

## Main Components

- `App` owns authentication, account/device registry, selected page, selected logger, global filters, refresh state, alarms, per-logger settings, and theme state.
- `Sidebar` changes the main page. Selecting a logger sets the logger workspace and begins on its Overview tab.
- `AppHeader` provides global identity filtering, sync time, theme selection, alarms, help, account settings, and sign-out. Alarm rows call `openAlarm` with both logger ID and feature destination.
- `Overview` composes independently selectable dashboard widgets. Visibility is stored under `scada-overview-widgets` in browser local storage.
- `DeviceList` filters, sorts, and paginates owned loggers. Selecting a row opens that logger workspace.
- `HistoryPage` loads one logger's saved telemetry and keeps its graph/table tab changes in one component instance so tab switching does not issue another request.
- `TrendChart` renders telemetry series and owns X-axis, chart type, overlays, range, zoom, hover, pointer, and fullscreen interactions.
- `Alarms` edits a selected logger's limits and priorities. `getTriggeredAlarms` is the shared evaluator used by the logger view, fleet overview, and header notification menu.
- `DeviceWatchdogTable` exposes a per-logger threshold in whole minutes. The same threshold determines the displayed status and watchdog alarm.
- `FleetBillingPanel` uses up to four concurrent history requests at once, checks ownership, excludes counter resets/insufficient readings, and applies the fleet tariff.
- `DerivedColumns` evaluates validated formulas in the browser against saved logger history.

## Authentication and Data Ownership

1. `request` constructs the configured API URL, attaches the bearer token when present, sends the common account-ID query spellings, and returns parsed JSON or a descriptive error.
2. `handleLogin` accepts the login response, derives the user ID through `getLoginUserId`, and stores authentication state in memory.
3. The registry effect loads `/api/devices`. `belongsToUser` only accepts rows whose owner ID matches the signed-in user; rows with missing or conflicting ownership are not exposed.
4. The telemetry refresh accepts records only for registered IDs and rejects records with a conflicting owner. This is a UI safeguard, not a replacement for authorization in Node-RED.
5. `createLogger` requests a server-priced Cashfree order, opens hosted checkout, asks Node-RED to verify payment status directly with Cashfree, then verifies the logger appears in the authenticated device list before closing the dialog. The server stores the selected validity date with the logger.

The backend must independently authenticate the request and enforce single ownership in its database. Client-supplied user IDs are never sufficient authorization.

## Watchdog and Alarm Rules

- `watchdogMinutes(deviceId, periods)` returns the saved per-device period if it is between 1 and 1440 minutes; otherwise it returns the 1-minute default.
- A known telemetry timestamp older than the selected period marks the logger `Offline`. A logger with no timestamp remains `Awaiting`/unknown rather than being declared offline without evidence.
- Fault state, watchdog expiry, PF below its configured target, and enabled low/high numeric limits are evaluated by `getTriggeredAlarms`.
- Each generated alarm has a `feature`: watchdog alarms target the watchdog row, PF alarms target the PF card, and device/custom limit alarms target Alarms & energy.
- Clicking a notification selects the logger, changes to the target tab, closes the popover, and scrolls to that feature anchor.
- Notification delivery outside the browser still requires authenticated server-side dispatch; these client-side alarms alone do not send email or push messages.

Watchdog periods are stored under `scada-watchdog-periods`; alarm rules use `scada-alarm-rules`; PF targets use `scada-pf-targets`.

## Graph Interaction

- `HistoryPage` chooses the logger and date range, loads `/api/telemetry/history`, filters returned records against registered logger IDs and account ownership, then creates chart points and table columns.
- `TrendChart` supports line, area, step, scatter, and bar rendering; timestamp, record number, or numeric X axes; metric overlays; 1h/6h/24h/7d/all presets; CSV export; and fullscreen.
- Wheel zoom is anchored at the pointer. Touch input is captured only on the plot: one pointer pans horizontally, two pointers pinch-zoom around their midpoint. Outside the plot, normal page scrolling remains available.
- Hover selects the nearest timestamp/record and renders a crosshair and exact values. Zoom and range state remain local to the chart instance.

## Browser Persistence

| Setting | Storage key | Scope |
| --- | --- | --- |
| Theme | `scada-theme` | This browser |
| Overview metric selections | `scada-overview-metrics` | This browser, per logger |
| Overview widget visibility | `scada-overview-widgets` | This browser |
| Alarm rules | `scada-alarm-rules` | This browser, per logger |
| Watchdog periods | `scada-watchdog-periods` | This browser, per logger |
| PF targets | `scada-pf-targets` | This browser, per logger |
| Tariffs | `scada-unit-rate` | This browser, global and per logger |
| Derived formulas | `scada-derived-columns` | This browser, per logger |
| Notification recipients | `scada-notifications` | This browser, with optional server settings API |

## Build and Runtime

The development and production build commands are defined in the root `package.json`. The Dockerfile compiles with Node.js and serves the generated `build/` directory through Nginx. Rebuild/redeploy the image for source changes to appear in the production-served bundle.
