# ExamNova Frontend

React 19 + Vite single-page app for ExamNova. See the project
[root README](../README.md) for the full system overview.

## Develop

```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # production build into dist/
npm run lint
```

## Configuration

The API base URL defaults to `http://127.0.0.1:8000`. Override it by
creating a `.env` file in this folder:

```text
VITE_API_URL=http://127.0.0.1:8000
```

## Layout

- `src/App.jsx` — app shell (auth gate, admin/student layouts, page switching)
- `src/api.js` — API client; `src/auth.js` — login/session helpers; `src/config.js` — base URL
- `src/components/` — shared `DataTable`/`StatCard` and the SVG icon set
- `src/pages/admin/` and `src/pages/student/` — page modules
- `src/lib/utils.js` — formatting, ID/name helpers, QR download/print helpers
