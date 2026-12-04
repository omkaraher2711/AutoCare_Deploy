import express, { Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BookingRecord,
  DataStore,
  EnrichedVehicle,
  PublicUser,
  Role,
  createDataStore,
  createMemoryStore,
  todayDate,
  toPublicUser,
} from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const FRONTEND_DIR = [
  path.join(__dirname, 'frontend'),
  path.resolve(__dirname, '..', 'frontend'),
  path.resolve(process.cwd(), 'frontend'),
].find((dir) => fs.existsSync(path.join(dir, 'index.html'))) || path.resolve(__dirname, '..', 'frontend');

const COOKIE_NAME = 'autocare_sid';
let store: DataStore = createMemoryStore();
let dbFallbackReason: string | null = null;
let storeInitPromise: Promise<void> = Promise.resolve();

interface AuthedRequest extends Request {
  sessionId?: string;
  sessionUser?: PublicUser;
  sessionCsrf?: string | null;
}

type AsyncRoute = (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: AsyncRoute) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c] || c));
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function normalizeVehicleRow(v: EnrichedVehicle) {
  const imageIcon =
    v.vehicle_type === 'Sedan'
      ? 'fa-car'
      : v.fuel_type === 'Electric'
      ? 'fa-bolt'
      : 'fa-car-side';
  return {
    id: String(v.id),
    ownerId: String(v.owner_id),
    ownerEmail: v.owner_email || '',
    ownerName: v.owner_name || '',
    name: v.nickname,
    regNumber: v.reg_number,
    brand: v.make,
    model: v.model,
    year: v.year,
    fuel: v.fuel_type,
    type: v.vehicle_type,
    mileage: v.mileage,
    insuranceExpiry: v.insurance_expiry || '',
    lastServiceDate: v.last_service_date || '',
    nextServiceDate: v.next_service_date || '',
    serviceStatus: 'Active',
    statusColor: 'success',
    imageIcon,
  };
}

async function getSessionUser(req: AuthedRequest): Promise<PublicUser | null> {
  if (req.sessionUser) return req.sessionUser;
  const sid = req.cookies?.[COOKIE_NAME];
  if (!sid || typeof sid !== 'string') return null;
  const session = await store.getSession(sid);
  if (!session) return null;
  req.sessionId = sid;
  req.sessionUser = session.user;
  req.sessionCsrf = session.csrfToken;
  return session.user;
}

async function createSession(req: Request, res: Response, user: PublicUser): Promise<string> {
  const sid = crypto.randomBytes(24).toString('hex');
  await store.saveSession(sid, user, null);
  const isHttps = Boolean(req.secure || req.get('x-forwarded-proto') === 'https');
  res.cookie(COOKIE_NAME, sid, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    ...(isHttps ? { partitioned: true } : {}),
  } as express.CookieOptions);
  return sid;
}

function requireUser(req: AuthedRequest, res: Response, next: NextFunction): void {
  getSessionUser(req)
    .then((u) => {
      if (!u || !u.id || !u.role) {
        res.status(401).json({ success: false, error: 'Please sign in again.' });
        return;
      }
      next();
    })
    .catch(next);
}

async function getGarageIdForUser(u: PublicUser): Promise<number> {
  const role = String(u.role).toLowerCase();
  if (role === 'garage') return Number(u.id);
  if (role === 'garage_staff') {
    return store.findGarageIdForStaffEmail(u.email.toLowerCase());
  }
  return 0;
}

function getAllowedOrigins(): string[] {
  return (process.env.AUTOCARE_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function isSameOriginOrAllowed(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (getAllowedOrigins().includes(origin)) return true;
  const forwardedHost = req.get('x-forwarded-host') || req.get('host');
  if (!forwardedHost) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === forwardedHost.split(',')[0].trim().toLowerCase();
  } catch {
    return false;
  }
}

// --- Express App ---
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

// Health check for Render & container monitors
app.get('/healthz', asyncHandler(async (_req: Request, res: Response) => {
  const ok = await store.ping();
  if (!ok) {
    res.status(503).json({ status: 'error', database: store.mode });
    return;
  }
  res.status(200).json({
    status: 'ok',
    database: store.mode,
    ...(dbFallbackReason ? { warning: dbFallbackReason } : {}),
  });
}));

// Ensure API routes wait for initial DB connection before querying
app.use('/backend', async (_req: Request, _res: Response, next: NextFunction) => {
  await storeInitPromise;
  next();
});

// CORS & Origin verification
app.use((req, res, next) => {
  const origin = req.headers.origin || '';
  const allowed = getAllowedOrigins();
  if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token');
  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !isSameOriginOrAllowed(req)) {
    res.status(403).json({ success: false, error: 'Cross-origin request blocked.' });
    return;
  }
  next();
});

// ============================================================
// API ROUTES (/backend/api/*.php)
// ============================================================

// 1. Auth (/backend/api/auth.php)
app.all('/backend/api/auth.php', asyncHandler(async (req: AuthedRequest, res: Response) => {
  const action = String(req.query.action || '');
  const data = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

  if (action === 'register') {
    const name = String(data.name || '').trim();
    const email = String(data.email || '').trim().toLowerCase();
    const password = String(data.password || '');
    const role: Role = 'owner';
    const phone = String(data.phone || '').trim();
    const city = String(data.city || '').trim();
    const garageName = String(data.garageName || '').trim();

    if (!name || !isValidEmail(email) || password.length < 6) {
      res.status(400).json({
        success: false,
        error: 'Enter a valid name/email and a password with at least 6 characters.',
      });
      return;
    }

    if (email === 'pravinwandekar9@gmail.com' || email === 'omkaraher2004@gmail.com') {
      res.status(409).json({
        success: false,
        error: 'This email is reserved for the fixed portal account. Please sign in.',
      });
      return;
    }

    const existing = await store.findUserByEmail(email);
    if (existing) {
      res.status(409).json({
        success: false,
        error: 'An account with this email already exists. Please sign in.',
      });
      return;
    }

    const newUser = await store.createUser({
      name,
      email,
      passwordHash: bcrypt.hashSync(password, 10),
      role,
      phone,
      city,
      garage_name: garageName,
    });

    const pub = toPublicUser(newUser);
    await store.syncUserToPortalState(pub);
    await createSession(req, res, pub);
    res.json({ success: true, user: pub });
    return;
  }

  if (action === 'login') {
    const email = String(data.email || '').trim().toLowerCase();
    const password = String(data.password || '');
    const requestedRole = String(data.requestedRole || '').trim();

    if (requestedRole !== '' && !['owner', 'garage', 'admin'].includes(requestedRole)) {
      res.status(400).json({ success: false, error: 'Invalid portal role selected.' });
      return;
    }

    const found = await store.findUserByEmail(email);
    if (!found || !bcrypt.compareSync(password, found.passwordHash)) {
      res.status(401).json({ success: false, error: 'Email or password is incorrect.' });
      return;
    }

    if (requestedRole !== '' && found.role !== requestedRole) {
      res.status(403).json({
        success: false,
        error: `This account is registered as ${found.role}. Select the matching portal role to sign in.`,
      });
      return;
    }

    const pub = toPublicUser(found);
    await store.syncUserToPortalState(pub);
    await createSession(req, res, pub);
    res.json({ success: true, user: pub });
    return;
  }

  res.status(400).json({ success: false, error: 'Unknown action. Use ?action=register or ?action=login.' });
}));

// 2. Logout (/backend/api/logout.php)
app.all('/backend/api/logout.php', asyncHandler(async (req: AuthedRequest, res: Response) => {
  const sid = req.cookies?.[COOKIE_NAME];
  if (sid && typeof sid === 'string') {
    await store.deleteSession(sid);
  }
  const isHttps = Boolean(req.secure || req.get('x-forwarded-proto') === 'https');
  res.clearCookie(COOKIE_NAME, {
    path: '/',
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
  });
  res.json({ success: true });
}));

// 3. Portal Data (/backend/api/portal_data.php)
app.all('/backend/api/portal_data.php', asyncHandler(async (req: AuthedRequest, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    res.status(401).json({ success: false, error: 'Please sign in to use the portal.' });
    return;
  }

  if (req.method === 'GET' || req.query.action === 'load') {
    const data = await store.getPortalState();
    res.json({ success: true, state: data.state, updated_at: data.updated_at });
    return;
  }

  if (req.method === 'POST' || req.method === 'PUT') {
    const incoming = req.body?.state;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      res.status(400).json({ success: false, error: 'A valid state object is required.' });
      return;
    }
    const clean = { ...(incoming as Record<string, unknown>) };
    delete clean.currentUser;
    delete clean.currentGarageId;
    await store.savePortalState(clean);
    res.json({ success: true, message: 'Portal data saved.' });
    return;
  }

  res.status(405).json({ success: false, error: 'Unsupported request method.' });
}));

// 4. Vehicles (/backend/api/vehicles.php)
app.all('/backend/api/vehicles.php', requireUser, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const user = req.sessionUser!;
  const role = user.role.toLowerCase();
  const userId = Number(user.id);

  if (req.method === 'GET') {
    const id = req.query.id ? Number(req.query.id) : 0;
    if (!['owner', 'admin', 'garage', 'garage_staff'].includes(role)) {
      res.status(403).json({ success: false, error: 'You are not allowed to view vehicles.' });
      return;
    }
    const list = await store.listVehicles({
      ownerId: role === 'owner' ? userId : undefined,
      id: id > 0 ? id : undefined,
    });
    res.json({ success: true, vehicles: list.map(normalizeVehicleRow) });
    return;
  }

  if (req.method === 'POST') {
    if (role !== 'owner') {
      res.status(403).json({ success: false, error: 'Only a car owner can register a vehicle.' });
      return;
    }
    const data = req.body && typeof req.body === 'object' ? req.body : null;
    if (!data) {
      res.status(400).json({ success: false, error: 'Invalid request data.' });
      return;
    }
    const nickname = String(data.name || '').trim();
    const make = String(data.brand || '').trim();
    const model = String(data.model || '').trim();
    const year = Number(data.year || 0);
    const regNumber = String(data.regNumber || '').trim().toUpperCase();
    const fuel = String(data.fuel || '').trim();
    const type = String(data.type || '').trim();
    const mileage = Math.max(0, Number(data.mileage || 0) || 0);
    const insurance = String(data.insuranceExpiry || '').trim() || null;
    const lastService = String(data.lastServiceDate || '').trim() || null;
    const nextService = String(data.nextServiceDate || '').trim() || null;
    const maxYear = new Date().getFullYear() + 1;

    if (!nickname || !make || !model || year < 1900 || year > maxYear || !regNumber || !fuel || !type) {
      res.status(400).json({
        success: false,
        error: 'Please fill all required vehicle fields with valid values.',
      });
      return;
    }

    const dup = await store.findVehicleByRegNumber(regNumber);
    if (dup) {
      res.status(409).json({
        success: false,
        error: 'This registration number is already registered.',
      });
      return;
    }

    const saved = await store.createVehicle({
      owner_id: userId,
      nickname,
      make,
      model,
      year,
      reg_number: regNumber,
      fuel_type: fuel,
      vehicle_type: type,
      mileage,
      insurance_expiry: insurance,
      last_service_date: lastService,
      next_service_date: nextService,
      service_interval_days: 180,
    });
    res.status(201).json({ success: true, vehicle: normalizeVehicleRow(saved) });
    return;
  }

  if (req.method === 'DELETE') {
    const id = Number(req.query.id || 0);
    if (id < 1) {
      res.status(400).json({ success: false, error: 'A valid vehicle ID is required.' });
      return;
    }
    if (!['owner', 'admin', 'garage', 'garage_staff'].includes(role)) {
      res.status(403).json({ success: false, error: 'Not authorized to delete vehicles.' });
      return;
    }
    const deleted = await store.deleteVehicle(id, role === 'owner' ? userId : undefined);
    if (!deleted) {
      res.status(404).json({ success: false, error: 'Vehicle not found or access denied.' });
      return;
    }
    res.json({ success: true });
    return;
  }

  res.status(405).json({ success: false, error: 'Method not allowed.' });
}));

// 5. Bookings (/backend/api/bookings.php)
app.all('/backend/api/bookings.php', requireUser, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const user = req.sessionUser!;
  const role = user.role.toLowerCase();
  const userId = Number(user.id);

  if (req.method === 'GET') {
    let filter: { ownerId?: number; garageId?: number } = {};
    if (role === 'owner') {
      filter = { ownerId: userId };
    } else if (role === 'garage' || role === 'garage_staff') {
      filter = { garageId: await getGarageIdForUser(user) };
    } else if (role !== 'admin') {
      res.status(403).json({ success: false, error: 'Not authorized' });
      return;
    }
    const enriched = await store.listBookings(filter);
    res.json({ success: true, bookings: enriched });
    return;
  }

  if (req.method === 'POST') {
    if (role !== 'owner') {
      res.status(403).json({ success: false, error: 'You do not have permission for this action.' });
      return;
    }
    const d = req.body && typeof req.body === 'object' ? req.body : {};
    const vehicleId = Number(d.vehicle_id || 0);
    const garageId = Number(d.garage_id || 0);
    const rawDt = String(d.slot_datetime || '').trim();
    const notes = String(d.notes || '').trim();
    const serviceId = d.service_id != null && d.service_id !== '' ? Number(d.service_id) : null;
    const serviceName = String(d.service_name || '').trim() || 'General Service';

    const parsedDate = new Date(rawDt.includes('T') ? rawDt : rawDt.replace(' ', 'T'));
    if (vehicleId < 1 || garageId < 1 || Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() < Date.now() - 60000) {
      res.status(400).json({
        success: false,
        error: 'Select a valid vehicle, garage and future service date/time.',
      });
      return;
    }

    const formattedDt = `${parsedDate.getFullYear()}-${String(parsedDate.getMonth() + 1).padStart(2, '0')}-${String(parsedDate.getDate()).padStart(2, '0')} ${String(parsedDate.getHours()).padStart(2, '0')}:${String(parsedDate.getMinutes()).padStart(2, '0')}:00`;

    const ownedVehicle = await store.findVehicleById(vehicleId);
    if (!ownedVehicle || ownedVehicle.owner_id !== userId) {
      res.status(403).json({ success: false, error: 'Selected vehicle does not belong to your account.' });
      return;
    }

    const garageUser = await store.findUserById(garageId);
    if (!garageUser || garageUser.role !== 'garage') {
      res.status(400).json({ success: false, error: 'Selected garage was not found.' });
      return;
    }

    if (await store.hasBookingConflict(garageId, formattedDt)) {
      res.status(409).json({ success: false, error: 'That garage slot is already booked.' });
      return;
    }

    const created = await store.createBooking({
      vehicle_id: vehicleId,
      owner_id: userId,
      garage_id: garageId,
      service_id: serviceId,
      service_name: serviceName,
      slot_datetime: formattedDt,
      status: 'pending',
      workflow_stage: 'Booked',
      completion_email_sent_at: null,
      notes,
    });

    res.status(201).json({
      success: true,
      booking: {
        id: created.id,
        vehicle_id: created.vehicle_id,
        owner_id: created.owner_id,
        garage_id: created.garage_id,
        service_id: created.service_id,
        service_name: created.service_name,
        slot_datetime: created.slot_datetime,
        status: created.status,
        notes: created.notes,
      },
    });
    return;
  }

  if (req.method === 'PUT' || req.method === 'DELETE') {
    const id = Number(req.query.id || 0);
    if (id < 1) {
      res.status(400).json({ success: false, error: 'Invalid booking ID.' });
      return;
    }
    const d = req.body && typeof req.body === 'object' ? req.body : {};
    const status =
      req.method === 'DELETE'
        ? 'cancelled'
        : String(d.status || '')
            .trim()
            .toLowerCase()
            .replace(/\s+/g, '_');

    const validStatuses = ['pending', 'confirmed', 'vehicle_received', 'in_progress', 'completed', 'cancelled'];
    if (!validStatuses.includes(status)) {
      res.status(400).json({ success: false, error: 'Invalid booking status.' });
      return;
    }
    let stage = String(d.workflow_stage || '').trim();

    const booking = await store.findBookingById(id);
    if (!booking) {
      res.status(404).json({ success: false, error: 'Booking not found.' });
      return;
    }

    if (role === 'garage' || role === 'garage_staff') {
      const gid = await getGarageIdForUser(user);
      if (booking.garage_id !== gid) {
        res.status(403).json({ success: false, error: 'Not authorized to update this booking.' });
        return;
      }
    } else if (role === 'owner' && status === 'cancelled') {
      if (booking.owner_id !== userId || !['pending', 'confirmed'].includes(booking.status)) {
        res.status(404).json({ success: false, error: 'Booking not found or no change was made.' });
        return;
      }
      stage = 'Cancelled';
    } else if (role !== 'admin') {
      res.status(403).json({ success: false, error: 'Not authorized to update this booking.' });
      return;
    }

    await store.updateBookingStatus(id, status as BookingRecord['status'], stage, status === 'completed');
    if (status === 'completed') {
      await store.updateVehicleLastServiceDate(booking.vehicle_id, todayDate());
    }

    res.json({ success: true, email_notification: null });
    return;
  }

  res.status(405).json({ success: false, error: 'Method not allowed' });
}));

// 6. Invoices (/backend/api/invoices.php)
app.all('/backend/api/invoices.php', requireUser, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const user = req.sessionUser!;
  const role = user.role.toLowerCase();
  const userId = Number(user.id);

  if (req.method === 'GET') {
    if (!['owner', 'garage', 'garage_staff', 'admin'].includes(role)) {
      res.status(403).json({ success: false, error: 'Not authorized' });
      return;
    }
    let filter: { ownerId?: number; garageId?: number } = {};
    if (role === 'owner') filter = { ownerId: userId };
    else if (role === 'garage' || role === 'garage_staff') filter = { garageId: await getGarageIdForUser(user) };

    const enriched = await store.listInvoices(filter);
    res.json({ success: true, invoices: enriched });
    return;
  }

  if (req.method === 'POST') {
    if (!['garage', 'garage_staff', 'admin'].includes(role)) {
      res.status(403).json({ success: false, error: 'You do not have permission for this action.' });
      return;
    }
    const d = req.body && typeof req.body === 'object' ? req.body : {};
    const bookingId = Number(d.booking_id || 0);
    const amount = Number(d.amount);
    if (bookingId < 1 || !Number.isFinite(amount) || amount <= 0 || amount > 99999999) {
      res.status(400).json({ success: false, error: 'A valid booking and invoice amount are required.' });
      return;
    }

    const gid = await getGarageIdForUser(user);
    const booking = await store.findBookingById(bookingId);
    if (!booking || booking.status !== 'completed' || (role !== 'admin' && booking.garage_id !== gid)) {
      res.status(403).json({
        success: false,
        error: 'Only a completed booking assigned to your garage can be invoiced.',
      });
      return;
    }

    if (await store.hasInvoiceForBooking(bookingId)) {
      res.status(409).json({ success: false, error: 'An invoice already exists for this booking.' });
      return;
    }

    const items = Array.isArray(d.items)
      ? d.items.map((it: Record<string, unknown>) => ({
          description: String(it?.description || '').trim(),
          type: String(it?.type || 'Service').trim(),
          qty: Math.max(1, Number(it?.qty || 1)),
          rate: Math.max(0, Number(it?.rate || 0)),
        }))
      : [];

    const inv = await store.createInvoice({ booking_id: bookingId, amount, items });
    res.status(201).json({
      success: true,
      invoice: {
        id: inv.id,
        booking_id: inv.booking_id,
        amount: inv.amount,
        payment_status: inv.payment_status,
      },
    });
    return;
  }

  if (req.method === 'PUT') {
    const id = Number(req.query.id || 0);
    if (id < 1) {
      res.status(400).json({ success: false, error: 'Invalid invoice ID.' });
      return;
    }
    const inv = await store.findInvoiceById(id);
    if (!inv) {
      res.status(404).json({ success: false, error: 'Invoice not found.' });
      return;
    }
    const booking = await store.findBookingById(inv.booking_id);
    if (!booking) {
      res.status(404).json({ success: false, error: 'Associated booking not found.' });
      return;
    }

    const d = req.body && typeof req.body === 'object' ? req.body : {};
    const action = String(d.action || '');

    if (action === 'submit_utr') {
      if (role !== 'owner' || booking.owner_id !== userId) {
        res.status(403).json({ success: false, error: 'Not authorized to submit payment for this invoice.' });
        return;
      }
      if (inv.payment_status === 'paid') {
        res.status(409).json({ success: false, error: 'Invoice is already paid.' });
        return;
      }
      const utr = String(d.utr || '').trim();
      if (utr.length < 6) {
        res.status(400).json({ success: false, error: 'Enter a valid UTR / transaction reference.' });
        return;
      }
      const method = String(d.payment_method || 'UPI QR').trim();
      await store.submitInvoiceUtr(id, utr, method);
      res.json({
        success: true,
        invoice: {
          id: String(inv.id),
          status: 'Pending Verification',
          paymentReference: utr,
          paymentMethod: method,
        },
      });
      return;
    }

    if (action === 'verify_payment') {
      const gid = await getGarageIdForUser(user);
      if (!['admin', 'garage', 'garage_staff'].includes(role) || (role !== 'admin' && booking.garage_id !== gid)) {
        res.status(403).json({ success: false, error: 'Not authorized to verify this payment.' });
        return;
      }
      const verified = Boolean(d.verified);
      const method = d.payment_method ? String(d.payment_method) : null;
      await store.verifyInvoicePayment(id, verified, method);
      res.json({
        success: true,
        invoice: {
          id: String(inv.id),
          status: verified ? 'Paid' : 'Pending',
          paymentReference: inv.payment_reference,
        },
      });
      return;
    }

    res.status(400).json({ success: false, error: 'Unknown invoice update action.' });
    return;
  }

  res.status(405).json({ success: false, error: 'Method not allowed' });
}));

// 7. Garage Profile (/backend/api/garage_profile.php)
app.all('/backend/api/garage_profile.php', requireUser, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const sessionUser = req.sessionUser!;
  if (sessionUser.role !== 'garage') {
    res.status(403).json({ success: false, error: 'Garage account required.' });
    return;
  }
  const userId = Number(sessionUser.id);
  const record = await store.findUserById(userId);
  if (!record || record.role !== 'garage') {
    res.status(404).json({ success: false, error: 'Garage account was not found.' });
    return;
  }

  if (req.method === 'GET') {
    res.json({
      success: true,
      profile: {
        id: String(record.id),
        name: record.name,
        email: record.email,
        phone: record.phone || '',
        city: record.city || '',
        garageName: record.garage_name || '',
      },
    });
    return;
  }

  if (req.method === 'POST') {
    const d = req.body && typeof req.body === 'object' ? req.body : {};
    const name = String(d.name || '').trim();
    const garageName = String(d.garageName || '').trim();
    const phone = String(d.phone || '').trim();
    const city = String(d.city || '').trim();

    if (!name || !garageName) {
      res.status(400).json({ success: false, error: 'Owner name and workshop name are required.' });
      return;
    }

    await store.updateGarageProfile(userId, { name, garageName, phone, city });
    sessionUser.name = name;
    sessionUser.garageName = garageName;
    sessionUser.phone = phone;
    sessionUser.city = city;
    if (req.sessionId) {
      await store.saveSession(req.sessionId, sessionUser);
    }
    await store.syncUserToPortalState(sessionUser);
    await store.syncGarageToPortalState(userId, { name, garageName, phone, city });

    res.json({
      success: true,
      message: 'Workshop profile saved.',
      profile: {
        id: String(record.id),
        name,
        email: record.email,
        phone,
        city,
        garageName,
      },
    });
    return;
  }

  res.status(405).json({ success: false, error: 'Method not allowed.' });
}));

// 8. Garage Staff (/backend/api/garage_staff.php)
app.all('/backend/api/garage_staff.php', requireUser, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const sessionUser = req.sessionUser!;
  if (sessionUser.role !== 'garage') {
    res.status(403).json({ success: false, error: 'Only the garage account can manage its staff.' });
    return;
  }
  const garageId = Number(sessionUser.id);

  if (req.method === 'GET') {
    const rows = await store.listGarageStaff(garageId);
    res.json({ success: true, staff: rows });
    return;
  }

  const d = req.body && typeof req.body === 'object' ? req.body : {};

  if (req.method === 'POST') {
    const id = Number(d.id || 0);
    const fullName = String(d.full_name || '').trim();
    const email = String(d.email || '').trim().toLowerCase();
    const phone = String(d.phone || '').trim();
    const designation = String(d.designation || '').trim();
    const status = String(d.status || 'Active');

    if (!fullName || !isValidEmail(email) || !phone || !designation) {
      res.status(400).json({
        success: false,
        error: 'Please enter valid name, email, phone and designation.',
      });
      return;
    }
    if (!['Active', 'Inactive'].includes(status)) {
      res.status(400).json({ success: false, error: 'Invalid staff status.' });
      return;
    }

    if (await store.hasDuplicateStaffEmail(garageId, email, id)) {
      res.status(409).json({
        success: false,
        error: 'This email is already used for a staff member in your garage.',
      });
      return;
    }

    if (id > 0) {
      const updated = await store.updateGarageStaff(id, garageId, {
        full_name: fullName,
        email,
        phone,
        designation,
        status: status as 'Active' | 'Inactive',
      });
      if (!updated) {
        res.status(404).json({ success: false, error: 'Staff member not found.' });
        return;
      }
      res.json({ success: true, message: 'Staff details updated.', id });
      return;
    }

    const newId = await store.createGarageStaff({
      garage_id: garageId,
      full_name: fullName,
      email,
      phone,
      designation,
      status: status as 'Active' | 'Inactive',
    });
    res.json({ success: true, message: 'Staff member added.', id: newId });
    return;
  }

  if (req.method === 'DELETE') {
    const id = Number(d.id || 0);
    if (id < 1) {
      res.status(400).json({ success: false, error: 'Invalid staff member.' });
      return;
    }
    const deleted = await store.deleteGarageStaff(id, garageId);
    if (!deleted) {
      res.status(404).json({ success: false, error: 'Staff member not found.' });
      return;
    }
    res.json({ success: true, message: 'Staff member deleted.' });
    return;
  }

  res.status(405).json({ success: false, error: 'Method not allowed.' });
}));

// 9. Analytics (/backend/api/analytics.php)
app.get('/backend/api/analytics.php', requireUser, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const user = req.sessionUser!;
  const role = user.role.toLowerCase() as Role;
  if (!['admin', 'garage', 'garage_staff'].includes(role)) {
    res.status(403).json({ success: false, error: 'Not authorized.' });
    return;
  }
  const garageId = ['garage', 'garage_staff'].includes(role) ? await getGarageIdForUser(user) : 0;
  const analytics = await store.getAnalytics(role, garageId);
  res.json({ success: true, ...analytics });
}));

// 10. Reminders (/backend/api/reminders.php)
app.all('/backend/api/reminders.php', asyncHandler(async (req: AuthedRequest, res: Response) => {
  const action = String(req.query.action || '');
  if (action === 'generate') {
    res.status(403).json({
      success: false,
      error: 'Reminder generation is available only from the server scheduler.',
    });
    return;
  }

  const user = await getSessionUser(req);
  if (!user) {
    res.status(401).json({ success: false, error: 'Please sign in again.' });
    return;
  }
  const role = user.role.toLowerCase();

  if (req.method === 'GET') {
    let ownerId = 0;
    if (role === 'owner') ownerId = Number(user.id);
    else if (role === 'admin') ownerId = Number(req.query.owner_id || 0);
    else {
      res.status(403).json({ success: false, error: 'You do not have permission to view these reminders.' });
      return;
    }

    const list = await store.listReminders(ownerId);
    res.json({ success: true, reminders: list });
    return;
  }

  if (req.method === 'PUT') {
    if (role !== 'owner' && role !== 'admin') {
      res.status(403).json({ success: false, error: 'You do not have permission to update reminders.' });
      return;
    }
    const id = Number(req.query.id || 0);
    if (id < 1) {
      res.status(400).json({ success: false, error: 'Invalid reminder ID.' });
      return;
    }
    const updated = await store.markReminderSent(id, role === 'owner' ? Number(user.id) : undefined);
    if (!updated) {
      res.status(404).json({ success: false, error: 'Reminder not found or not accessible.' });
      return;
    }
    res.json({ success: true });
    return;
  }

  res.status(405).json({ success: false, error: 'Method not allowed' });
}));

// 11. Feedback (/backend/api/feedback.php)
app.all('/backend/api/feedback.php', requireUser, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const user = req.sessionUser!;
  const role = user.role.toLowerCase();

  if (req.method === 'POST') {
    if (role !== 'owner') {
      res.status(403).json({ success: false, error: 'Only vehicle owners can submit feedback.' });
      return;
    }
    const d = req.body && typeof req.body === 'object' ? req.body : {};
    const bookingId = Number(d.booking_id || 0);
    const rating = Number(d.rating || 0);
    const comments = String(d.comments || '').trim();
    if (bookingId < 1 || rating < 1 || rating > 5) {
      res.status(400).json({ success: false, error: 'Select a completed booking and a rating from 1 to 5.' });
      return;
    }
    const ownerId = Number(user.id);
    const b = await store.findBookingById(bookingId);
    if (!b || b.owner_id !== ownerId || b.status !== 'completed') {
      res.status(404).json({ success: false, error: 'Completed booking not found for this account.' });
      return;
    }
    if (await store.hasFeedbackForBooking(bookingId)) {
      res.status(409).json({ success: false, error: 'Feedback has already been submitted or could not be saved.' });
      return;
    }
    const feedbackId = await store.createFeedback({
      booking_id: bookingId,
      owner_id: ownerId,
      garage_id: b.garage_id,
      rating,
      comments,
    });
    res.status(201).json({ success: true, feedback_id: feedbackId });
    return;
  }

  if (req.method === 'GET') {
    if (!['owner', 'garage', 'garage_staff', 'admin'].includes(role)) {
      res.status(403).json({ success: false, error: 'Not authorized.' });
      return;
    }
    let filter: { ownerId?: number; garageId?: number } = {};
    if (role === 'owner') filter = { ownerId: Number(user.id) };
    else if (role !== 'admin') filter = { garageId: await getGarageIdForUser(user) };

    const rows = await store.listFeedback(filter);
    res.json({ success: true, feedback: rows });
    return;
  }

  res.status(405).json({ success: false, error: 'Method not allowed' });
}));

// 12. Maintenance Insights (/backend/api/maintenance_insights.php)
app.get('/backend/api/maintenance_insights.php', requireUser, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const user = req.sessionUser!;
  const role = user.role.toLowerCase();
  if (!['owner', 'admin'].includes(role)) {
    res.status(403).json({ success: false, error: 'Not authorized.' });
    return;
  }
  const list = await store.listVehicles({
    ownerId: role === 'owner' ? Number(user.id) : undefined,
  });

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const insights = list.map((v) => {
    const recommendations: Array<{ priority: string; title: string; detail: string }> = [];
    if (v.next_service_date) {
      const due = new Date(`${v.next_service_date}T00:00:00`);
      const days = Math.round((due.getTime() - today.getTime()) / 86400000);
      if (days < 0) {
        recommendations.push({
          priority: 'high',
          title: 'Service overdue',
          detail: 'The scheduled service date has passed. Book a service inspection.',
        });
      } else if (days <= 30) {
        recommendations.push({
          priority: 'medium',
          title: 'Service approaching',
          detail: `The next service is due in ${days} day(s).`,
        });
      }
    } else if (v.last_service_date) {
      const interval = Math.max(1, v.service_interval_days || 180);
      const calc = new Date(`${v.last_service_date}T00:00:00`);
      calc.setDate(calc.getDate() + interval);
      const cutoff = new Date(today);
      cutoff.setDate(cutoff.getDate() + 30);
      if (calc <= cutoff) {
        recommendations.push({
          priority: 'medium',
          title: 'Plan your next service',
          detail: `Based on the saved service interval, service is due around ${calc.toISOString().slice(0, 10)}.`,
        });
      }
    } else {
      recommendations.push({
        priority: 'low',
        title: 'Add service history',
        detail: 'Add the last service date to calculate a more useful maintenance schedule.',
      });
    }

    if (v.mileage >= 10000) {
      recommendations.push({
        priority: 'medium',
        title: 'Mileage-based inspection',
        detail: `Vehicle mileage is ${v.mileage} km. Ask the garage to inspect tyres, brakes and fluids.`,
      });
    }

    return {
      vehicle_id: v.id,
      vehicle: [v.make, v.model, v.reg_number].filter(Boolean).join(' '),
      recommendations,
      method: 'Rule-based schedule and mileage checks',
    };
  });

  res.json({ success: true, insights });
}));

// 13. Service History (/backend/api/service_history.php)
app.all('/backend/api/service_history.php', requireUser, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const user = req.sessionUser!;
  const role = user.role.toLowerCase();
  if (!['owner', 'garage', 'garage_staff', 'admin'].includes(role)) {
    res.status(403).json({ success: false, error: 'Not authorized.' });
    return;
  }

  if (req.method === 'GET') {
    const vehicleId = Number(req.query.vehicle_id || 0);
    if (vehicleId < 1) {
      res.status(400).json({ success: false, error: 'Valid vehicle_id required.' });
      return;
    }
    if (role === 'owner') {
      const veh = await store.findVehicleById(vehicleId);
      if (!veh || veh.owner_id !== Number(user.id)) {
        res.status(403).json({ success: false, error: 'Not authorized to view this vehicle history.' });
        return;
      }
    }
    const rows = await store.listServiceHistory(vehicleId);
    res.json(rows);
    return;
  }

  if (req.method === 'POST') {
    if (!['garage', 'garage_staff', 'admin'].includes(role)) {
      res.status(403).json({ success: false, error: 'Only workshops or admins can add service history.' });
      return;
    }
    const d = req.body && typeof req.body === 'object' ? req.body : {};
    const vehicleId = Number(d.vehicle_id || 0);
    if (vehicleId < 1) {
      res.status(400).json({ success: false, error: 'Valid vehicle_id required.' });
      return;
    }
    const serviceDate = String(d.service_date || todayDate());
    const description = String(d.description || '');
    const cost = Math.max(0, Number(d.cost || 0) || 0);
    const garageId = d.garage_id != null ? Number(d.garage_id) : null;

    const recordId = await store.createServiceHistory({
      vehicle_id: vehicleId,
      service_date: serviceDate,
      description,
      cost,
      garage_id: garageId,
    });
    await store.updateVehicleLastServiceDate(vehicleId, serviceDate);
    res.json({ success: true, record_id: recordId });
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}));

// 14. Payments Status & UPI UTR API (/backend/api/payments.php)
app.all('/backend/api/payments.php', asyncHandler(async (req: AuthedRequest, res: Response) => {
  const user = await getSessionUser(req);
  if (!user || user.role !== 'owner') {
    res.status(401).json({ error: 'Please sign in with a vehicle-owner account.' });
    return;
  }
  const ownerId = Number(user.id);
  const action = String(req.query.action || '');

  const checkCsrf = () => {
    const provided = String(req.headers['x-csrf-token'] || '');
    const expected = req.sessionCsrf || '';
    return Boolean(expected && provided && expected === provided);
  };

  if (action === 'status') {
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'GET required' });
      return;
    }
    const invoiceId = Number(req.query.invoice_id || 0);
    if (!invoiceId) {
      res.status(400).json({ error: 'Invalid invoice ID' });
      return;
    }
    const inv = await store.findInvoiceForOwner(invoiceId, ownerId);
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    res.json({ status: inv.payment_status || 'pending' });
    return;
  }

  if (action === 'submit_utr') {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'POST required' });
      return;
    }
    if (!checkCsrf()) {
      res.status(403).json({ error: 'Session security check failed. Refresh the page and try again.' });
      return;
    }
    const invoiceId = Number(req.body?.invoice_id || 0);
    const utr = String(req.body?.utr || '').trim();
    if (utr.length < 6) {
      res.status(400).json({ error: 'Please enter a valid UTR / UPI transaction reference.' });
      return;
    }
    const inv = await store.findInvoiceForOwner(invoiceId, ownerId);
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found for this account' });
      return;
    }
    if (inv.payment_status === 'paid') {
      res.json({ status: 'paid' });
      return;
    }
    await store.submitInvoiceUtr(invoiceId, utr, 'UPI QR (omkaraher2004@oksbi)');
    res.json({ status: 'pending_verification', utr });
    return;
  }

  res.status(400).json({ error: 'Unknown payment action' });
}));

// ============================================================
// PAYMENT HTML PAGES (/backend/payment/*.php)
// ============================================================

app.get('/backend/payment/checkout.php', asyncHandler(async (req: AuthedRequest, res: Response) => {
  const user = await getSessionUser(req);
  if (!user || user.role !== 'owner') {
    res.status(401).send(
      '<!doctype html><html><body style="font:16px system-ui;padding:40px"><h2>Please sign in with a vehicle-owner account.</h2><a href="../../frontend/login.html">Go to Login</a></body></html>'
    );
    return;
  }
  const ownerId = Number(user.id);
  const invoiceId = Number(req.query.invoice_id || 0);
  if (!invoiceId || invoiceId < 1) {
    res.status(400).send('Invalid invoice ID.');
    return;
  }

  const inv = await store.findInvoiceForOwner(invoiceId, ownerId);
  if (!inv) {
    res.status(404).send('Invoice not found for this account.');
    return;
  }

  let csrf = req.sessionCsrf;
  if (!csrf && req.sessionId) {
    csrf = crypto.randomBytes(32).toString('hex');
    await store.setSessionCsrf(req.sessionId, csrf);
  }
  const amount = inv.amount.toFixed(2);
  const paid = inv.payment_status === 'paid';
  const upiId = 'omkaraher2004@oksbi';
  const merchantName = 'Omkar Aher';
  const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(merchantName)}&am=${amount}&cu=INR&tn=${encodeURIComponent(`AutoCare Invoice #${inv.id}`)}`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AutoCare UPI QR Payment</title>
<style>
body{font:16px system-ui;background:#f3f6fb;margin:0;color:#172033}
.card{max-width:520px;margin:7vh auto;background:#fff;border-radius:18px;padding:28px;box-shadow:0 12px 40px #14213d14}
h1{margin-top:0;font-size:25px}.muted{color:#657086}.amount{font-size:34px;font-weight:750;color:#155eef;margin:18px 0}
.btn{background:#155eef;color:white;border:0;border-radius:10px;padding:12px 18px;font-size:15px;font-weight:700;width:100%;cursor:pointer;margin-top:10px}
.btn:disabled{opacity:.6;cursor:wait}
.input{width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:15px;margin-top:8px}
.notice{padding:12px;border-radius:10px;background:#eff6ff;margin-top:14px;white-space:pre-wrap}
.back{display:inline-block;margin-top:18px;color:#155eef}
.qr-wrap{margin:20px 0;padding:18px;border:1px solid #dbe4f0;border-radius:14px;text-align:center}
.qr-wrap canvas,.qr-wrap img{display:block;margin:12px auto;max-width:220px}.qr-caption{font-size:13px;color:#657086}
</style>
</head>
<body>
<main class="card">
<h1>Scan &amp; Pay via UPI</h1>
<p class="muted">Invoice #${inv.id} · Booking #${inv.booking_id}</p>
<div class="amount">₹${escapeHtml(amount)}</div>
<p>Scan the UPI QR code below to pay <strong>${escapeHtml(merchantName)}</strong> (<code>${escapeHtml(upiId)}</code>) using Google Pay, PhonePe, Paytm, or BHIM.</p>
${
  paid
    ? '<div class="notice">This invoice is already marked as paid.</div>'
    : `<section class="qr-wrap"><strong>${escapeHtml(merchantName)}</strong><div id="invoice-qr" aria-label="UPI QR code for Omkar Aher"></div><div class="qr-caption">UPI ID: <strong>${escapeHtml(upiId)}</strong> · Scan to pay ₹${escapeHtml(amount)}</div><p style="margin:12px 0 0"><a href="${escapeHtml(upiUri)}" style="color:#155eef;font-weight:600;text-decoration:none">Open in UPI App →</a></p></section>
      <div><label for="utr-input" style="font-weight:600;font-size:14px">Enter UTR / UPI Reference Number</label><input id="utr-input" class="input" type="text" placeholder="e.g. 412345678901" maxlength="40"><button id="submit-utr" class="btn">Submit UTR for Verification</button></div>`
}
<div id="status" class="notice" role="status" aria-live="polite">${
    paid ? 'Payment confirmed.' : 'After paying, submit your UTR number so the workshop/admin can mark your invoice paid.'
  }</div>
<a class="back" href="../../frontend/owner/invoices.html">← Back to owner invoices</a>
</main>
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js" referrerpolicy="no-referrer"></script>
<script>
const invoiceId = ${inv.id};
const csrf = ${JSON.stringify(csrf || '')};
const upiUri = ${JSON.stringify(upiUri)};
const qrTarget = document.getElementById('invoice-qr');
if (qrTarget && window.QRCode) { new QRCode(qrTarget, {text: upiUri, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M}); }
const statusBox = document.getElementById('status');
const submitBtn = document.getElementById('submit-utr');
const utrInput = document.getElementById('utr-input');
if (submitBtn) submitBtn.addEventListener('click', async () => {
  const utr = (utrInput.value || '').trim();
  if (utr.length < 6) { statusBox.textContent = 'Enter a valid UTR / transaction reference (at least 6 characters).'; return; }
  submitBtn.disabled = true; statusBox.textContent = 'Submitting UTR...';
  try {
    const res = await fetch('../api/payments.php?action=submit_utr', {method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({invoice_id:invoiceId, utr})});
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || 'Could not submit UTR');
    statusBox.textContent = 'UTR ' + utr + ' submitted. Invoice #' + invoiceId + ' is now Pending Verification.';
    submitBtn.textContent = 'UTR Submitted';
  } catch (err) { submitBtn.disabled = false; statusBox.textContent = err.message; }
});
</script>
</body>
</html>`);
}));

app.get('/backend/payment/invoices.php', asyncHandler(async (req: AuthedRequest, res: Response) => {
  const user = await getSessionUser(req);
  if (!user || user.role !== 'owner') {
    res.status(401).send(
      '<!doctype html><html><body style="font:16px system-ui;padding:40px"><h2>Please sign in with a vehicle-owner account.</h2><a href="../../frontend/login.html">Go to Login</a></body></html>'
    );
    return;
  }
  const ownerId = Number(user.id);
  const rows = await store.listInvoices({ ownerId });

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AutoCare Invoices</title><style>body{font:16px system-ui;background:#f3f6fb;color:#172033;margin:0}.wrap{max-width:980px;margin:5vh auto;padding:18px}.card{background:white;border-radius:16px;padding:24px;box-shadow:0 12px 40px #14213d14;overflow:auto}table{width:100%;border-collapse:collapse;margin-top:18px}th,td{text-align:left;padding:13px;border-bottom:1px solid #e5eaf2}.btn{display:inline-block;padding:8px 12px;border-radius:8px;background:#155eef;color:white;text-decoration:none;font-weight:650}.paid{color:#067647;font-weight:700}.pending{color:#b54708;font-weight:700}.muted{color:#667085}</style></head><body><main class="wrap"><section class="card"><h1>Your AutoCare Invoices</h1><p class="muted">Signed in as ${escapeHtml(user.name)}.</p>${
    !rows.length
      ? '<p>No invoices found for your account.</p>'
      : `<table><thead><tr><th>Invoice</th><th>Vehicle</th><th>Booking date</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>${rows
          .map(
            (r) =>
              `<tr><td>#${r.id}</td><td>${escapeHtml(`${r.make} ${r.model}`.trim())} <small>${escapeHtml(
                r.reg_number
              )}</small></td><td>${escapeHtml(r.slot_datetime)}</td><td>₹${r.amount.toFixed(
                2
              )}</td><td class="${r.payment_status === 'paid' ? 'paid' : 'pending'}">${escapeHtml(
                r.payment_status
              )}</td><td>${
                r.payment_status === 'paid'
                  ? '<span class="paid">Paid</span>'
                  : `<a class="btn" href="checkout.php?invoice_id=${r.id}">Pay via UPI QR</a>`
              }</td></tr>`
          )
          .join('')}</tbody></table>`
  }<p style="margin-top:18px"><a href="../../frontend/owner/invoices.html">← Back to Owner Dashboard</a></p></section></main></body></html>`);
}));

// ============================================================
// STATIC FRONTEND SERVING
// ============================================================
app.use('/frontend', express.static(FRONTEND_DIR));
app.use('/', express.static(FRONTEND_DIR));

app.get('/', (_req: Request, res: Response) => {
  res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

// Central error handler (prevents raw DB/stack leaks)
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = err instanceof Error ? err.message : 'Unexpected server error';
  console.error('Request error:', message);
  if (res.headersSent) return;
  res.status(500).json({ success: false, error: 'Database or server request failed. Please try again.' });
});

async function initStoreSafe(): Promise<void> {
  try {
    const candidate = createDataStore();
    await candidate.init();
    store = candidate;
    dbFallbackReason = null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[AutoCare] TiDB initialization unavailable; switching to in-memory fallback:', msg);
    dbFallbackReason = 'TiDB unavailable or credentials/permissions rejected; running in temporary in-memory mode.';
    const mem = createMemoryStore();
    await mem.init();
    store = mem;
  }
}

async function start() {
  storeInitPromise = initStoreSafe();
  await Promise.race([storeInitPromise, new Promise((resolve) => setTimeout(resolve, 2500))]);
  app.listen(PORT, HOST, () => {
    console.log(
      `AutoCare server listening on http://${HOST}:${PORT} (storage: ${store.mode === 'tidb' ? 'TiDB Cloud' : 'in-memory/initializing'})`
    );
  });
}

start().catch((err) => {
  console.error('Failed to start AutoCare server:', err instanceof Error ? err.message : err);
  process.exit(1);
});
