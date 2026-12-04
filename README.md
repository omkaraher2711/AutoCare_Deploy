# AutoCare | Smart Vehicle Service Management

Smart Vehicle Service & Maintenance Scheduling Portal for **Vehicle Owners**, **Garages**, and **Administrators**, built with a Node.js/Express backend and HTML/Bootstrap frontend.

## Features
- **3 Role Portals**: Owner (`/owner/dashboard.html`), Garage (`/garage/dashboard.html`), and Admin (`/admin/dashboard.html`)
- **Vehicle & Booking Management**: Register vehicles, book workshop time slots, track Kanban service stages, and manage garage staff
- **Digital Invoices & UPI QR Payments**: Generate itemized tax invoices, display scannable UPI QR code (`omkaraher2004@oksbi` — Omkar Aher) with pre-filled invoice amounts, submit UTR references, and verify payments in the Admin ledger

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
3. Render automatically uses:
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/healthz`
4. Optional environment variables (see `.env.example`): `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `AUTOCARE_ALLOWED_ORIGINS`.
