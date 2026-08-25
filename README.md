# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

## Showroom kiosk setup

The Trial Room can be deployed as a two-device showroom setup: a tablet where
the customer captures their photo and generates a try-on, paired with a big
TV that mirrors the result for others in the store (via the app's built-in
`/display` page and the `/api/display/:code` endpoints in `server/index.js`).

Deployment scripts and setup instructions for both devices live in `kiosk/`:

- [`kiosk/tablet-windows/`](kiosk/tablet-windows/README.md) — turns a Windows
  tablet/mini-PC into the customer-facing kiosk (fullscreen Edge, auto-launch
  on boot, auto-restart if the browser closes).
- [`kiosk/tv-android/`](kiosk/tv-android/README.md) — turns an Android TV box
  or Fire TV Stick into the showroom display using Fully Kiosk Browser, plus
  a script for remotely reconfiguring/restarting deployed TVs.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
