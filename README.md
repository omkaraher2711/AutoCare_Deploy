# AutoCare | Smart Vehicle Service Management

Smart Vehicle Service & Maintenance Scheduling Portal for **Vehicle Owners**, **Garages**, and **Administrators**, built with Node.js, Express, Bootstrap, and **TiDB** (MySQL-compatible serverless SQL database).

## Features
- **3 Role Portals**: Owner (`/owner/dashboard.html`), Garage (`/garage/dashboard.html`), and Admin (`/admin/dashboard.html`)
- **Vehicle & Booking Management**: Register vehicles, book workshop time slots, track Kanban service stages, and manage garage staff
- **Digital Invoices & UPI QR Payments**: Generate itemized tax invoices, display scannable UPI QR code (`omkaraher2004@oksbi` — Omkar Aher) with pre-filled invoice amounts, submit UTR references, and verify payments in the Admin ledger
- **TiDB Persistence**: Auto-creates all 11 tables (`users`, `vehicles`, `bookings`, `invoices`, `invoice_items`, `garage_staff`, `reminders`, `feedback`, `service_history`, `portal_state`, `sessions`) on startup over TLS

## TiDB Database Setup
1. Create a free Serverless cluster at [TiDB Cloud](https://tidbcloud.com/).
2. Open **Connect** in your cluster and copy your connection details (`TIDB_HOST`, `TIDB_PORT=4000`, `TIDB_USER`, `TIDB_PASSWORD`), or your `mysql://...` connection string as `TIDB_URL`.
3. Set those environment variables locally (in `.env`) or in Render -> **Environment** (see `.env.example`).
4. On startup, the server automatically initializes the schema and seeds the default Admin (`pravinwandekar9@gmail.com`) and Garage (`omkaraher2004@gmail.com`) accounts.

## Local Development
```bash
npm install
npm run dev
```
The server starts on `http://localhost:3000`.

## Deploy to Render
This repository includes `render.yaml` for Render Web Service deployment:
1. Push this repository to GitHub.
2. In Render, click **New +** -> **Blueprint** (or **Web Service**) and connect your GitHub repository.
3. Enter your TiDB Cloud values when prompted (`TIDB_HOST`, `TIDB_USER`, `TIDB_PASSWORD`, `TIDB_DATABASE`, `TIDB_PORT=4000`, `TIDB_SSL=true`).
4. Render automatically uses:
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/healthz`
