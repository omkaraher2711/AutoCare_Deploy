import mysql, { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import dns from 'node:dns';

dns.setDefaultResultOrder('ipv4first');

export type Role = 'owner' | 'garage' | 'garage_staff' | 'admin';

export interface UserRecord {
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

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  role: Role;
  garageName: string;
  garageId: string | null;
}

export interface VehicleRecord {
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

export interface EnrichedVehicle extends VehicleRecord {
  owner_email: string;
  owner_name: string;
}

export interface BookingRecord {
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

export interface EnrichedBooking extends BookingRecord {
  reg_number: string;
  nickname: string;
  make: string;
  model: string;
  owner_name: string;
  owner_email: string;
  owner_phone: string;
  garage_name: string;
}

export interface InvoiceItemRecord {
  id: number;
  invoice_id: number;
  description: string;
  item_type: string;
  quantity: number;
  rate: number;
  line_total: number;
}

export interface InvoiceRecord {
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

export interface EnrichedInvoice extends InvoiceRecord {
  owner_id: number;
  garage_id: number;
  vehicle_id: number;
  slot_datetime: string;
  reg_number: string;
  nickname: string;
  make: string;
  model: string;
  owner_name: string;
  owner_email: string;
  garage_name: string;
  items: Array<{
    description: string;
    type: string;
    qty: number;
    rate: number;
    amount: number;
  }>;
}

export interface GarageStaffRecord {
  id: number;
  garage_id: number;
  full_name: string;
  email: string;
  phone: string;
  designation: string;
  status: 'Active' | 'Inactive';
  created_at: string;
}

export interface ReminderRecord {
  id: number;
  vehicle_id: number;
  due_date: string;
  sent: number;
  channel: 'email' | 'sms';
  created_at: string;
}

export interface EnrichedReminder extends ReminderRecord {
  reg_number: string;
  make: string;
  model: string;
  owner_name: string;
  owner_email: string;
}

export interface FeedbackRecord {
  id: number;
  booking_id: number;
  owner_id: number;
  garage_id: number;
  rating: number;
  comments: string;
  created_at: string;
}

export interface ServiceHistoryRecord {
  id: number;
  vehicle_id: number;
  service_date: string;
  description: string;
  cost: number;
  garage_id: number | null;
  created_at: string;
}

export interface AnalyticsResult {
  summary: {
    total: number;
    pending: number;
    in_progress: number;
    completed: number;
    cancelled: number;
  };
  paid_revenue: number;
  paid_invoice_count: number;
  monthly_trends: Array<{
    month: string;
    bookings: number;
    completed: number;
    month_revenue: number;
  }>;
  garage_performance: Array<{
    garage_id: number;
    garage_name: string;
    total_bookings: number;
    completed_bookings: number;
    paid_revenue: number;
  }>;
}

export function nowSql(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

export function futureSql(hours: number): string {
  return new Date(Date.now() + hours * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19);
}

export function todayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function toPublicUser(u: UserRecord): PublicUser {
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

function createInitialPortalState(): Record<string, unknown> {
  return {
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
}

function mergeUserIntoState(state: Record<string, unknown>, user: PublicUser): Record<string, unknown> {
  const next = { ...state };
  const list = Array.isArray(next.users) ? [...(next.users as Array<Record<string, unknown>>)] : [];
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
  next.users = list;
  return next;
}

export interface DataStore {
  readonly mode: 'tidb' | 'memory';
  init(): Promise<void>;
  ping(): Promise<boolean>;

  // Sessions
  getSession(sid: string): Promise<{ user: PublicUser; csrfToken: string | null } | null>;
  saveSession(sid: string, user: PublicUser, csrfToken?: string | null): Promise<void>;
  setSessionCsrf(sid: string, csrfToken: string): Promise<void>;
  deleteSession(sid: string): Promise<void>;

  // Users & Garage profile
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: number): Promise<UserRecord | null>;
  createUser(input: {
    name: string;
    email: string;
    passwordHash: string;
    role: Role;
    phone: string;
    city: string;
    garage_name: string;
  }): Promise<UserRecord>;
  updateGarageProfile(
    id: number,
    input: { name: string; garageName: string; phone: string; city: string }
  ): Promise<UserRecord | null>;

  // Portal State
  getPortalState(): Promise<{ state: Record<string, unknown>; updated_at: string }>;
  savePortalState(state: Record<string, unknown>): Promise<string>;
  syncUserToPortalState(user: PublicUser): Promise<void>;
  syncGarageToPortalState(
    id: number,
    input: { name: string; garageName: string; phone: string; city: string }
  ): Promise<void>;

  // Vehicles
  listVehicles(filter: { ownerId?: number; id?: number }): Promise<EnrichedVehicle[]>;
  findVehicleById(id: number): Promise<VehicleRecord | null>;
  findVehicleByRegNumber(regNumber: string): Promise<VehicleRecord | null>;
  createVehicle(input: Omit<VehicleRecord, 'id' | 'created_at'>): Promise<EnrichedVehicle>;
  deleteVehicle(id: number, ownerId?: number): Promise<boolean>;
  updateVehicleLastServiceDate(vehicleId: number, dateStr: string): Promise<void>;

  // Bookings
  listBookings(filter: { ownerId?: number; garageId?: number }): Promise<EnrichedBooking[]>;
  findBookingById(id: number): Promise<BookingRecord | null>;
  hasBookingConflict(garageId: number, slotDatetime: string): Promise<boolean>;
  createBooking(input: Omit<BookingRecord, 'id' | 'created_at'>): Promise<BookingRecord>;
  updateBookingStatus(
    id: number,
    status: BookingRecord['status'],
    workflowStage: string,
    markCompleted?: boolean
  ): Promise<boolean>;

  // Invoices
  listInvoices(filter: { ownerId?: number; garageId?: number }): Promise<EnrichedInvoice[]>;
  findInvoiceById(id: number): Promise<InvoiceRecord | null>;
  findInvoiceForOwner(invoiceId: number, ownerId: number): Promise<InvoiceRecord | null>;
  hasInvoiceForBooking(bookingId: number): Promise<boolean>;
  createInvoice(input: {
    booking_id: number;
    amount: number;
    items: Array<{ description: string; type: string; qty: number; rate: number }>;
  }): Promise<InvoiceRecord>;
  submitInvoiceUtr(invoiceId: number, utr: string, method: string): Promise<void>;
  verifyInvoicePayment(invoiceId: number, verified: boolean, method?: string | null): Promise<void>;

  // Garage Staff
  listGarageStaff(garageId: number): Promise<GarageStaffRecord[]>;
  findGarageIdForStaffEmail(email: string): Promise<number>;
  hasDuplicateStaffEmail(garageId: number, email: string, excludeId: number): Promise<boolean>;
  createGarageStaff(input: Omit<GarageStaffRecord, 'id' | 'created_at'>): Promise<number>;
  updateGarageStaff(
    id: number,
    garageId: number,
    input: {
      full_name: string;
      email: string;
      phone: string;
      designation: string;
      status: 'Active' | 'Inactive';
    }
  ): Promise<boolean>;
  deleteGarageStaff(id: number, garageId: number): Promise<boolean>;

  // Analytics
  getAnalytics(role: Role, garageId: number): Promise<AnalyticsResult>;

  // Reminders
  listReminders(ownerId: number): Promise<EnrichedReminder[]>;
  markReminderSent(id: number, ownerId?: number): Promise<boolean>;

  // Feedback
  listFeedback(filter: { ownerId?: number; garageId?: number }): Promise<FeedbackRecord[]>;
  hasFeedbackForBooking(bookingId: number): Promise<boolean>;
  createFeedback(input: Omit<FeedbackRecord, 'id' | 'created_at'>): Promise<number>;

  // Service History
  listServiceHistory(vehicleId: number): Promise<ServiceHistoryRecord[]>;
  createServiceHistory(input: Omit<ServiceHistoryRecord, 'id' | 'created_at'>): Promise<number>;
}

// ============================================================
// TiDB (MySQL-compatible) Store
// ============================================================
interface TiDbConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  ssl?: mysql.SslOptions;
}

const SYSTEM_DATABASES = new Set([
  'mysql',
  'sys',
  'information_schema',
  'performance_schema',
  'metrics_schema',
]);

function cleanEnv(value: string | undefined): string {
  return (value || '').trim().replace(/^['"]|['"]$/g, '').trim();
}

function parseTiDbConfig(): TiDbConfig | null {
  const rawUrl = cleanEnv(process.env.TIDB_URL || process.env.DATABASE_URL);
  const rawHost = cleanEnv(process.env.TIDB_HOST);

  if (!rawUrl && !rawHost) return null;

  let host = rawHost;
  let port = Number(cleanEnv(process.env.TIDB_PORT) || 4000) || 4000;
  let user = cleanEnv(process.env.TIDB_USER);
  let password = process.env.TIDB_PASSWORD || '';
  let database = cleanEnv(process.env.TIDB_DATABASE) || 'autocare';
  let sslDisabled = cleanEnv(process.env.TIDB_SSL).toLowerCase() === 'false';

  if (rawUrl) {
    const parsed = new URL(rawUrl);
    host = parsed.hostname;
    port = Number(parsed.port || 4000) || 4000;
    user = decodeURIComponent(parsed.username || user);
    password = decodeURIComponent(parsed.password || password);
    const dbPath = parsed.pathname.replace(/^\/+/, '').trim();
    if (dbPath) database = dbPath;
    const sslParam = parsed.searchParams.get('ssl') || parsed.searchParams.get('sslmode') || '';
    if (sslParam === 'false' || sslParam === 'disable') {
      sslDisabled = true;
    }
  } else if (/^mysqls?:\/\//i.test(host) || /^https?:\/\//i.test(host)) {
    const parsed = new URL(host);
    host = parsed.hostname;
    if (parsed.port) port = Number(parsed.port) || port;
  } else if (host.includes(':')) {
    const [h, p] = host.split(':');
    host = h.trim();
    if (p && Number(p)) port = Number(p);
  }

  if (!host || !user) {
    throw new Error('TiDB configuration is incomplete. Provide TIDB_HOST + TIDB_USER + TIDB_PASSWORD (or TIDB_URL).');
  }

  if (!/^[a-zA-Z0-9_-]+$/.test(database)) {
    console.warn(`[AutoCare] Unsupported TIDB_DATABASE value; defaulting to "test".`);
    database = 'test';
  }

  if (SYSTEM_DATABASES.has(database.toLowerCase())) {
    console.warn(`[AutoCare] Ignoring system database "${database}"; targeting "autocare" instead.`);
    database = 'autocare';
  }

  const caCert = process.env.TIDB_CA_CERT
    ? process.env.TIDB_CA_CERT.replace(/\\n/g, '\n')
    : undefined;

  const ssl: mysql.SslOptions | undefined = sslDisabled
    ? undefined
    : {
        minVersion: 'TLSv1.2',
        rejectUnauthorized: true,
        ...(caCert ? { ca: caCert } : {}),
      };

  return { host, port, user, password, database, ssl };
}

class TiDbStore implements DataStore {
  readonly mode = 'tidb' as const;
  private pool!: Pool;
  private config: TiDbConfig;

  constructor(config: TiDbConfig) {
    this.config = config;
  }

  private async ensureDatabaseExists(dbName: string): Promise<void> {
    let bootstrapConn: mysql.Connection | null = null;
    try {
      bootstrapConn = await mysql.createConnection({
        host: this.config.host,
        port: this.config.port,
        user: this.config.user,
        password: this.config.password,
        ssl: this.config.ssl,
        connectTimeout: 15000,
      });
      await bootstrapConn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\``);
    } finally {
      if (bootstrapConn) {
        await bootstrapConn.end().catch(() => {});
      }
    }
  }

  private createPoolForDb(dbName: string): Pool {
    return mysql.createPool({
      host: this.config.host,
      port: this.config.port,
      user: this.config.user,
      password: this.config.password,
      database: dbName,
      ssl: this.config.ssl,
      connectTimeout: 15000,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      dateStrings: true,
      enableKeepAlive: true,
      keepAliveInitialDelay: 10000,
    });
  }

  async init(): Promise<void> {
    const candidates = this.config.database === 'test' ? ['test'] : [this.config.database, 'test'];
    let lastError: unknown = null;

    for (const dbName of candidates) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const candidatePool = this.createPoolForDb(dbName);
        try {
          this.pool = candidatePool;
          await this.createSchema();
          await this.seedDefaults();
          this.config.database = dbName;
          console.log(`[AutoCare] Connected to TiDB database "${dbName}".`);
          return;
        } catch (err) {
          lastError = err;
          await candidatePool.end().catch(() => {});
          const msg = err instanceof Error ? err.message : String(err);

          // If target database does not exist yet, create it and retry immediately
          if (/Unknown database/i.test(msg) && attempt === 0) {
            await this.ensureDatabaseExists(dbName).catch(() => {});
            continue;
          }

          // Retry once if TiDB Serverless cluster is waking up from idle
          if (/ETIMEDOUT|ECONNRESET|PROTOCOL_CONNECTION_LOST/i.test(msg) && attempt === 0) {
            await new Promise((r) => setTimeout(r, 1500));
            continue;
          }

          // Only try fallback database ('test') if failure was DB-access/DDL related
          if (!/database|CREATE command denied|Access denied.*to database/i.test(msg)) {
            throw err;
          }
          break;
        }
      }
    }

    throw lastError instanceof Error ? lastError : new Error('Failed to initialize TiDB schema.');
  }

  private async createSchema(): Promise<void> {
    const tables: Array<[string, string]> = [
      [
        'users',
        `CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        email VARCHAR(190) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        role VARCHAR(32) NOT NULL DEFAULT 'owner',
        phone VARCHAR(40) NOT NULL DEFAULT '',
        city VARCHAR(120) NOT NULL DEFAULT '',
        garage_name VARCHAR(160) NOT NULL DEFAULT '',
        created_at DATETIME NOT NULL
      )`,
      ],
      [
        'vehicles',
        `CREATE TABLE IF NOT EXISTS vehicles (
        id INT AUTO_INCREMENT PRIMARY KEY,
        owner_id INT NOT NULL,
        nickname VARCHAR(120) NOT NULL,
        make VARCHAR(80) NOT NULL,
        model VARCHAR(80) NOT NULL,
        year INT NOT NULL,
        reg_number VARCHAR(40) NOT NULL UNIQUE,
        fuel_type VARCHAR(40) NOT NULL,
        vehicle_type VARCHAR(40) NOT NULL,
        mileage INT NOT NULL DEFAULT 0,
        insurance_expiry DATE NULL,
        last_service_date DATE NULL,
        next_service_date DATE NULL,
        service_interval_days INT NOT NULL DEFAULT 180,
        created_at DATETIME NOT NULL,
        INDEX idx_vehicles_owner (owner_id)
      )`,
      ],
      [
        'bookings',
        `CREATE TABLE IF NOT EXISTS bookings (
        id INT AUTO_INCREMENT PRIMARY KEY,
        vehicle_id INT NOT NULL,
        owner_id INT NOT NULL,
        garage_id INT NOT NULL,
        service_id INT NULL,
        service_name VARCHAR(160) NOT NULL DEFAULT 'General Service',
        slot_datetime DATETIME NOT NULL,
        status VARCHAR(32) NOT NULL DEFAULT 'pending',
        workflow_stage VARCHAR(80) NOT NULL DEFAULT 'Booked',
        completion_email_sent_at DATETIME NULL,
        notes TEXT NOT NULL,
        created_at DATETIME NOT NULL,
        INDEX idx_bookings_owner (owner_id),
        INDEX idx_bookings_garage (garage_id),
        INDEX idx_bookings_vehicle (vehicle_id)
      )`,
      ],
      [
        'invoices',
        `CREATE TABLE IF NOT EXISTS invoices (
        id INT AUTO_INCREMENT PRIMARY KEY,
        booking_id INT NOT NULL UNIQUE,
        amount DECIMAL(12,2) NOT NULL,
        pdf_path VARCHAR(255) NULL,
        generated_on DATETIME NOT NULL,
        payment_status VARCHAR(32) NOT NULL DEFAULT 'pending',
        paid_at DATETIME NULL,
        payment_method VARCHAR(80) NULL,
        payment_reference VARCHAR(120) NULL,
        payment_submitted_at DATETIME NULL
      )`,
      ],
      [
        'invoice_items',
        `CREATE TABLE IF NOT EXISTS invoice_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        invoice_id INT NOT NULL,
        description VARCHAR(255) NOT NULL,
        item_type VARCHAR(60) NOT NULL DEFAULT 'Service',
        quantity INT NOT NULL DEFAULT 1,
        rate DECIMAL(12,2) NOT NULL DEFAULT 0,
        line_total DECIMAL(12,2) NOT NULL DEFAULT 0,
        INDEX idx_invoice_items_invoice (invoice_id)
      )`,
      ],
      [
        'garage_staff',
        `CREATE TABLE IF NOT EXISTS garage_staff (
        id INT AUTO_INCREMENT PRIMARY KEY,
        garage_id INT NOT NULL,
        full_name VARCHAR(120) NOT NULL,
        email VARCHAR(190) NOT NULL,
        phone VARCHAR(40) NOT NULL,
        designation VARCHAR(120) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'Active',
        created_at DATETIME NOT NULL,
        UNIQUE KEY uniq_garage_staff_email (garage_id, email)
      )`,
      ],
      [
        'reminders',
        `CREATE TABLE IF NOT EXISTS reminders (
        id INT AUTO_INCREMENT PRIMARY KEY,
        vehicle_id INT NOT NULL,
        due_date DATE NOT NULL,
        sent TINYINT(1) NOT NULL DEFAULT 0,
        channel VARCHAR(20) NOT NULL DEFAULT 'email',
        created_at DATETIME NOT NULL,
        INDEX idx_reminders_vehicle (vehicle_id)
      )`,
      ],
      [
        'feedback',
        `CREATE TABLE IF NOT EXISTS feedback (
        id INT AUTO_INCREMENT PRIMARY KEY,
        booking_id INT NOT NULL UNIQUE,
        owner_id INT NOT NULL,
        garage_id INT NOT NULL,
        rating TINYINT NOT NULL,
        comments TEXT NOT NULL,
        created_at DATETIME NOT NULL
      )`,
      ],
      [
        'service_history',
        `CREATE TABLE IF NOT EXISTS service_history (
        id INT AUTO_INCREMENT PRIMARY KEY,
        vehicle_id INT NOT NULL,
        service_date DATE NOT NULL,
        description TEXT NOT NULL,
        cost DECIMAL(12,2) NOT NULL DEFAULT 0,
        garage_id INT NULL,
        created_at DATETIME NOT NULL,
        INDEX idx_service_history_vehicle (vehicle_id)
      )`,
      ],
      [
        'portal_state',
        `CREATE TABLE IF NOT EXISTS portal_state (
        id INT PRIMARY KEY,
        state_json LONGTEXT NOT NULL,
        updated_at DATETIME NOT NULL
      )`,
      ],
      [
        'sessions',
        `CREATE TABLE IF NOT EXISTS sessions (
        sid VARCHAR(96) PRIMARY KEY,
        user_json LONGTEXT NOT NULL,
        csrf_token VARCHAR(128) NULL,
        expires_at DATETIME NOT NULL
      )`,
      ],
    ];

    for (const [tableName, sql] of tables) {
      try {
        await this.pool.execute(sql);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('CREATE command denied')) {
          await this.pool.execute(`SELECT 1 FROM \`${tableName}\` LIMIT 1`);
        } else {
          throw err;
        }
      }
    }
  }

  private async seedDefaults(): Promise<void> {
    const defaultHash = bcrypt.hashSync('12345678', 10);
    const now = nowSql();

    await this.pool.execute(
      `INSERT IGNORE INTO users (id, name, email, password_hash, role, phone, city, garage_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [1, 'Pravin Wandekar', 'pravinwandekar9@gmail.com', defaultHash, 'admin', '', '', '', now]
    );
    await this.pool.execute(
      `INSERT IGNORE INTO users (id, name, email, password_hash, role, phone, city, garage_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [2, 'Omkar Aher', 'omkaraher2004@gmail.com', defaultHash, 'garage', '+91 98765 43210', 'Mumbai, Maharashtra', 'AutoCare Garage', now]
    );

    const [portalRows] = await this.pool.execute<RowDataPacket[]>('SELECT id FROM portal_state WHERE id = 1');
    if (portalRows.length === 0) {
      await this.pool.execute(
        'INSERT IGNORE INTO portal_state (id, state_json, updated_at) VALUES (1, ?, ?)',
        [JSON.stringify(createInitialPortalState()), now]
      );
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.execute('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  // Sessions
  async getSession(sid: string): Promise<{ user: PublicUser; csrfToken: string | null } | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT user_json, csrf_token, expires_at FROM sessions WHERE sid = ? LIMIT 1',
      [sid]
    );
    if (rows.length === 0) return null;
    const row = rows[0];
    if (String(row.expires_at) <= nowSql()) {
      await this.pool.execute('DELETE FROM sessions WHERE sid = ?', [sid]).catch(() => {});
      return null;
    }
    return {
      user: JSON.parse(String(row.user_json)) as PublicUser,
      csrfToken: row.csrf_token ? String(row.csrf_token) : null,
    };
  }

  async saveSession(sid: string, user: PublicUser, csrfToken?: string | null): Promise<void> {
    const expires = futureSql(24 * 7);
    await this.pool.execute(
      `INSERT INTO sessions (sid, user_json, csrf_token, expires_at)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE user_json = VALUES(user_json), expires_at = VALUES(expires_at)`,
      [sid, JSON.stringify(user), csrfToken ?? null, expires]
    );
  }

  async setSessionCsrf(sid: string, csrfToken: string): Promise<void> {
    await this.pool.execute('UPDATE sessions SET csrf_token = ? WHERE sid = ?', [csrfToken, sid]);
  }

  async deleteSession(sid: string): Promise<void> {
    await this.pool.execute('DELETE FROM sessions WHERE sid = ?', [sid]);
  }

  // Users
  private mapUserRow(r: RowDataPacket): UserRecord {
    return {
      id: Number(r.id),
      name: String(r.name),
      email: String(r.email),
      passwordHash: String(r.password_hash),
      role: String(r.role) as Role,
      phone: String(r.phone || ''),
      city: String(r.city || ''),
      garage_name: String(r.garage_name || ''),
      created_at: String(r.created_at),
    };
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1',
      [email.toLowerCase()]
    );
    return rows.length ? this.mapUserRow(rows[0]) : null;
  }

  async findUserById(id: number): Promise<UserRecord | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT * FROM users WHERE id = ? LIMIT 1',
      [id]
    );
    return rows.length ? this.mapUserRow(rows[0]) : null;
  }

  async createUser(input: {
    name: string;
    email: string;
    passwordHash: string;
    role: Role;
    phone: string;
    city: string;
    garage_name: string;
  }): Promise<UserRecord> {
    const now = nowSql();
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO users (name, email, password_hash, role, phone, city, garage_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.name,
        input.email.toLowerCase(),
        input.passwordHash,
        input.role,
        input.phone,
        input.city,
        input.garage_name,
        now,
      ]
    );
    return {
      id: result.insertId,
      name: input.name,
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash,
      role: input.role,
      phone: input.phone,
      city: input.city,
      garage_name: input.garage_name,
      created_at: now,
    };
  }

  async updateGarageProfile(
    id: number,
    input: { name: string; garageName: string; phone: string; city: string }
  ): Promise<UserRecord | null> {
    await this.pool.execute(
      `UPDATE users SET name = ?, garage_name = ?, phone = ?, city = ? WHERE id = ? AND role = 'garage'`,
      [input.name, input.garageName, input.phone, input.city, id]
    );
    return this.findUserById(id);
  }

  // Portal State
  async getPortalState(): Promise<{ state: Record<string, unknown>; updated_at: string }> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT state_json, updated_at FROM portal_state WHERE id = 1 LIMIT 1'
    );
    if (!rows.length) {
      const initial = createInitialPortalState();
      const updated = await this.savePortalState(initial);
      return { state: initial, updated_at: updated };
    }
    return {
      state: JSON.parse(String(rows[0].state_json)) as Record<string, unknown>,
      updated_at: String(rows[0].updated_at),
    };
  }

  async savePortalState(state: Record<string, unknown>): Promise<string> {
    const now = nowSql();
    await this.pool.execute(
      `INSERT INTO portal_state (id, state_json, updated_at)
       VALUES (1, ?, ?)
       ON DUPLICATE KEY UPDATE state_json = VALUES(state_json), updated_at = VALUES(updated_at)`,
      [JSON.stringify(state), now]
    );
    return now;
  }

  async syncUserToPortalState(user: PublicUser): Promise<void> {
    const { state } = await this.getPortalState();
    const updated = mergeUserIntoState(state, user);
    await this.savePortalState(updated);
  }

  async syncGarageToPortalState(
    id: number,
    input: { name: string; garageName: string; phone: string; city: string }
  ): Promise<void> {
    const { state } = await this.getPortalState();
    const garages = Array.isArray(state.garages) ? [...(state.garages as Array<Record<string, unknown>>)] : [];
    const entry = garages.find((g) => String(g.id) === String(id));
    if (entry) {
      entry.name = input.garageName;
      entry.owner = input.name;
      entry.phone = input.phone;
      entry.location = input.city;
      entry.address = input.city;
    }
    state.garages = garages;
    await this.savePortalState(state);
  }

  // Vehicles
  private mapVehicleRow(r: RowDataPacket): EnrichedVehicle {
    return {
      id: Number(r.id),
      owner_id: Number(r.owner_id),
      nickname: String(r.nickname),
      make: String(r.make),
      model: String(r.model),
      year: Number(r.year),
      reg_number: String(r.reg_number),
      fuel_type: String(r.fuel_type),
      vehicle_type: String(r.vehicle_type),
      mileage: Number(r.mileage || 0),
      insurance_expiry: r.insurance_expiry ? String(r.insurance_expiry) : null,
      last_service_date: r.last_service_date ? String(r.last_service_date) : null,
      next_service_date: r.next_service_date ? String(r.next_service_date) : null,
      service_interval_days: Number(r.service_interval_days || 180),
      created_at: String(r.created_at),
      owner_email: String(r.owner_email || '').toLowerCase(),
      owner_name: String(r.owner_name || ''),
    };
  }

  async listVehicles(filter: { ownerId?: number; id?: number }): Promise<EnrichedVehicle[]> {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filter.ownerId && filter.ownerId > 0) {
      clauses.push('v.owner_id = ?');
      params.push(filter.ownerId);
    }
    if (filter.id && filter.id > 0) {
      clauses.push('v.id = ?');
      params.push(filter.id);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT v.*, u.email AS owner_email, u.name AS owner_name
       FROM vehicles v
       LEFT JOIN users u ON u.id = v.owner_id
       ${where}
       ORDER BY v.id DESC`,
      params
    );
    return rows.map((r) => this.mapVehicleRow(r));
  }

  async findVehicleById(id: number): Promise<VehicleRecord | null> {
    const rows = await this.listVehicles({ id });
    return rows.length ? rows[0] : null;
  }

  async findVehicleByRegNumber(regNumber: string): Promise<VehicleRecord | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT v.*, u.email AS owner_email, u.name AS owner_name
       FROM vehicles v
       LEFT JOIN users u ON u.id = v.owner_id
       WHERE UPPER(v.reg_number) = ? LIMIT 1`,
      [regNumber.toUpperCase()]
    );
    return rows.length ? this.mapVehicleRow(rows[0]) : null;
  }

  async createVehicle(input: Omit<VehicleRecord, 'id' | 'created_at'>): Promise<EnrichedVehicle> {
    const now = nowSql();
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO vehicles (
        owner_id, nickname, make, model, year, reg_number, fuel_type, vehicle_type,
        mileage, insurance_expiry, last_service_date, next_service_date, service_interval_days, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.owner_id,
        input.nickname,
        input.make,
        input.model,
        input.year,
        input.reg_number.toUpperCase(),
        input.fuel_type,
        input.vehicle_type,
        input.mileage,
        input.insurance_expiry,
        input.last_service_date,
        input.next_service_date,
        input.service_interval_days,
        now,
      ]
    );
    const created = await this.listVehicles({ id: result.insertId });
    return created[0];
  }

  async deleteVehicle(id: number, ownerId?: number): Promise<boolean> {
    if (ownerId && ownerId > 0) {
      const [result] = await this.pool.execute<ResultSetHeader>(
        'DELETE FROM vehicles WHERE id = ? AND owner_id = ?',
        [id, ownerId]
      );
      return result.affectedRows > 0;
    }
    const [result] = await this.pool.execute<ResultSetHeader>('DELETE FROM vehicles WHERE id = ?', [id]);
    return result.affectedRows > 0;
  }

  async updateVehicleLastServiceDate(vehicleId: number, dateStr: string): Promise<void> {
    await this.pool.execute('UPDATE vehicles SET last_service_date = ? WHERE id = ?', [dateStr, vehicleId]);
  }

  // Bookings
  private mapBookingRow(r: RowDataPacket): EnrichedBooking {
    return {
      id: Number(r.id),
      vehicle_id: Number(r.vehicle_id),
      owner_id: Number(r.owner_id),
      garage_id: Number(r.garage_id),
      service_id: r.service_id != null ? Number(r.service_id) : null,
      service_name: String(r.service_name || 'General Service'),
      slot_datetime: String(r.slot_datetime),
      status: String(r.status) as BookingRecord['status'],
      workflow_stage: String(r.workflow_stage || ''),
      completion_email_sent_at: r.completion_email_sent_at ? String(r.completion_email_sent_at) : null,
      notes: String(r.notes || ''),
      created_at: String(r.created_at),
      reg_number: String(r.reg_number || ''),
      nickname: String(r.nickname || ''),
      make: String(r.make || ''),
      model: String(r.model || ''),
      owner_name: String(r.owner_name || ''),
      owner_email: String(r.owner_email || ''),
      owner_phone: String(r.owner_phone || ''),
      garage_name: String(r.garage_name || 'AutoCare Garage'),
    };
  }

  async listBookings(filter: { ownerId?: number; garageId?: number }): Promise<EnrichedBooking[]> {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    let orderBy = 'b.slot_datetime DESC';
    if (filter.ownerId && filter.ownerId > 0) {
      clauses.push('b.owner_id = ?');
      params.push(filter.ownerId);
    } else if (filter.garageId && filter.garageId > 0) {
      clauses.push('b.garage_id = ?');
      params.push(filter.garageId);
      orderBy = 'b.slot_datetime ASC';
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT b.*,
              v.reg_number, v.nickname, v.make, v.model,
              ou.name AS owner_name, ou.email AS owner_email, ou.phone AS owner_phone,
              COALESCE(NULLIF(gu.garage_name, ''), gu.name, 'AutoCare Garage') AS garage_name
       FROM bookings b
       LEFT JOIN vehicles v ON v.id = b.vehicle_id
       LEFT JOIN users ou ON ou.id = b.owner_id
       LEFT JOIN users gu ON gu.id = b.garage_id
       ${where}
       ORDER BY ${orderBy}`,
      params
    );
    return rows.map((r) => this.mapBookingRow(r));
  }

  async findBookingById(id: number): Promise<BookingRecord | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM bookings WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) return null;
    const r = rows[0];
    return {
      id: Number(r.id),
      vehicle_id: Number(r.vehicle_id),
      owner_id: Number(r.owner_id),
      garage_id: Number(r.garage_id),
      service_id: r.service_id != null ? Number(r.service_id) : null,
      service_name: String(r.service_name || 'General Service'),
      slot_datetime: String(r.slot_datetime),
      status: String(r.status) as BookingRecord['status'],
      workflow_stage: String(r.workflow_stage || ''),
      completion_email_sent_at: r.completion_email_sent_at ? String(r.completion_email_sent_at) : null,
      notes: String(r.notes || ''),
      created_at: String(r.created_at),
    };
  }

  async hasBookingConflict(garageId: number, slotDatetime: string): Promise<boolean> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT id FROM bookings WHERE garage_id = ? AND slot_datetime = ? AND status <> 'cancelled' LIMIT 1`,
      [garageId, slotDatetime]
    );
    return rows.length > 0;
  }

  async createBooking(input: Omit<BookingRecord, 'id' | 'created_at'>): Promise<BookingRecord> {
    const now = nowSql();
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO bookings (
        vehicle_id, owner_id, garage_id, service_id, service_name, slot_datetime,
        status, workflow_stage, completion_email_sent_at, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.vehicle_id,
        input.owner_id,
        input.garage_id,
        input.service_id,
        input.service_name,
        input.slot_datetime,
        input.status,
        input.workflow_stage,
        input.completion_email_sent_at,
        input.notes,
        now,
      ]
    );
    return { ...input, id: result.insertId, created_at: now };
  }

  async updateBookingStatus(
    id: number,
    status: BookingRecord['status'],
    workflowStage: string,
    markCompleted = false
  ): Promise<boolean> {
    if (markCompleted) {
      const [res] = await this.pool.execute<ResultSetHeader>(
        `UPDATE bookings
         SET status = ?, workflow_stage = ?, completion_email_sent_at = COALESCE(completion_email_sent_at, ?)
         WHERE id = ?`,
        [status, workflowStage, nowSql(), id]
      );
      return res.affectedRows > 0;
    }
    const [res] = await this.pool.execute<ResultSetHeader>(
      'UPDATE bookings SET status = ?, workflow_stage = ? WHERE id = ?',
      [status, workflowStage, id]
    );
    return res.affectedRows > 0;
  }

  // Invoices
  async listInvoices(filter: { ownerId?: number; garageId?: number }): Promise<EnrichedInvoice[]> {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filter.ownerId && filter.ownerId > 0) {
      clauses.push('b.owner_id = ?');
      params.push(filter.ownerId);
    } else if (filter.garageId && filter.garageId > 0) {
      clauses.push('b.garage_id = ?');
      params.push(filter.garageId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT i.*,
              b.owner_id, b.garage_id, b.vehicle_id, b.slot_datetime,
              v.reg_number, v.nickname, v.make, v.model,
              ou.name AS owner_name, ou.email AS owner_email,
              COALESCE(NULLIF(gu.garage_name, ''), gu.name, 'AutoCare Garage') AS garage_name
       FROM invoices i
       INNER JOIN bookings b ON b.id = i.booking_id
       LEFT JOIN vehicles v ON v.id = b.vehicle_id
       LEFT JOIN users ou ON ou.id = b.owner_id
       LEFT JOIN users gu ON gu.id = b.garage_id
       ${where}
       ORDER BY i.generated_on DESC`,
      params
    );

    if (!rows.length) return [];

    const invoiceIds = rows.map((r) => Number(r.id));
    const placeholders = invoiceIds.map(() => '?').join(',');
    const [itemRows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT * FROM invoice_items WHERE invoice_id IN (${placeholders}) ORDER BY id ASC`,
      invoiceIds
    );
    const itemsByInvoice = new Map<number, EnrichedInvoice['items']>();
    for (const it of itemRows) {
      const invId = Number(it.invoice_id);
      const arr = itemsByInvoice.get(invId) || [];
      arr.push({
        description: String(it.description),
        type: String(it.item_type || 'Service'),
        qty: Number(it.quantity || 1),
        rate: Number(it.rate || 0),
        amount: Number(it.line_total || 0),
      });
      itemsByInvoice.set(invId, arr);
    }

    return rows.map((r) => ({
      id: Number(r.id),
      booking_id: Number(r.booking_id),
      amount: Number(r.amount),
      pdf_path: r.pdf_path ? String(r.pdf_path) : null,
      generated_on: String(r.generated_on),
      payment_status: (String(r.payment_status || 'pending') as InvoiceRecord['payment_status']),
      paid_at: r.paid_at ? String(r.paid_at) : null,
      payment_method: r.payment_method ? String(r.payment_method) : null,
      payment_reference: r.payment_reference ? String(r.payment_reference) : null,
      payment_submitted_at: r.payment_submitted_at ? String(r.payment_submitted_at) : null,
      owner_id: Number(r.owner_id),
      garage_id: Number(r.garage_id),
      vehicle_id: Number(r.vehicle_id),
      slot_datetime: String(r.slot_datetime || ''),
      reg_number: String(r.reg_number || ''),
      nickname: String(r.nickname || ''),
      make: String(r.make || ''),
      model: String(r.model || ''),
      owner_name: String(r.owner_name || ''),
      owner_email: String(r.owner_email || ''),
      garage_name: String(r.garage_name || 'AutoCare Garage'),
      items: itemsByInvoice.get(Number(r.id)) || [],
    }));
  }

  private mapInvoiceRow(r: RowDataPacket): InvoiceRecord {
    return {
      id: Number(r.id),
      booking_id: Number(r.booking_id),
      amount: Number(r.amount),
      pdf_path: r.pdf_path ? String(r.pdf_path) : null,
      generated_on: String(r.generated_on),
      payment_status: String(r.payment_status || 'pending') as InvoiceRecord['payment_status'],
      paid_at: r.paid_at ? String(r.paid_at) : null,
      payment_method: r.payment_method ? String(r.payment_method) : null,
      payment_reference: r.payment_reference ? String(r.payment_reference) : null,
      payment_submitted_at: r.payment_submitted_at ? String(r.payment_submitted_at) : null,
    };
  }

  async findInvoiceById(id: number): Promise<InvoiceRecord | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM invoices WHERE id = ? LIMIT 1', [id]);
    return rows.length ? this.mapInvoiceRow(rows[0]) : null;
  }

  async findInvoiceForOwner(invoiceId: number, ownerId: number): Promise<InvoiceRecord | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT i.* FROM invoices i
       INNER JOIN bookings b ON b.id = i.booking_id
       WHERE i.id = ? AND b.owner_id = ? LIMIT 1`,
      [invoiceId, ownerId]
    );
    return rows.length ? this.mapInvoiceRow(rows[0]) : null;
  }

  async hasInvoiceForBooking(bookingId: number): Promise<boolean> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT id FROM invoices WHERE booking_id = ? LIMIT 1',
      [bookingId]
    );
    return rows.length > 0;
  }

  async createInvoice(input: {
    booking_id: number;
    amount: number;
    items: Array<{ description: string; type: string; qty: number; rate: number }>;
  }): Promise<InvoiceRecord> {
    const now = nowSql();
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const [result] = await conn.execute<ResultSetHeader>(
        `INSERT INTO invoices (booking_id, amount, pdf_path, generated_on, payment_status)
         VALUES (?, ?, NULL, ?, 'pending')`,
        [input.booking_id, input.amount, now]
      );
      const invoiceId = result.insertId;
      for (const it of input.items) {
        const desc = String(it?.description || '').trim();
        if (!desc) continue;
        const type = String(it?.type || 'Service').trim();
        const qty = Math.max(1, Number(it?.qty || 1));
        const rate = Math.max(0, Number(it?.rate || 0));
        await conn.execute(
          `INSERT INTO invoice_items (invoice_id, description, item_type, quantity, rate, line_total)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [invoiceId, desc, type, qty, rate, qty * rate]
        );
      }
      await conn.commit();
      return {
        id: invoiceId,
        booking_id: input.booking_id,
        amount: input.amount,
        pdf_path: null,
        generated_on: now,
        payment_status: 'pending',
        paid_at: null,
        payment_method: null,
        payment_reference: null,
        payment_submitted_at: null,
      };
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
  }

  async submitInvoiceUtr(invoiceId: number, utr: string, method: string): Promise<void> {
    await this.pool.execute(
      `UPDATE invoices
       SET payment_status = 'pending_verification',
           payment_reference = ?,
           payment_method = ?,
           payment_submitted_at = ?
       WHERE id = ?`,
      [utr, method, nowSql(), invoiceId]
    );
  }

  async verifyInvoicePayment(invoiceId: number, verified: boolean, method?: string | null): Promise<void> {
    if (verified) {
      await this.pool.execute(
        `UPDATE invoices
         SET payment_status = 'paid',
             paid_at = ?,
             payment_method = COALESCE(?, payment_method, 'UPI QR')
         WHERE id = ?`,
        [nowSql(), method || null, invoiceId]
      );
    } else {
      await this.pool.execute(
        `UPDATE invoices SET payment_status = 'pending', paid_at = NULL WHERE id = ?`,
        [invoiceId]
      );
    }
  }

  // Garage Staff
  async listGarageStaff(garageId: number): Promise<GarageStaffRecord[]> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT * FROM garage_staff WHERE garage_id = ? ORDER BY id DESC',
      [garageId]
    );
    return rows.map((r) => ({
      id: Number(r.id),
      garage_id: Number(r.garage_id),
      full_name: String(r.full_name),
      email: String(r.email),
      phone: String(r.phone),
      designation: String(r.designation),
      status: (String(r.status) === 'Inactive' ? 'Inactive' : 'Active'),
      created_at: String(r.created_at),
    }));
  }

  async findGarageIdForStaffEmail(email: string): Promise<number> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT garage_id FROM garage_staff WHERE LOWER(email) = ? LIMIT 1',
      [email.toLowerCase()]
    );
    return rows.length ? Number(rows[0].garage_id) : 0;
  }

  async hasDuplicateStaffEmail(garageId: number, email: string, excludeId: number): Promise<boolean> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT id FROM garage_staff WHERE garage_id = ? AND LOWER(email) = ? AND id <> ? LIMIT 1',
      [garageId, email.toLowerCase(), excludeId]
    );
    return rows.length > 0;
  }

  async createGarageStaff(input: Omit<GarageStaffRecord, 'id' | 'created_at'>): Promise<number> {
    const [res] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO garage_staff (garage_id, full_name, email, phone, designation, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [input.garage_id, input.full_name, input.email.toLowerCase(), input.phone, input.designation, input.status, nowSql()]
    );
    return res.insertId;
  }

  async updateGarageStaff(
    id: number,
    garageId: number,
    input: {
      full_name: string;
      email: string;
      phone: string;
      designation: string;
      status: 'Active' | 'Inactive';
    }
  ): Promise<boolean> {
    const [res] = await this.pool.execute<ResultSetHeader>(
      `UPDATE garage_staff
       SET full_name = ?, email = ?, phone = ?, designation = ?, status = ?
       WHERE id = ? AND garage_id = ?`,
      [input.full_name, input.email.toLowerCase(), input.phone, input.designation, input.status, id, garageId]
    );
    return res.affectedRows > 0;
  }

  async deleteGarageStaff(id: number, garageId: number): Promise<boolean> {
    const [res] = await this.pool.execute<ResultSetHeader>(
      'DELETE FROM garage_staff WHERE id = ? AND garage_id = ?',
      [id, garageId]
    );
    return res.affectedRows > 0;
  }

  // Analytics
  async getAnalytics(role: Role, garageId: number): Promise<AnalyticsResult> {
    const allBookings = await this.listBookings(garageId > 0 ? { garageId } : {});
    const allInvoices = await this.listInvoices(garageId > 0 ? { garageId } : {});

    const summary = {
      total: allBookings.length,
      pending: allBookings.filter((b) => b.status === 'pending').length,
      in_progress: allBookings.filter((b) => b.status === 'vehicle_received' || b.status === 'in_progress').length,
      completed: allBookings.filter((b) => b.status === 'completed').length,
      cancelled: allBookings.filter((b) => b.status === 'cancelled').length,
    };

    const paidInvoices = allInvoices.filter((i) => i.payment_status === 'paid');
    const paidRevenue = paidInvoices.reduce((sum, i) => sum + Number(i.amount || 0), 0);

    const monthMap = new Map<string, { month: string; bookings: number; completed: number; month_revenue: number }>();
    for (const b of allBookings) {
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

    let garagePerformance: AnalyticsResult['garage_performance'] = [];
    if (role === 'admin') {
      const [garages] = await this.pool.execute<RowDataPacket[]>(
        "SELECT id, name, garage_name FROM users WHERE role = 'garage'"
      );
      garagePerformance = garages
        .map((g) => {
          const gid = Number(g.id);
          const gBookings = allBookings.filter((b) => b.garage_id === gid);
          const gPaidRevenue = paidInvoices
            .filter((i) => i.garage_id === gid)
            .reduce((sum, i) => sum + Number(i.amount || 0), 0);
          return {
            garage_id: gid,
            garage_name: String(g.garage_name || g.name),
            total_bookings: gBookings.length,
            completed_bookings: gBookings.filter((b) => b.status === 'completed').length,
            paid_revenue: gPaidRevenue,
          };
        })
        .sort((a, b) => b.completed_bookings - a.completed_bookings)
        .slice(0, 10);
    }

    return {
      summary,
      paid_revenue: paidRevenue,
      paid_invoice_count: paidInvoices.length,
      monthly_trends: monthlyTrends,
      garage_performance: garagePerformance,
    };
  }

  // Reminders
  async listReminders(ownerId: number): Promise<EnrichedReminder[]> {
    const clause = ownerId > 0 ? 'WHERE v.owner_id = ?' : '';
    const params = ownerId > 0 ? [ownerId] : [];
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT r.*, v.reg_number, v.make, v.model, u.name AS owner_name, u.email AS owner_email
       FROM reminders r
       INNER JOIN vehicles v ON v.id = r.vehicle_id
       LEFT JOIN users u ON u.id = v.owner_id
       ${clause}
       ORDER BY r.due_date ASC`,
      params
    );
    return rows.map((r) => ({
      id: Number(r.id),
      vehicle_id: Number(r.vehicle_id),
      due_date: String(r.due_date),
      sent: Number(r.sent || 0),
      channel: (String(r.channel) === 'sms' ? 'sms' : 'email'),
      created_at: String(r.created_at),
      reg_number: String(r.reg_number || ''),
      make: String(r.make || ''),
      model: String(r.model || ''),
      owner_name: String(r.owner_name || ''),
      owner_email: String(r.owner_email || ''),
    }));
  }

  async markReminderSent(id: number, ownerId?: number): Promise<boolean> {
    if (ownerId && ownerId > 0) {
      const [res] = await this.pool.execute<ResultSetHeader>(
        `UPDATE reminders r
         INNER JOIN vehicles v ON v.id = r.vehicle_id
         SET r.sent = 1
         WHERE r.id = ? AND v.owner_id = ?`,
        [id, ownerId]
      );
      return res.affectedRows > 0;
    }
    const [res] = await this.pool.execute<ResultSetHeader>(
      'UPDATE reminders SET sent = 1 WHERE id = ?',
      [id]
    );
    return res.affectedRows > 0;
  }

  // Feedback
  async listFeedback(filter: { ownerId?: number; garageId?: number }): Promise<FeedbackRecord[]> {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filter.ownerId && filter.ownerId > 0) {
      clauses.push('owner_id = ?');
      params.push(filter.ownerId);
    } else if (filter.garageId && filter.garageId > 0) {
      clauses.push('garage_id = ?');
      params.push(filter.garageId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT * FROM feedback ${where} ORDER BY id DESC`,
      params
    );
    return rows.map((r) => ({
      id: Number(r.id),
      booking_id: Number(r.booking_id),
      owner_id: Number(r.owner_id),
      garage_id: Number(r.garage_id),
      rating: Number(r.rating),
      comments: String(r.comments || ''),
      created_at: String(r.created_at),
    }));
  }

  async hasFeedbackForBooking(bookingId: number): Promise<boolean> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT id FROM feedback WHERE booking_id = ? LIMIT 1',
      [bookingId]
    );
    return rows.length > 0;
  }

  async createFeedback(input: Omit<FeedbackRecord, 'id' | 'created_at'>): Promise<number> {
    const [res] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO feedback (booking_id, owner_id, garage_id, rating, comments, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [input.booking_id, input.owner_id, input.garage_id, input.rating, input.comments, nowSql()]
    );
    return res.insertId;
  }

  // Service History
  async listServiceHistory(vehicleId: number): Promise<ServiceHistoryRecord[]> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT * FROM service_history WHERE vehicle_id = ? ORDER BY service_date DESC',
      [vehicleId]
    );
    return rows.map((r) => ({
      id: Number(r.id),
      vehicle_id: Number(r.vehicle_id),
      service_date: String(r.service_date),
      description: String(r.description || ''),
      cost: Number(r.cost || 0),
      garage_id: r.garage_id != null ? Number(r.garage_id) : null,
      created_at: String(r.created_at),
    }));
  }

  async createServiceHistory(input: Omit<ServiceHistoryRecord, 'id' | 'created_at'>): Promise<number> {
    const [res] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO service_history (vehicle_id, service_date, description, cost, garage_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [input.vehicle_id, input.service_date, input.description, input.cost, input.garage_id, nowSql()]
    );
    return res.insertId;
  }
}

// ============================================================
// In-Memory Fallback Store (used only when TIDB_* env vars are unset)
// ============================================================
class MemoryStore implements DataStore {
  readonly mode = 'memory' as const;
  private users: UserRecord[] = [];
  private vehicles: VehicleRecord[] = [];
  private bookings: BookingRecord[] = [];
  private invoices: InvoiceRecord[] = [];
  private invoiceItems: InvoiceItemRecord[] = [];
  private garageStaff: GarageStaffRecord[] = [];
  private reminders: ReminderRecord[] = [];
  private feedbacks: FeedbackRecord[] = [];
  private serviceHistory: ServiceHistoryRecord[] = [];
  private sessions = new Map<string, { user: PublicUser; csrfToken: string | null }>();
  private portalState: Record<string, unknown> = createInitialPortalState();
  private portalStateUpdatedAt = nowSql();

  private nextUserId = 3;
  private nextVehicleId = 1;
  private nextBookingId = 1;
  private nextInvoiceId = 1;
  private nextInvoiceItemId = 1;
  private nextStaffId = 1;
  private nextFeedbackId = 1;
  private nextHistoryId = 1;

  async init(): Promise<void> {
    const defaultHash = bcrypt.hashSync('12345678', 10);
    const now = nowSql();
    this.users = [
      {
        id: 1,
        name: 'Pravin Wandekar',
        email: 'pravinwandekar9@gmail.com',
        passwordHash: defaultHash,
        role: 'admin',
        phone: '',
        city: '',
        garage_name: '',
        created_at: now,
      },
      {
        id: 2,
        name: 'Omkar Aher',
        email: 'omkaraher2004@gmail.com',
        passwordHash: defaultHash,
        role: 'garage',
        phone: '+91 98765 43210',
        city: 'Mumbai, Maharashtra',
        garage_name: 'AutoCare Garage',
        created_at: now,
      },
    ];
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async getSession(sid: string) {
    return this.sessions.get(sid) || null;
  }

  async saveSession(sid: string, user: PublicUser, csrfToken?: string | null) {
    const existing = this.sessions.get(sid);
    this.sessions.set(sid, { user, csrfToken: csrfToken !== undefined ? csrfToken : existing?.csrfToken || null });
  }

  async setSessionCsrf(sid: string, csrfToken: string) {
    const existing = this.sessions.get(sid);
    if (existing) existing.csrfToken = csrfToken;
  }

  async deleteSession(sid: string) {
    this.sessions.delete(sid);
  }

  async findUserByEmail(email: string) {
    return this.users.find((u) => u.email.toLowerCase() === email.toLowerCase()) || null;
  }

  async findUserById(id: number) {
    return this.users.find((u) => u.id === id) || null;
  }

  async createUser(input: {
    name: string;
    email: string;
    passwordHash: string;
    role: Role;
    phone: string;
    city: string;
    garage_name: string;
  }) {
    const rec: UserRecord = { ...input, id: this.nextUserId++, email: input.email.toLowerCase(), created_at: nowSql() };
    this.users.push(rec);
    return rec;
  }

  async updateGarageProfile(id: number, input: { name: string; garageName: string; phone: string; city: string }) {
    const rec = this.users.find((u) => u.id === id && u.role === 'garage');
    if (!rec) return null;
    rec.name = input.name;
    rec.garage_name = input.garageName;
    rec.phone = input.phone;
    rec.city = input.city;
    return rec;
  }

  async getPortalState() {
    return { state: this.portalState, updated_at: this.portalStateUpdatedAt };
  }

  async savePortalState(state: Record<string, unknown>) {
    this.portalState = state;
    this.portalStateUpdatedAt = nowSql();
    return this.portalStateUpdatedAt;
  }

  async syncUserToPortalState(user: PublicUser) {
    this.portalState = mergeUserIntoState(this.portalState, user);
  }

  async syncGarageToPortalState(id: number, input: { name: string; garageName: string; phone: string; city: string }) {
    const garages = Array.isArray(this.portalState.garages) ? (this.portalState.garages as Array<Record<string, unknown>>) : [];
    const entry = garages.find((g) => String(g.id) === String(id));
    if (entry) {
      entry.name = input.garageName;
      entry.owner = input.name;
      entry.phone = input.phone;
      entry.location = input.city;
      entry.address = input.city;
    }
  }

  private enrichVehicle(v: VehicleRecord): EnrichedVehicle {
    const owner = this.users.find((u) => u.id === v.owner_id);
    return {
      ...v,
      owner_email: owner ? owner.email.toLowerCase() : '',
      owner_name: owner ? owner.name : '',
    };
  }

  async listVehicles(filter: { ownerId?: number; id?: number }) {
    return this.vehicles
      .filter((v) => (!filter.ownerId || v.owner_id === filter.ownerId) && (!filter.id || v.id === filter.id))
      .sort((a, b) => b.id - a.id)
      .map((v) => this.enrichVehicle(v));
  }

  async findVehicleById(id: number) {
    return this.vehicles.find((v) => v.id === id) || null;
  }

  async findVehicleByRegNumber(regNumber: string) {
    return this.vehicles.find((v) => v.reg_number.toUpperCase() === regNumber.toUpperCase()) || null;
  }

  async createVehicle(input: Omit<VehicleRecord, 'id' | 'created_at'>) {
    const rec: VehicleRecord = { ...input, id: this.nextVehicleId++, reg_number: input.reg_number.toUpperCase(), created_at: nowSql() };
    this.vehicles.push(rec);
    return this.enrichVehicle(rec);
  }

  async deleteVehicle(id: number, ownerId?: number) {
    const idx = this.vehicles.findIndex((v) => v.id === id && (!ownerId || v.owner_id === ownerId));
    if (idx === -1) return false;
    this.vehicles.splice(idx, 1);
    return true;
  }

  async updateVehicleLastServiceDate(vehicleId: number, dateStr: string) {
    const v = this.vehicles.find((veh) => veh.id === vehicleId);
    if (v) v.last_service_date = dateStr;
  }

  async listBookings(filter: { ownerId?: number; garageId?: number }) {
    let list = this.bookings.filter(
      (b) => (!filter.ownerId || b.owner_id === filter.ownerId) && (!filter.garageId || b.garage_id === filter.garageId)
    );
    if (filter.garageId) list = [...list].sort((a, b) => a.slot_datetime.localeCompare(b.slot_datetime));
    else list = [...list].sort((a, b) => b.slot_datetime.localeCompare(a.slot_datetime));

    return list.map((b) => {
      const v = this.vehicles.find((veh) => veh.id === b.vehicle_id);
      const ou = this.users.find((u) => u.id === b.owner_id);
      const gu = this.users.find((u) => u.id === b.garage_id);
      return {
        ...b,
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
  }

  async findBookingById(id: number) {
    return this.bookings.find((b) => b.id === id) || null;
  }

  async hasBookingConflict(garageId: number, slotDatetime: string) {
    return this.bookings.some((b) => b.garage_id === garageId && b.slot_datetime === slotDatetime && b.status !== 'cancelled');
  }

  async createBooking(input: Omit<BookingRecord, 'id' | 'created_at'>) {
    const rec: BookingRecord = { ...input, id: this.nextBookingId++, created_at: nowSql() };
    this.bookings.push(rec);
    return rec;
  }

  async updateBookingStatus(id: number, status: BookingRecord['status'], workflowStage: string, markCompleted = false) {
    const b = this.bookings.find((bk) => bk.id === id);
    if (!b) return false;
    b.status = status;
    b.workflow_stage = workflowStage;
    if (markCompleted) b.completion_email_sent_at = b.completion_email_sent_at || nowSql();
    return true;
  }

  async listInvoices(filter: { ownerId?: number; garageId?: number }) {
    return this.invoices
      .filter((inv) => {
        const b = this.bookings.find((bk) => bk.id === inv.booking_id);
        if (!b) return false;
        if (filter.ownerId && b.owner_id !== filter.ownerId) return false;
        if (filter.garageId && b.garage_id !== filter.garageId) return false;
        return true;
      })
      .sort((a, b) => b.generated_on.localeCompare(a.generated_on))
      .map((inv) => {
        const b = this.bookings.find((bk) => bk.id === inv.booking_id)!;
        const v = this.vehicles.find((veh) => veh.id === b.vehicle_id);
        const ou = this.users.find((u) => u.id === b.owner_id);
        const gu = this.users.find((u) => u.id === b.garage_id);
        const items = this.invoiceItems.filter((it) => it.invoice_id === inv.id);
        return {
          ...inv,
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
  }

  async findInvoiceById(id: number) {
    return this.invoices.find((i) => i.id === id) || null;
  }

  async findInvoiceForOwner(invoiceId: number, ownerId: number) {
    return (
      this.invoices.find((i) => {
        if (i.id !== invoiceId) return false;
        const b = this.bookings.find((bk) => bk.id === i.booking_id);
        return b?.owner_id === ownerId;
      }) || null
    );
  }

  async hasInvoiceForBooking(bookingId: number) {
    return this.invoices.some((i) => i.booking_id === bookingId);
  }

  async createInvoice(input: {
    booking_id: number;
    amount: number;
    items: Array<{ description: string; type: string; qty: number; rate: number }>;
  }) {
    const inv: InvoiceRecord = {
      id: this.nextInvoiceId++,
      booking_id: input.booking_id,
      amount: input.amount,
      pdf_path: null,
      generated_on: nowSql(),
      payment_status: 'pending',
      paid_at: null,
      payment_method: null,
      payment_reference: null,
      payment_submitted_at: null,
    };
    this.invoices.push(inv);
    for (const it of input.items) {
      const desc = String(it?.description || '').trim();
      if (!desc) continue;
      const qty = Math.max(1, Number(it?.qty || 1));
      const rate = Math.max(0, Number(it?.rate || 0));
      this.invoiceItems.push({
        id: this.nextInvoiceItemId++,
        invoice_id: inv.id,
        description: desc,
        item_type: String(it?.type || 'Service').trim(),
        quantity: qty,
        rate,
        line_total: qty * rate,
      });
    }
    return inv;
  }

  async submitInvoiceUtr(invoiceId: number, utr: string, method: string) {
    const inv = this.invoices.find((i) => i.id === invoiceId);
    if (!inv) return;
    inv.payment_status = 'pending_verification';
    inv.payment_reference = utr;
    inv.payment_method = method;
    inv.payment_submitted_at = nowSql();
  }

  async verifyInvoicePayment(invoiceId: number, verified: boolean, method?: string | null) {
    const inv = this.invoices.find((i) => i.id === invoiceId);
    if (!inv) return;
    if (verified) {
      inv.payment_status = 'paid';
      inv.paid_at = nowSql();
      inv.payment_method = method || inv.payment_method || 'UPI QR';
    } else {
      inv.payment_status = 'pending';
      inv.paid_at = null;
    }
  }

  async listGarageStaff(garageId: number) {
    return this.garageStaff.filter((s) => s.garage_id === garageId);
  }

  async findGarageIdForStaffEmail(email: string) {
    const s = this.garageStaff.find((st) => st.email.toLowerCase() === email.toLowerCase());
    return s ? s.garage_id : 0;
  }

  async hasDuplicateStaffEmail(garageId: number, email: string, excludeId: number) {
    return this.garageStaff.some((s) => s.garage_id === garageId && s.email.toLowerCase() === email.toLowerCase() && s.id !== excludeId);
  }

  async createGarageStaff(input: Omit<GarageStaffRecord, 'id' | 'created_at'>) {
    const rec: GarageStaffRecord = { ...input, id: this.nextStaffId++, email: input.email.toLowerCase(), created_at: nowSql() };
    this.garageStaff.push(rec);
    return rec.id;
  }

  async updateGarageStaff(
    id: number,
    garageId: number,
    input: { full_name: string; email: string; phone: string; designation: string; status: 'Active' | 'Inactive' }
  ) {
    const rec = this.garageStaff.find((s) => s.id === id && s.garage_id === garageId);
    if (!rec) return false;
    rec.full_name = input.full_name;
    rec.email = input.email.toLowerCase();
    rec.phone = input.phone;
    rec.designation = input.designation;
    rec.status = input.status;
    return true;
  }

  async deleteGarageStaff(id: number, garageId: number) {
    const idx = this.garageStaff.findIndex((s) => s.id === id && s.garage_id === garageId);
    if (idx === -1) return false;
    this.garageStaff.splice(idx, 1);
    return true;
  }

  async getAnalytics(role: Role, garageId: number): Promise<AnalyticsResult> {
    const scopedBookings = garageId > 0 ? this.bookings.filter((b) => b.garage_id === garageId) : this.bookings;
    const paidInvoices = this.invoices.filter((i) => {
      if (i.payment_status !== 'paid') return false;
      if (garageId <= 0) return true;
      return this.bookings.find((b) => b.id === i.booking_id)?.garage_id === garageId;
    });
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
    return {
      summary: {
        total: scopedBookings.length,
        pending: scopedBookings.filter((b) => b.status === 'pending').length,
        in_progress: scopedBookings.filter((b) => b.status === 'vehicle_received' || b.status === 'in_progress').length,
        completed: scopedBookings.filter((b) => b.status === 'completed').length,
        cancelled: scopedBookings.filter((b) => b.status === 'cancelled').length,
      },
      paid_revenue: paidInvoices.reduce((s, i) => s + Number(i.amount || 0), 0),
      paid_invoice_count: paidInvoices.length,
      monthly_trends: Array.from(monthMap.values()).sort((a, b) => b.month.localeCompare(a.month)).slice(0, 6),
      garage_performance:
        role === 'admin'
          ? this.users
              .filter((u) => u.role === 'garage')
              .map((g) => {
                const gb = this.bookings.filter((b) => b.garage_id === g.id);
                const rev = this.invoices
                  .filter((i) => i.payment_status === 'paid' && gb.some((b) => b.id === i.booking_id))
                  .reduce((s, i) => s + Number(i.amount || 0), 0);
                return {
                  garage_id: g.id,
                  garage_name: g.garage_name || g.name,
                  total_bookings: gb.length,
                  completed_bookings: gb.filter((b) => b.status === 'completed').length,
                  paid_revenue: rev,
                };
              })
              .sort((a, b) => b.completed_bookings - a.completed_bookings)
              .slice(0, 10)
          : [],
    };
  }

  async listReminders(ownerId: number) {
    return this.reminders
      .filter((r) => {
        const v = this.vehicles.find((veh) => veh.id === r.vehicle_id);
        return v ? (ownerId > 0 ? v.owner_id === ownerId : true) : false;
      })
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
      .map((r) => {
        const v = this.vehicles.find((veh) => veh.id === r.vehicle_id)!;
        const ou = this.users.find((u) => u.id === v.owner_id);
        return {
          ...r,
          reg_number: v.reg_number,
          make: v.make,
          model: v.model,
          owner_name: ou?.name || '',
          owner_email: ou?.email || '',
        };
      });
  }

  async markReminderSent(id: number, ownerId?: number) {
    const rem = this.reminders.find((r) => {
      if (r.id !== id) return false;
      if (ownerId && ownerId > 0) {
        const v = this.vehicles.find((veh) => veh.id === r.vehicle_id);
        return v?.owner_id === ownerId;
      }
      return true;
    });
    if (!rem) return false;
    rem.sent = 1;
    return true;
  }

  async listFeedback(filter: { ownerId?: number; garageId?: number }) {
    return this.feedbacks
      .filter((f) => (!filter.ownerId || f.owner_id === filter.ownerId) && (!filter.garageId || f.garage_id === filter.garageId))
      .sort((a, b) => b.id - a.id);
  }

  async hasFeedbackForBooking(bookingId: number) {
    return this.feedbacks.some((f) => f.booking_id === bookingId);
  }

  async createFeedback(input: Omit<FeedbackRecord, 'id' | 'created_at'>) {
    const rec: FeedbackRecord = { ...input, id: this.nextFeedbackId++, created_at: nowSql() };
    this.feedbacks.push(rec);
    return rec.id;
  }

  async listServiceHistory(vehicleId: number) {
    return this.serviceHistory.filter((r) => r.vehicle_id === vehicleId).sort((a, b) => b.service_date.localeCompare(a.service_date));
  }

  async createServiceHistory(input: Omit<ServiceHistoryRecord, 'id' | 'created_at'>) {
    const rec: ServiceHistoryRecord = { ...input, id: this.nextHistoryId++, created_at: nowSql() };
    this.serviceHistory.push(rec);
    return rec.id;
  }
}

export function createMemoryStore(): DataStore {
  return new MemoryStore();
}

export function createDataStore(): DataStore {
  const tidbConfig = parseTiDbConfig();
  if (tidbConfig) {
    return new TiDbStore(tidbConfig);
  }
  return new MemoryStore();
}
