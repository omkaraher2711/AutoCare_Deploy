import express, { Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const FRONTEND_DIR = path.join(__dirname, 'frontend');

// --- Types ---
type Role = 'owner' | 'garage' | 'garage_staff' | 'admin';

interface UserRecord {
  id: number;
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  phone: string;
  city: string;
  garage_name: string;
  created_at: string;
}

interface PublicUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  role: Role;
  garageName: string;
  garageId: string | null;
}

interface VehicleRecord {
  id: number;
  owner_id: number;
  nickname: string;
  make: string;
  model: string;
  year: number;
  reg_number: string;
  fuel_type: string;
  vehicle_type: string;
  mileage: number;
  insurance_expiry: string | null;
  last_service_date: string | null;
  next_service_date: string | null;
  service_interval_days: number;
  created_at: string;
}

interface BookingRecord {
  id: number;
  vehicle_id: number;
  owner_id: number;
  garage_id: number;
  service_id: number | null;
  service_name: string;
  slot_datetime: string;
  status: 'pending' | 'confirmed' | 'vehicle_received' | 'in_progress' | 'completed' | 'cancelled';
  workflow_stage: string;
  completion_email_sent_at: string | null;
  notes: string;
  created_at: string;
}

interface InvoiceItemRecord {
  id: number;
  invoice_id: number;
  description: string;
  item_type: string;
  quantity: number;
  rate: number;
  line_total: number;
}

interface InvoiceRecord {
  id: number;
  booking_id: number;
  amount: number;
  pdf_path: string | null;
  generated_on: string;
  payment_status: 'pending' | 'pending_verification' | 'paid';
  paid_at: string | null;
  payment_method: string | null;
  payment_reference: string | null;
  payment_submitted_at: string | null;
}

interface GarageStaffRecord {
  id: number;
  garage_id: number;
  full_name: string;
  email: string;
  phone: string;
  designation: string;
  status: 'Active' | 'Inactive';
  created_at: string;
}

interface ReminderRecord {
  id: number;
  vehicle_id: number;
  due_date: string;
  sent: number;
  channel: 'email' | 'sms';
  created_at: string;
}

interface FeedbackRecord {
  id: number;
  booking_id: number;
  owner_id: number;
  garage_id: number;
  rating: number;
  comments: string;
  created_at: string;
}

interface ServiceHistoryRecord {
  id: number;
  vehicle_id: number;
  service_date: string;
  description: string;
  cost: number;
  garage_id: number | null;
  created_at: string;
}

interface PaymentTransactionRecord {
  id: number;
  invoice_id: number;
  gateway_order_id: string;
  gateway_payment_id: string | null;
  amount_paise: number;
  currency: string;
  status: 'created' | 'paid' | 'failed';
  payment_method: string | null;
  created_at: string;
}

interface AuthedRequest extends Request {
  sessionId?: string;
  sessionUser?: PublicUser;
}

// --- Helpers ---
function nowSql(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function todayDate(): string {
  return new Date().toISOString().slice(0, 10);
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

function toPublicUser(u: UserRecord): PublicUser {
  return {
    id: String(u.id),
    name: u.name,
    email: u.email.toLowerCase(),
    phone: u.phone || '',
    city: u.city || '',
    role: u.role,
    garageName: u.garage_name || '',
    garageId: u.role === 'garage' ? String(u.id) : null,
  };
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// --- In-Memory Data Store (seeded from backend/database/schema.sql) ---
const DEFAULT_PASSWORD_HASH = bcrypt.hashSync('12345678', 10);

const users: UserRecord[] = [
  {
    id: 1,
    name: 'Pravin Wandekar',
    email: 'pravinwandekar9@gmail.com',
    passwordHash: DEFAULT_PASSWORD_HASH,
    role: 'admin',
    phone: '',
    city: '',
    garage_name: '',
    created_at: nowSql(),
  },
  {
    id: 2,
    name: 'Omkar Aher',
    email: 'omkaraher2004@gmail.com',
    passwordHash: DEFAULT_PASSWORD_HASH,
    role: 'garage',
    phone: '+91 98765 43210',
    city: 'Mumbai, Maharashtra',
    garage_name: 'AutoCare Garage',
    created_at: nowSql(),
  },
];

const vehicles: VehicleRecord[] = [];
const bookings: BookingRecord[] = [];
const invoices: InvoiceRecord[] = [];
const invoiceItems: InvoiceItemRecord[] = [];
const garageStaff: GarageStaffRecord[] = [];
const reminders: ReminderRecord[] = [];
const feedbacks: FeedbackRecord[] = [];
const serviceHistory: ServiceHistoryRecord[] = [];
const paymentTransactions: PaymentTransactionRecord[] = [];

let nextUserId = 3;
let nextVehicleId = 1;
let nextBookingId = 1;
let nextInvoiceId = 1;
let nextInvoiceItemId = 1;
let nextStaffId = 1;
let nextReminderId = 1;
let nextFeedbackId = 1;
let nextHistoryId = 1;
let nextPaymentTxId = 1;

let portalStateUpdatedAt = nowSql();
let portalState: Record<string, unknown> = {
  vehicles: [],
  bookings: [],
  invoices: [],
  reminders: [],
  notifications: [
    {
      id: 'notif-welcome',
      title: 'Welcome to AutoCare',
      message: 'Your vehicle service management portal is ready.',
      time: 'Just now',
      icon: 'fa-circle-check',
      color: 'text-success',
      unread: true,
    },
  ],
  serviceHistory: [],
  slots: [
    { id: 'slot-1', time: '09:00 AM', capacity: 3, booked: 0, available: 3, status: 'Available', enabled: true, garageId: '2' },
    { id: 'slot-2', time: '10:30 AM', capacity: 3, booked: 0, available: 3, status: 'Available', enabled: true, garageId: '2' },
    { id: 'slot-3', time: '12:00 PM', capacity: 3, booked: 0, available: 3, status: 'Available', enabled: true, garageId: '2' },
    { id: 'slot-4', time: '02:00 PM', capacity: 3, booked: 0, available: 3, status: 'Available', enabled: true, garageId: '2' },
    { id: 'slot-5', time: '04:00 PM', capacity: 3, booked: 0, available: 3, status: 'Available', enabled: true, garageId: '2' },
  ],
  users: [
    {
      id: '1',
      name: 'Pravin Wandekar',
      email: 'pravinwandekar9@gmail.com',
      phone: '',
      role: 'Admin',
      status: 'Active',
      garage: '',
      createdDate: todayDate(),
    },
    {
      id: '2',
      name: 'Omkar Aher',
      email: 'omkaraher2004@gmail.com',
      phone: '+91 98765 43210',
      role: 'Garage Staff',
      status: 'Active',
      garage: 'AutoCare Garage',
      createdDate: todayDate(),
    },
  ],
  customers: [],
  garages: [
    {
      id: '2',
      name: 'AutoCare Garage',
      owner: 'Omkar Aher',
      email: 'omkaraher2004@gmail.com',
      phone: '+91 98765 43210',
      location: 'Mumbai, Maharashtra',
      address: 'Mumbai, Maharashtra',
      rating: 4.8,
      reviewsCount: 42,
      distance: '2.4 km',
      bays: 4,
      availableSlots: 5,
      isOpen: true,
      status: 'Active',
      servicesCount: 4,
      completedJobs: 0,
    },
  ],
  services: [
    {
      id: 1,
      name: 'Basic Oil & Filter Service',
      price: 1999,
      duration: '90 mins',
      icon: 'fa-oil-can',
      description: 'Synthetic engine oil replacement, oil filter change, and 15-point safety inspection.',
    },
    {
      id: 2,
      name: 'Comprehensive Periodic Service',
      price: 3499,
      duration: '3 hours',
      icon: 'fa-car-wrench',
      description: 'Engine tune-up, air & cabin filter replacement, brake cleaning, and OBD diagnostics.',
    },
    {
      id: 3,
      name: 'AC & Cooling System Service',
      price: 2499,
      duration: '2 hours',
      icon: 'fa-snowflake',
      description: 'AC refrigerant top-up, compressor test, condenser cleaning, and vent sanitization.',
    },
    {
      id: 4,
      name: 'Brake & Suspension Overhaul',
      price: 2999,
      duration: '2.5 hours',
      icon: 'fa-circle-dot',
      description: 'Brake pad check, rotor inspection, fluid bleed, and suspension alignment check.',
    },
  ],
};

// Session store
const sessions = new Map<string, PublicUser>();
const paymentCsrfMap = new Map<string, string>();

const COOKIE_NAME = 'autocare_sid';

function getSessionUser(req: AuthedRequest): PublicUser | null {
  const sid = req.cookies?.[COOKIE_NAME];
  if (!sid || typeof sid !== 'string') return null;
  const user = sessions.get(sid);
  if (!user) return null;
  req.sessionId = sid;
  req.sessionUser = user;
  return user;
}

function createSession(res: Response, user: PublicUser): string {
  const sid = crypto.randomBytes(24).toString('hex');
  sessions.set(sid, user);
  res.cookie(COOKIE_NAME, sid, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  });
  return sid;
}

function requireUser(req: AuthedRequest, res: Response, next: NextFunction): void {
  const u = getSessionUser(req);
  if (!u || !u.id || !u.role) {
    res.status(401).json({ success: false, error: 'Please sign in again.' });
    return;
  }
  next();
}

function getGarageIdForUser(u: PublicUser): number {
  const role = String(u.role).toLowerCase();
  if (role === 'garage') return Number(u.id);
  if (role === 'garage_staff') {
    const staff = garageStaff.find((s) => s.email === u.email.toLowerCase());
    return staff ? staff.garage_id : 0;
  }
  return 0;
}

function normalizeVehicleRow(v: VehicleRecord) {
  const owner = users.find((u) => u.id === v.owner_id);
  const imageIcon =
    v.vehicle_type === 'Sedan'
      ? 'fa-car'
      : v.fuel_type === 'Electric'
      ? 'fa-bolt'
      : 'fa-car-side';
  return {
    id: String(v.id),
    ownerId: String(v.owner_id),
    ownerEmail: owner ? owner.email.toLowerCase() : '',
    ownerName: owner ? owner.name : '',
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

function syncUserToPortalState(user: PublicUser) {
  const list = Array.isArray(portalState.users) ? (portalState.users as Array<Record<string, unknown>>) : [];
  const roleLabel =
    user.role === 'garage' ? 'Garage Staff' : user.role === 'admin' ? 'Admin' : 'Vehicle Owner';
  const existing = list.find(
    (u) => String(u.id) === user.id || String(u.email || '').toLowerCase() === user.email.toLowerCase()
  );
  if (existing) {
    existing.name = user.name;
    existing.email = user.email;
    existing.phone = user.phone;
    existing.role = roleLabel;
    existing.garage = user.garageName || existing.garage || '';
  } else {
    list.push({
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: roleLabel,
      status: 'Active',
      garage: user.garageName || '',
      createdDate: todayDate(),
    });
  }
  portalState.users = list;
}

// --- Express App ---
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

app.get('/healthz', (_req: Request, res: Response) => {
  res.status(200).json({ status: 'ok' });
});

// CORS support for optional AUTOCARE_ALLOWED_ORIGINS
app.use((req, res, next) => {
  const origin = req.headers.origin || '';
  const allowed = (process.env.AUTOCARE_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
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
  next();
});

// ============================================================
// API ROUTES (/backend/api/*.php)
// ============================================================

// 1. Auth (/backend/api/auth.php)
app.all('/backend/api/auth.php', (req: AuthedRequest, res: Response) => {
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

    if (users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({
        success: false,
        error: 'An account with this email already exists. Please sign in.',
      });
      return;
    }

    const newUser: UserRecord = {
      id: nextUserId++,
      name,
      email,
      passwordHash: bcrypt.hashSync(password, 10),
      role,
      phone,
      city,
      garage_name: garageName,
      created_at: nowSql(),
    };
    users.push(newUser);

    const pub = toPublicUser(newUser);
    syncUserToPortalState(pub);
    createSession(res, pub);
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

    const found = users.find((u) => u.email.toLowerCase() === email);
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
    syncUserToPortalState(pub);
    createSession(res, pub);
    res.json({ success: true, user: pub });
    return;
  }

  res.status(400).json({ success: false, error: 'Unknown action. Use ?action=register or ?action=login.' });
});

// 2. Logout (/backend/api/logout.php)
app.all('/backend/api/logout.php', (req: AuthedRequest, res: Response) => {
  const sid = req.cookies?.[COOKIE_NAME];
  if (sid && typeof sid === 'string') {
    sessions.delete(sid);
    paymentCsrfMap.delete(sid);
  }
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.json({ success: true });
});

// 3. Portal Data (/backend/api/portal_data.php)
app.all('/backend/api/portal_data.php', (req: AuthedRequest, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    res.status(401).json({ success: false, error: 'Please sign in to use the portal.' });
    return;
  }

  if (req.method === 'GET' || req.query.action === 'load') {
    res.json({ success: true, state: portalState, updated_at: portalStateUpdatedAt });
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
    portalState = clean;
    portalStateUpdatedAt = nowSql();
    res.json({ success: true, message: 'Portal data saved.' });
    return;
  }

  res.status(405).json({ success: false, error: 'Unsupported request method.' });
});

// 4. Vehicles (/backend/api/vehicles.php)
app.all('/backend/api/vehicles.php', requireUser, (req: AuthedRequest, res: Response) => {
  const user = req.sessionUser!;
  const role = user.role.toLowerCase();
  const userId = Number(user.id);

  if (req.method === 'GET') {
    const id = req.query.id ? Number(req.query.id) : 0;
    let list: VehicleRecord[];
    if (role === 'owner') {
      list = vehicles.filter((v) => v.owner_id === userId && (id < 1 || v.id === id));
    } else if (['admin', 'garage', 'garage_staff'].includes(role)) {
      list = vehicles.filter((v) => id < 1 || v.id === id);
    } else {
      res.status(403).json({ success: false, error: 'You are not allowed to view vehicles.' });
      return;
    }
    const sorted = [...list].sort((a, b) => b.id - a.id).map(normalizeVehicleRow);
    res.json({ success: true, vehicles: sorted });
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

    if (vehicles.some((v) => v.reg_number.toUpperCase() === regNumber)) {
      res.status(409).json({
        success: false,
        error: 'This registration number is already registered.',
      });
      return;
    }

    const newVehicle: VehicleRecord = {
      id: nextVehicleId++,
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
      created_at: nowSql(),
    };
    vehicles.push(newVehicle);
    res.status(201).json({ success: true, vehicle: normalizeVehicleRow(newVehicle) });
    return;
  }

  if (req.method === 'DELETE') {
    const id = Number(req.query.id || 0);
    if (id < 1) {
      res.status(400).json({ success: false, error: 'A valid vehicle ID is required.' });
      return;
    }
    const idx = vehicles.findIndex((v) => {
      if (v.id !== id) return false;
      if (role === 'owner') return v.owner_id === userId;
      return ['admin', 'garage', 'garage_staff'].includes(role);
    });
    if (idx === -1) {
      res.status(404).json({ success: false, error: 'Vehicle not found or access denied.' });
      return;
    }
    vehicles.splice(idx, 1);
    res.json({ success: true });
    return;
  }

  res.status(405).json({ success: false, error: 'Method not allowed.' });
});

// 5. Bookings (/backend/api/bookings.php)
app.all('/backend/api/bookings.php', requireUser, (req: AuthedRequest, res: Response) => {
  const user = req.sessionUser!;
  const role = user.role.toLowerCase();
  const userId = Number(user.id);

  if (req.method === 'GET') {
    let list: BookingRecord[];
    if (role === 'owner') {
      list = bookings.filter((b) => b.owner_id === userId).sort((a, b) => b.slot_datetime.localeCompare(a.slot_datetime));
    } else if (role === 'garage' || role === 'garage_staff') {
      const gid = getGarageIdForUser(user);
      list = bookings.filter((b) => b.garage_id === gid).sort((a, b) => a.slot_datetime.localeCompare(b.slot_datetime));
    } else if (role === 'admin') {
      list = [...bookings].sort((a, b) => b.slot_datetime.localeCompare(a.slot_datetime));
    } else {
      res.status(403).json({ success: false, error: 'Not authorized' });
      return;
    }

    const enriched = list.map((b) => {
      const v = vehicles.find((veh) => veh.id === b.vehicle_id);
      const ou = users.find((usr) => usr.id === b.owner_id);
      const gu = users.find((usr) => usr.id === b.garage_id);
      return {
        id: b.id,
        vehicle_id: b.vehicle_id,
        owner_id: b.owner_id,
        garage_id: b.garage_id,
        slot_datetime: b.slot_datetime,
        status: b.status,
        service_id: b.service_id,
        service_name: b.service_name,
        workflow_stage: b.workflow_stage,
        notes: b.notes,
        created_at: b.created_at,
        reg_number: v?.reg_number || '',
        nickname: v?.nickname || '',
        make: v?.make || '',
        model: v?.model || '',
        owner_name: ou?.name || '',
        owner_email: ou?.email || '',
        owner_phone: ou?.phone || '',
        garage_name: gu?.garage_name || gu?.name || 'AutoCare Garage',
      };
    });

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

    const ownedVehicle = vehicles.find((v) => v.id === vehicleId && v.owner_id === userId);
    if (!ownedVehicle) {
      res.status(403).json({ success: false, error: 'Selected vehicle does not belong to your account.' });
      return;
    }

    const garageUser = users.find((u) => u.id === garageId && u.role === 'garage');
    if (!garageUser) {
      res.status(400).json({ success: false, error: 'Selected garage was not found.' });
      return;
    }

    const conflict = bookings.find(
      (b) => b.garage_id === garageId && b.slot_datetime === formattedDt && b.status !== 'cancelled'
    );
    if (conflict) {
      res.status(409).json({ success: false, error: 'That garage slot is already booked.' });
      return;
    }

    const created: BookingRecord = {
      id: nextBookingId++,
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
      created_at: nowSql(),
    };
    bookings.push(created);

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
    const stage = String(d.workflow_stage || '').trim();

    const booking = bookings.find((b) => b.id === id);
    if (!booking) {
      res.status(404).json({ success: false, error: 'Booking not found.' });
      return;
    }

    if (role === 'garage' || role === 'garage_staff') {
      const gid = getGarageIdForUser(user);
      if (booking.garage_id !== gid) {
        res.status(403).json({ success: false, error: 'Not authorized to update this booking.' });
        return;
      }
      booking.status = status as BookingRecord['status'];
      booking.workflow_stage = stage;
    } else if (role === 'admin') {
      booking.status = status as BookingRecord['status'];
      booking.workflow_stage = stage;
    } else if (role === 'owner' && status === 'cancelled') {
      if (booking.owner_id !== userId || !['pending', 'confirmed'].includes(booking.status)) {
        res.status(404).json({ success: false, error: 'Booking not found or no change was made.' });
        return;
      }
      booking.status = 'cancelled';
      booking.workflow_stage = 'Cancelled';
    } else {
      res.status(403).json({ success: false, error: 'Not authorized to update this booking.' });
      return;
    }

    if (status === 'completed') {
      const v = vehicles.find((veh) => veh.id === booking.vehicle_id);
      if (v) v.last_service_date = todayDate();
      booking.completion_email_sent_at = booking.completion_email_sent_at || nowSql();
    }

    res.json({ success: true, email_notification: null });
    return;
  }

  res.status(405).json({ success: false, error: 'Method not allowed' });
});

// 6. Invoices (/backend/api/invoices.php)
app.all('/backend/api/invoices.php', requireUser, (req: AuthedRequest, res: Response) => {
  const user = req.sessionUser!;
  const role = user.role.toLowerCase();
  const userId = Number(user.id);

  if (req.method === 'GET') {
    let matched = invoices.filter((inv) => {
      const b = bookings.find((bk) => bk.id === inv.booking_id);
      if (!b) return false;
      if (role === 'owner') return b.owner_id === userId;
      if (role === 'garage' || role === 'garage_staff') return b.garage_id === getGarageIdForUser(user);
      if (role === 'admin') return true;
      return false;
    });

    if (!['owner', 'garage', 'garage_staff', 'admin'].includes(role)) {
      res.status(403).json({ success: false, error: 'Not authorized' });
      return;
    }

    matched = [...matched].sort((a, b) => b.generated_on.localeCompare(a.generated_on));
    const enriched = matched.map((inv) => {
      const b = bookings.find((bk) => bk.id === inv.booking_id)!;
      const v = vehicles.find((veh) => veh.id === b.vehicle_id);
      const ou = users.find((usr) => usr.id === b.owner_id);
      const gu = users.find((usr) => usr.id === b.garage_id);
      const items = invoiceItems.filter((it) => it.invoice_id === inv.id);
      return {
        id: inv.id,
        booking_id: inv.booking_id,
        amount: inv.amount,
        pdf_path: inv.pdf_path,
        generated_on: inv.generated_on,
        payment_status: inv.payment_status || 'pending',
        paid_at: inv.paid_at,
        payment_method: inv.payment_method,
        payment_reference: inv.payment_reference,
        payment_submitted_at: inv.payment_submitted_at,
        owner_id: b.owner_id,
        garage_id: b.garage_id,
        vehicle_id: b.vehicle_id,
        slot_datetime: b.slot_datetime,
        reg_number: v?.reg_number || '',
        nickname: v?.nickname || '',
        make: v?.make || '',
        model: v?.model || '',
        owner_name: ou?.name || '',
        owner_email: ou?.email || '',
        garage_name: gu?.garage_name || gu?.name || 'AutoCare Garage',
        items: items.map((it) => ({
          description: it.description,
          type: it.item_type,
          qty: it.quantity,
          rate: it.rate,
          amount: it.line_total,
        })),
      };
    });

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

    const gid = getGarageIdForUser(user);
    const booking = bookings.find((b) =>
      b.id === bookingId &&
      b.status === 'completed' &&
      (role === 'admin' || b.garage_id === gid)
    );
    if (!booking) {
      res.status(403).json({
        success: false,
        error: 'Only a completed booking assigned to your garage can be invoiced.',
      });
      return;
    }

    if (invoices.some((i) => i.booking_id === bookingId)) {
      res.status(409).json({ success: false, error: 'An invoice already exists for this booking.' });
      return;
    }

    const inv: InvoiceRecord = {
      id: nextInvoiceId++,
      booking_id: bookingId,
      amount,
      pdf_path: null,
      generated_on: nowSql(),
      payment_status: 'pending',
      paid_at: null,
      payment_method: null,
      payment_reference: null,
      payment_submitted_at: null,
    };
    invoices.push(inv);

    if (Array.isArray(d.items)) {
      for (const it of d.items) {
        const desc = String(it?.description || '').trim();
        if (!desc) continue;
        const type = String(it?.type || 'Service').trim();
        const qty = Math.max(1, Number(it?.qty || 1));
        const rate = Math.max(0, Number(it?.rate || 0));
        invoiceItems.push({
          id: nextInvoiceItemId++,
          invoice_id: inv.id,
          description: desc,
          item_type: type,
          quantity: qty,
          rate,
          line_total: qty * rate,
        });
      }
    }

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
    const inv = invoices.find((i) => i.id === id);
    if (!inv) {
      res.status(404).json({ success: false, error: 'Invoice not found.' });
      return;
    }
    const booking = bookings.find((b) => b.id === inv.booking_id);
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
      inv.payment_status = 'pending_verification';
      inv.payment_reference = utr;
      inv.payment_method = String(d.payment_method || 'UPI QR').trim();
      inv.payment_submitted_at = nowSql();
      res.json({
        success: true,
        invoice: {
          id: String(inv.id),
          status: 'Pending Verification',
          paymentReference: inv.payment_reference,
          paymentMethod: inv.payment_method,
        },
      });
      return;
    }

    if (action === 'verify_payment') {
      const gid = getGarageIdForUser(user);
      if (!['admin', 'garage', 'garage_staff'].includes(role) || (role !== 'admin' && booking.garage_id !== gid)) {
        res.status(403).json({ success: false, error: 'Not authorized to verify this payment.' });
        return;
      }
      const verified = Boolean(d.verified);
      if (verified) {
        inv.payment_status = 'paid';
        inv.paid_at = nowSql();
        inv.payment_method = String(d.payment_method || inv.payment_method || 'UPI QR');
      } else {
        inv.payment_status = 'pending';
        inv.paid_at = null;
      }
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
});

// 7. Garage Profile (/backend/api/garage_profile.php)
app.all('/backend/api/garage_profile.php', requireUser, (req: AuthedRequest, res: Response) => {
  const sessionUser = req.sessionUser!;
  if (sessionUser.role !== 'garage') {
    res.status(403).json({ success: false, error: 'Garage account required.' });
    return;
  }
  const userId = Number(sessionUser.id);
  const record = users.find((u) => u.id === userId && u.role === 'garage');
  if (!record) {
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

    record.name = name;
    record.garage_name = garageName;
    record.phone = phone;
    record.city = city;

    sessionUser.name = name;
    sessionUser.garageName = garageName;
    sessionUser.phone = phone;
    sessionUser.city = city;
    syncUserToPortalState(sessionUser);

    const garagesList = Array.isArray(portalState.garages) ? (portalState.garages as Array<Record<string, unknown>>) : [];
    const gEntry = garagesList.find((g) => String(g.id) === String(record.id));
    if (gEntry) {
      gEntry.name = garageName;
      gEntry.owner = name;
      gEntry.phone = phone;
      gEntry.location = city;
      gEntry.address = city;
    }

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
});

// 8. Garage Staff (/backend/api/garage_staff.php)
app.all('/backend/api/garage_staff.php', requireUser, (req: AuthedRequest, res: Response) => {
  const sessionUser = req.sessionUser!;
  if (sessionUser.role !== 'garage') {
    res.status(403).json({ success: false, error: 'Only the garage account can manage its staff.' });
    return;
  }
  const garageId = Number(sessionUser.id);

  if (req.method === 'GET') {
    const rows = garageStaff.filter((s) => s.garage_id === garageId);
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

    const duplicate = garageStaff.find(
      (s) => s.garage_id === garageId && s.email === email && s.id !== id
    );
    if (duplicate) {
      res.status(409).json({
        success: false,
        error: 'This email is already used for a staff member in your garage.',
      });
      return;
    }

    if (id > 0) {
      const existing = garageStaff.find((s) => s.id === id && s.garage_id === garageId);
      if (!existing) {
        res.status(404).json({ success: false, error: 'Staff member not found.' });
        return;
      }
      existing.full_name = fullName;
      existing.email = email;
      existing.phone = phone;
      existing.designation = designation;
      existing.status = status as 'Active' | 'Inactive';
      res.json({ success: true, message: 'Staff details updated.', id: existing.id });
      return;
    }

    const created: GarageStaffRecord = {
      id: nextStaffId++,
      garage_id: garageId,
      full_name: fullName,
      email,
      phone,
      designation,
      status: status as 'Active' | 'Inactive',
      created_at: nowSql(),
    };
    garageStaff.push(created);
    res.json({ success: true, message: 'Staff member added.', id: created.id });
    return;
  }

  if (req.method === 'DELETE') {
    const id = Number(d.id || 0);
    if (id < 1) {
      res.status(400).json({ success: false, error: 'Invalid staff member.' });
      return;
    }
    const idx = garageStaff.findIndex((s) => s.id === id && s.garage_id === garageId);
    if (idx === -1) {
      res.status(404).json({ success: false, error: 'Staff member not found.' });
      return;
    }
    garageStaff.splice(idx, 1);
    res.json({ success: true, message: 'Staff member deleted.' });
    return;
  }

  res.status(405).json({ success: false, error: 'Method not allowed.' });
});

// 9. Analytics (/backend/api/analytics.php)
app.get('/backend/api/analytics.php', requireUser, (req: AuthedRequest, res: Response) => {
  const user = req.sessionUser!;
  const role = user.role.toLowerCase();
  if (!['admin', 'garage', 'garage_staff'].includes(role)) {
    res.status(403).json({ success: false, error: 'Not authorized.' });
    return;
  }
  const garageId = ['garage', 'garage_staff'].includes(role) ? getGarageIdForUser(user) : 0;
  const scopedBookings = garageId > 0 ? bookings.filter((b) => b.garage_id === garageId) : bookings;

  const summary = {
    total: scopedBookings.length,
    pending: scopedBookings.filter((b) => b.status === 'pending').length,
    in_progress: scopedBookings.filter((b) => b.status === 'vehicle_received' || b.status === 'in_progress').length,
    completed: scopedBookings.filter((b) => b.status === 'completed').length,
    cancelled: scopedBookings.filter((b) => b.status === 'cancelled').length,
  };

  const paidInvoices = invoices.filter((i) => {
    if (i.payment_status !== 'paid') return false;
    if (garageId <= 0) return true;
    const b = bookings.find((bk) => bk.id === i.booking_id);
    return b?.garage_id === garageId;
  });
  const paidRevenue = paidInvoices.reduce((sum, i) => sum + Number(i.amount || 0), 0);

  const monthMap = new Map<string, { month: string; bookings: number; completed: number; month_revenue: number }>();
  for (const b of scopedBookings) {
    const month = b.slot_datetime.slice(0, 7);
    const entry = monthMap.get(month) || { month, bookings: 0, completed: 0, month_revenue: 0 };
    entry.bookings += 1;
    if (b.status === 'completed') entry.completed += 1;
    const inv = paidInvoices.find((i) => i.booking_id === b.id);
    if (inv) entry.month_revenue += Number(inv.amount || 0);
    monthMap.set(month, entry);
  }
  const monthlyTrends = Array.from(monthMap.values())
    .sort((a, b) => b.month.localeCompare(a.month))
    .slice(0, 6);

  const garagePerformance =
    role === 'admin'
      ? users
          .filter((u) => u.role === 'garage')
          .map((g) => {
            const gBookings = bookings.filter((b) => b.garage_id === g.id);
            const gPaidRevenue = invoices
              .filter((i) => i.payment_status === 'paid' && gBookings.some((b) => b.id === i.booking_id))
              .reduce((sum, i) => sum + Number(i.amount || 0), 0);
            return {
              garage_id: g.id,
              garage_name: g.garage_name || g.name,
              total_bookings: gBookings.length,
              completed_bookings: gBookings.filter((b) => b.status === 'completed').length,
              paid_revenue: gPaidRevenue,
            };
          })
          .sort((a, b) => b.completed_bookings - a.completed_bookings)
          .slice(0, 10)
      : [];

  res.json({
    success: true,
    summary,
    paid_revenue: paidRevenue,
    paid_invoice_count: paidInvoices.length,
    monthly_trends: monthlyTrends,
    garage_performance: garagePerformance,
  });
});

// 10. Reminders (/backend/api/reminders.php)
app.all('/backend/api/reminders.php', (req: AuthedRequest, res: Response) => {
  const action = String(req.query.action || '');
  if (action === 'generate') {
    res.status(403).json({
      success: false,
      error: 'Reminder generation is available only from the server scheduler.',
    });
    return;
  }

  const user = getSessionUser(req);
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

    const list = reminders
      .filter((r) => {
        const v = vehicles.find((veh) => veh.id === r.vehicle_id);
        if (!v) return false;
        return ownerId > 0 ? v.owner_id === ownerId : true;
      })
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
      .map((r) => {
        const v = vehicles.find((veh) => veh.id === r.vehicle_id)!;
        const ou = users.find((u) => u.id === v.owner_id);
        return {
          ...r,
          reg_number: v.reg_number,
          make: v.make,
          model: v.model,
          owner_name: ou?.name || '',
          owner_email: ou?.email || '',
        };
      });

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
    const rem = reminders.find((r) => {
      if (r.id !== id) return false;
      if (role === 'owner') {
        const v = vehicles.find((veh) => veh.id === r.vehicle_id);
        return v?.owner_id === Number(user.id);
      }
      return true;
    });
    if (!rem) {
      res.status(404).json({ success: false, error: 'Reminder not found or not accessible.' });
      return;
    }
    rem.sent = 1;
    res.json({ success: true });
    return;
  }

  res.status(405).json({ success: false, error: 'Method not allowed' });
});

// 11. Feedback (/backend/api/feedback.php)
app.all('/backend/api/feedback.php', requireUser, (req: AuthedRequest, res: Response) => {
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
    const b = bookings.find((bk) => bk.id === bookingId && bk.owner_id === ownerId && bk.status === 'completed');
    if (!b) {
      res.status(404).json({ success: false, error: 'Completed booking not found for this account.' });
      return;
    }
    if (feedbacks.some((f) => f.booking_id === bookingId)) {
      res.status(409).json({ success: false, error: 'Feedback has already been submitted or could not be saved.' });
      return;
    }
    const fb: FeedbackRecord = {
      id: nextFeedbackId++,
      booking_id: bookingId,
      owner_id: ownerId,
      garage_id: b.garage_id,
      rating,
      comments,
      created_at: nowSql(),
    };
    feedbacks.push(fb);
    res.status(201).json({ success: true, feedback_id: fb.id });
    return;
  }

  if (req.method === 'GET') {
    if (!['owner', 'garage', 'garage_staff', 'admin'].includes(role)) {
      res.status(403).json({ success: false, error: 'Not authorized.' });
      return;
    }
    let rows: FeedbackRecord[];
    if (role === 'owner') rows = feedbacks.filter((f) => f.owner_id === Number(user.id));
    else if (role === 'admin') rows = feedbacks;
    else rows = feedbacks.filter((f) => f.garage_id === getGarageIdForUser(user));

    res.json({ success: true, feedback: [...rows].sort((a, b) => b.id - a.id) });
    return;
  }

  res.status(405).json({ success: false, error: 'Method not allowed' });
});

// 12. Maintenance Insights (/backend/api/maintenance_insights.php)
app.get('/backend/api/maintenance_insights.php', requireUser, (req: AuthedRequest, res: Response) => {
  const user = req.sessionUser!;
  const role = user.role.toLowerCase();
  if (!['owner', 'admin'].includes(role)) {
    res.status(403).json({ success: false, error: 'Not authorized.' });
    return;
  }
  const list =
    role === 'owner'
      ? vehicles.filter((v) => v.owner_id === Number(user.id))
      : vehicles;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const insights = [...list]
    .sort((a, b) => b.id - a.id)
    .map((v) => {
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
});

// 13. Service History (/backend/api/service_history.php)
app.all('/backend/api/service_history.php', (req: Request, res: Response) => {
  if (req.method === 'GET') {
    const vehicleId = Number(req.query.vehicle_id || 0);
    const rows = serviceHistory
      .filter((r) => r.vehicle_id === vehicleId)
      .sort((a, b) => b.service_date.localeCompare(a.service_date));
    res.json(rows);
    return;
  }

  if (req.method === 'POST') {
    const d = req.body && typeof req.body === 'object' ? req.body : {};
    const vehicleId = Number(d.vehicle_id || 0);
    const serviceDate = String(d.service_date || todayDate());
    const description = String(d.description || '');
    const cost = Number(d.cost || 0);
    const garageId = d.garage_id != null ? Number(d.garage_id) : null;

    const rec: ServiceHistoryRecord = {
      id: nextHistoryId++,
      vehicle_id: vehicleId,
      service_date: serviceDate,
      description,
      cost,
      garage_id: garageId,
      created_at: nowSql(),
    };
    serviceHistory.push(rec);
    const v = vehicles.find((veh) => veh.id === vehicleId);
    if (v) v.last_service_date = serviceDate;
    res.json({ success: true, record_id: rec.id });
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
});

// 14. Payments API (/backend/api/payments.php)
app.all('/backend/api/payments.php', (req: AuthedRequest, res: Response) => {
  const user = getSessionUser(req);
  if (!user || user.role !== 'owner') {
    res.status(401).json({ error: 'Please sign in with a vehicle-owner account.' });
    return;
  }
  const ownerId = Number(user.id);
  const action = String(req.query.action || '');
  const keyId = process.env.RAZORPAY_KEY_ID || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET || '';

  const checkCsrf = () => {
    const provided = String(req.headers['x-csrf-token'] || '');
    const expected = req.sessionId ? paymentCsrfMap.get(req.sessionId) || '' : '';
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
    const inv = invoices.find((i) => {
      if (i.id !== invoiceId) return false;
      const b = bookings.find((bk) => bk.id === i.booking_id);
      return b?.owner_id === ownerId;
    });
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    res.json({ status: inv.payment_status || 'pending' });
    return;
  }

  if (action === 'sandbox_pay') {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'POST required' });
      return;
    }
    if (!checkCsrf()) {
      res.status(403).json({ error: 'Session security check failed. Refresh the page and try again.' });
      return;
    }
    const invoiceId = Number(req.body?.invoice_id || 0);
    const inv = invoices.find((i) => {
      if (i.id !== invoiceId) return false;
      const b = bookings.find((bk) => bk.id === i.booking_id);
      return b?.owner_id === ownerId;
    });
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found for this account' });
      return;
    }
    if (inv.payment_status === 'paid') {
      res.json({ status: 'paid' });
      return;
    }
    inv.payment_status = 'paid';
    inv.paid_at = nowSql();
    inv.payment_method = 'upi_sandbox';
    paymentTransactions.push({
      id: nextPaymentTxId++,
      invoice_id: inv.id,
      gateway_order_id: `order_sandbox_${crypto.randomBytes(6).toString('hex')}`,
      gateway_payment_id: `pay_sandbox_${crypto.randomBytes(6).toString('hex')}`,
      amount_paise: Math.round(inv.amount * 100),
      currency: 'INR',
      status: 'paid',
      payment_method: 'upi_sandbox',
      created_at: nowSql(),
    });
    res.json({ status: 'paid' });
    return;
  }

  if (action === 'create_order') {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'POST required' });
      return;
    }
    if (!checkCsrf()) {
      res.status(403).json({ error: 'Session security check failed. Refresh the page and try again.' });
      return;
    }
    const invoiceId = Number(req.body?.invoice_id || 0);
    if (!invoiceId || invoiceId < 1) {
      res.status(400).json({ error: 'Invalid invoice ID' });
      return;
    }
    if (!keyId || !keySecret) {
      res.status(500).json({
        error: 'Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in the environment, or use Sandbox Payment.',
      });
      return;
    }
    const inv = invoices.find((i) => {
      if (i.id !== invoiceId) return false;
      const b = bookings.find((bk) => bk.id === i.booking_id);
      return b?.owner_id === ownerId;
    });
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found for this account' });
      return;
    }
    if (inv.payment_status === 'paid') {
      res.status(409).json({ error: 'This invoice is already paid' });
      return;
    }
    const amountPaise = Math.round(inv.amount * 100);
    if (amountPaise < 100) {
      res.status(400).json({ error: 'Invoice amount must be at least ₹1.00' });
      return;
    }
    const orderId = `order_${crypto.randomBytes(8).toString('hex')}`;
    paymentTransactions.push({
      id: nextPaymentTxId++,
      invoice_id: inv.id,
      gateway_order_id: orderId,
      gateway_payment_id: null,
      amount_paise: amountPaise,
      currency: 'INR',
      status: 'created',
      payment_method: null,
      created_at: nowSql(),
    });
    res.json({
      key_id: keyId,
      order_id: orderId,
      amount: amountPaise,
      currency: 'INR',
      merchant_name: 'AutoCare Pro Workshop',
    });
    return;
  }

  if (action === 'verify') {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'POST required' });
      return;
    }
    if (!checkCsrf()) {
      res.status(403).json({ error: 'Session security check failed. Refresh the page and try again.' });
      return;
    }
    const invoiceId = Number(req.body?.invoice_id || 0);
    const paymentId = String(req.body?.razorpay_payment_id || '');
    const orderId = String(req.body?.razorpay_order_id || '');
    const signature = String(req.body?.razorpay_signature || '');
    if (!invoiceId || !paymentId || !orderId || !signature) {
      res.status(400).json({ error: 'Invalid payment response' });
      return;
    }
    const tx = paymentTransactions.find((t) => t.invoice_id === invoiceId && t.gateway_order_id === orderId);
    if (!tx) {
      res.status(404).json({ error: 'Payment order not found' });
      return;
    }
    if (tx.status === 'paid') {
      res.json({ status: 'paid' });
      return;
    }
    const expectedSig = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    if (expectedSig !== signature) {
      res.status(400).json({ error: 'Payment signature verification failed' });
      return;
    }
    tx.status = 'paid';
    tx.gateway_payment_id = paymentId;
    tx.payment_method = 'razorpay';
    const inv = invoices.find((i) => i.id === invoiceId);
    if (inv) {
      inv.payment_status = 'paid';
      inv.paid_at = nowSql();
      inv.payment_method = 'razorpay';
    }
    res.json({ status: 'paid' });
    return;
  }

  res.status(400).json({ error: 'Unknown payment action' });
});

// ============================================================
// PAYMENT HTML PAGES (/backend/payment/*.php)
// ============================================================

app.get('/backend/payment/checkout.php', (req: AuthedRequest, res: Response) => {
  const user = getSessionUser(req);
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

  const inv = invoices.find((i) => {
    if (i.id !== invoiceId) return false;
    const b = bookings.find((bk) => bk.id === i.booking_id);
    return b?.owner_id === ownerId;
  });
  if (!inv) {
    res.status(404).send('Invoice not found for this account.');
    return;
  }

  const sid = req.sessionId!;
  let csrf = paymentCsrfMap.get(sid);
  if (!csrf) {
    csrf = crypto.randomBytes(32).toString('hex');
    paymentCsrfMap.set(sid, csrf);
  }
  const amount = inv.amount.toFixed(2);
  const paid = inv.payment_status === 'paid';
  const hasRazorpayKeys = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

  const upiId = 'omkaraher2004@oksbi';
  const merchantName = 'Omkar Aher';
  const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(merchantName)}&am=${amount}&cu=INR&tn=${encodeURIComponent(`AutoCare Invoice #${inv.id}`)}`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AutoCare Secure Payment</title>
<style>
body{font:16px system-ui;background:#f3f6fb;margin:0;color:#172033}
.card{max-width:520px;margin:7vh auto;background:#fff;border-radius:18px;padding:28px;box-shadow:0 12px 40px #14213d14}
h1{margin-top:0;font-size:25px}.muted{color:#657086}.amount{font-size:34px;font-weight:750;color:#155eef;margin:18px 0}
.btn{background:#155eef;color:white;border:0;border-radius:10px;padding:13px 18px;font-size:16px;font-weight:700;width:100%;cursor:pointer}
.btn:disabled{opacity:.6;cursor:wait}
.notice{padding:12px;border-radius:10px;background:#eff6ff;margin-top:14px;white-space:pre-wrap}
.back{display:inline-block;margin-top:18px;color:#155eef}
.qr-wrap{margin:22px 0;padding:18px;border:1px solid #dbe4f0;border-radius:14px;text-align:center}
.qr-wrap canvas,.qr-wrap img{display:block;margin:12px auto;max-width:220px}.qr-caption{font-size:13px;color:#657086}
</style>
</head>
<body>
<main class="card">
<h1>AutoCare Secure Payment</h1>
<p class="muted">Invoice #${inv.id} · Booking #${inv.booking_id}</p>
<div class="amount">₹${escapeHtml(amount)}</div>
<p>Scan the UPI QR code below to pay <strong>${escapeHtml(merchantName)}</strong> (<code>${escapeHtml(upiId)}</code>) directly with Google Pay, PhonePe, Paytm, or BHIM.</p>
${
  paid
    ? '<div class="notice">This invoice is already marked as paid.</div>'
    : `<section class="qr-wrap"><strong>${escapeHtml(merchantName)}</strong><div id="invoice-qr" aria-label="UPI QR code for Omkar Aher"></div><div class="qr-caption">UPI ID: <strong>${escapeHtml(upiId)}</strong> · Scan to pay ₹${escapeHtml(amount)} with any UPI app</div><p style="margin:12px 0 0"><a href="${escapeHtml(upiUri)}" style="color:#155eef;font-weight:600;text-decoration:none">Open in UPI App →</a></p></section>
      ${
        hasRazorpayKeys
          ? '<button id="pay" class="btn">Pay securely with Razorpay</button>'
          : '<button id="sandboxPay" class="btn">Confirm Payment Done (Mark Paid)</button>'
      }`
}
<div id="status" class="notice" role="status" aria-live="polite">${
    paid ? 'Payment confirmed.' : 'Scan and pay via UPI, or submit your UTR from the Invoices page.'
  }</div>
<a class="back" href="../../frontend/owner/invoices.html">← Back to owner invoices</a>
</main>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js" referrerpolicy="no-referrer"></script>
<script>
const invoiceId = ${inv.id};
const csrf = ${JSON.stringify(csrf)};
const upiUri = ${JSON.stringify(upiUri)};
const payButton = document.getElementById('pay');
const sandboxButton = document.getElementById('sandboxPay');
const qrTarget = document.getElementById('invoice-qr');
if (qrTarget && window.QRCode) { new QRCode(qrTarget, {text: upiUri, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M}); }
const statusBox = document.getElementById('status');
if (sandboxButton) sandboxButton.addEventListener('click', async () => {
  sandboxButton.disabled = true; statusBox.textContent = 'Confirming payment...';
  try {
    const res = await fetch('../api/payments.php?action=sandbox_pay', {method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({invoice_id:invoiceId})});
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || 'Payment failed');
    statusBox.textContent = 'Payment successful. Invoice #' + invoiceId + ' is marked paid.';
    sandboxButton.textContent = 'Payment complete';
  } catch (err) { sandboxButton.disabled = false; statusBox.textContent = err.message; }
});
if (payButton) payButton.addEventListener('click', async () => {
  payButton.disabled = true; statusBox.textContent = 'Creating secure payment order…';
  try {
    const res = await fetch('../api/payments.php?action=create_order', {method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({invoice_id:invoiceId})});
    const order = await res.json(); if (!res.ok) throw new Error(order.error || 'Could not create order');
    const checkout = new Razorpay({key:order.key_id,amount:order.amount,currency:order.currency,name:order.merchant_name,description:'AutoCare invoice #'+invoiceId,order_id:order.order_id,method:{upi:true,card:true,netbanking:true,wallet:true},theme:{color:'#155eef'},handler:async response=>{
      statusBox.textContent='Verifying payment with the server…';
      try {
        const verify = await fetch('../api/payments.php?action=verify',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({invoice_id:invoiceId,razorpay_payment_id:response.razorpay_payment_id,razorpay_order_id:response.razorpay_order_id,razorpay_signature:response.razorpay_signature})});
        const result = await verify.json(); if (!verify.ok) throw new Error(result.error || 'Verification is pending');
        statusBox.textContent='Payment successful. Invoice #'+invoiceId+' is marked paid.';
        payButton.textContent='Payment complete';
      } catch(err) { statusBox.textContent=err.message; payButton.disabled=false; }
    },modal:{ondismiss:()=>{payButton.disabled=false;statusBox.textContent='Checkout closed.';}}});
    checkout.open();
  } catch(err) { payButton.disabled = false; statusBox.textContent = err.message; }
});
</script>
</body>
</html>`);
});

app.get('/backend/payment/invoices.php', (req: AuthedRequest, res: Response) => {
  const user = getSessionUser(req);
  if (!user || user.role !== 'owner') {
    res.status(401).send(
      '<!doctype html><html><body style="font:16px system-ui;padding:40px"><h2>Please sign in with a vehicle-owner account.</h2><a href="../../frontend/login.html">Go to Login</a></body></html>'
    );
    return;
  }
  const ownerId = Number(user.id);
  const rows = invoices
    .filter((i) => bookings.find((b) => b.id === i.booking_id)?.owner_id === ownerId)
    .map((i) => {
      const b = bookings.find((bk) => bk.id === i.booking_id)!;
      const v = vehicles.find((veh) => veh.id === b.vehicle_id);
      return {
        id: i.id,
        amount: i.amount,
        payment_status: i.payment_status,
        slot_datetime: b.slot_datetime,
        make: v?.make || '',
        model: v?.model || '',
        reg_number: v?.reg_number || '',
      };
    });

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
                  : `<a class="btn" href="checkout.php?invoice_id=${r.id}">Pay now</a>`
              }</td></tr>`
          )
          .join('')}</tbody></table>`
  }<p style="margin-top:18px"><a href="../../frontend/owner/invoices.html">← Back to Owner Dashboard</a></p></section></main></body></html>`);
});

// ============================================================
// STATIC FRONTEND SERVING
// ============================================================
// Mount frontend at both /frontend and / so every relative URL works seamlessly.
app.use('/frontend', express.static(FRONTEND_DIR));
app.use('/', express.static(FRONTEND_DIR));

app.get('/', (_req: Request, res: Response) => {
  res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`AutoCare server listening on http://${HOST}:${PORT}`);
});
