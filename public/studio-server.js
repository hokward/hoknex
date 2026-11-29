// studio-server.js — Hoknex Studio Public Credential, Auth, Credits & Project Server
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || process.env.STUDIO_PORT || 5050;
const DB_FILE = path.join(__dirname, 'hoknex_studio_db.json');
const ADMIN_STUDIO_KEY = process.env.HOKNEX_ADMIN_KEY || 'HOKNEX-ADMIN-2026';

app.set('trust proxy', 1);

const ALLOWED_ORIGINS = [
  'https://hoknex.com',
  'https://www.hoknex.com',
  'https://hoknex.pages.dev',
  'http://localhost:5050',
  'http://localhost:3000',
  'http://127.0.0.1:5050'
];

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || ALLOWED_ORIGINS.includes(origin) || origin.endsWith('.hoknex.pages.dev')) {
      return callback(null, true);
    }
    return callback(null, true);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-hoknex-admin-key'],
  credentials: true
}));
app.options('*', cors());

app.use(express.json({ limit: '50mb' }));
app.use(express.static(__dirname));

if (!fs.existsSync(DB_FILE)) {
  fs.writeFileSync(
    DB_FILE,
    JSON.stringify({ users: [], certificates: [], bulkBatches: [], projects: [], stickers: [] }, null, 2)
  );
}

const readDB = () => {
  try {
    const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return {
      users: Array.isArray(raw.users) ? raw.users : [],
      certificates: Array.isArray(raw.certificates) ? raw.certificates : [],
      bulkBatches: Array.isArray(raw.bulkBatches) ? raw.bulkBatches : [],
      projects: Array.isArray(raw.projects) ? raw.projects : [],
      stickers: Array.isArray(raw.stickers) ? raw.stickers : []
    };
  } catch {
    return { users: [], certificates: [], bulkBatches: [], projects: [], stickers: [] };
  }
};

const writeDB = (data) => {
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2));
  fs.renameSync(tmpFile, DB_FILE);
};

const hashPassword = (pw) => crypto.createHash('sha256').update(String(pw)).digest('hex');
const makeToken = () => crypto.randomBytes(24).toString('hex');
const makeCertId = () => `HKX-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
const makeCertPass = () => `P-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
const makeReferralCode = (name) => {
  const prefix = String(name || 'HKX').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 5) || 'HKX';
  return `HKX-${prefix}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
};

function isAdminRequest(req) {
  const providedKey = String(
    req.headers['x-hoknex-admin-key'] || (req.body && req.body.adminKey) || ''
  ).trim();
  return providedKey.length > 0 && providedKey === ADMIN_STUDIO_KEY;
}

app.get('/api/studio/health', (req, res) => {
  const db = readDB();
  res.json({
    ok: true,
    brand: 'Hoknex Studio',
    usersCount: db.users.length,
    certificatesCount: db.certificates.length,
    projectsCount: db.projects.length,
    stickersCount: db.stickers.length
  });
});

// ============================================================================
// ADMIN OVERVIEW ENDPOINT
// ============================================================================
app.get('/api/studio/admin/overview', (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(403).json({ error: 'Unauthorized Admin Key.' });
  }
  const db = readDB();
  res.json({
    ok: true,
    stats: {
      users: db.users.length,
      certificates: db.certificates.length,
      bulkBatches: db.bulkBatches.length,
      projects: db.projects.length,
      stickers: db.stickers.length
    },
    users: db.users.map(({ passwordHash, token, ...u }) => u),
    certificates: db.certificates.slice(0, 100),
    bulkBatches: db.bulkBatches.slice(0, 50),
    projects: db.projects.slice(0, 50)
  });
});

// ============================================================================
// ACCOUNT AUTHENTICATION, CREDITS, REFERRALS & SELF-SERVICE DELETION
// ============================================================================
app.post('/api/studio/auth/signup', (req, res) => {
  const { name, email, password, referralUsed = '' } = req.body || {};
  if (!name || !email || !password || String(password).length < 4) {
    return res.status(400).json({ error: 'Name, email, and password (min 4 chars) are required.' });
  }

  const db = readDB();
  const normEmail = String(email).trim().toLowerCase();
  if (db.users.some((u) => u.email.toLowerCase() === normEmail)) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  let bonusCredits = 0;
  const cleanRef = String(referralUsed).trim().toUpperCase();
  if (cleanRef) {
    const referrer = db.users.find((u) => String(u.referralCode || '').toUpperCase() === cleanRef);
    if (referrer) {
      referrer.credits = (referrer.credits || 50) + 25;
      bonusCredits = 25;
    }
  }

  const user = {
    id: crypto.randomUUID(),
    name: String(name).trim(),
    email: normEmail,
    passwordHash: hashPassword(password),
    token: makeToken(),
    credits: 50 + bonusCredits,
    exportsCount: 0,
    lastBonusDate: null,
    plan: 'Creator',
    referralCode: makeReferralCode(name),
    createdAt: new Date().toISOString()
  };

  db.users.push(user);
  writeDB(db);

  res.json({
    success: true,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      token: user.token,
      credits: user.credits,
      exportsCount: user.exportsCount,
      lastBonusDate: user.lastBonusDate,
      plan: user.plan,
      referralCode: user.referralCode
    }
  });
});

app.post('/api/studio/auth/signin', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const db = readDB();
  const normEmail = String(email).trim().toLowerCase();
  const user = db.users.find(
    (u) => u.email.toLowerCase() === normEmail && u.passwordHash === hashPassword(password)
  );

  if (!user) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  user.token = makeToken();
  if (typeof user.credits !== 'number') user.credits = 50;
  if (!user.referralCode) user.referralCode = makeReferralCode(user.name);
  writeDB(db);

  res.json({
    success: true,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      token: user.token,
      credits: user.credits,
      exportsCount: user.exportsCount || 0,
      lastBonusDate: user.lastBonusDate || null,
      plan: user.plan || 'Creator',
      referralCode: user.referralCode
    }
  });
});

app.post('/api/studio/auth/claim-daily', (req, res) => {
  const { token, email } = req.body || {};
  const db = readDB();
  const user = db.users.find((u) => {
    if (token && u.token === token) return true;
    if (email) return u.email.toLowerCase() === String(email).trim().toLowerCase();
    return false;
  });

  if (!user) {
    return res.status(404).json({ success: false, error: 'User account not found.' });
  }

  const today = new Date().toISOString().slice(0, 10);
  if (user.lastBonusDate === today) {
    return res.status(400).json({ success: false, error: 'Daily creator credits already claimed today.' });
  }

  user.credits = (typeof user.credits === 'number' ? user.credits : 50) + 10;
  user.lastBonusDate = today;
  writeDB(db);

  res.json({
    success: true,
    credits: user.credits,
    lastBonusDate: user.lastBonusDate
  });
});

app.delete('/api/studio/auth/delete-account', (req, res) => {
  const { email, password, token } = req.body || {};
  const db = readDB();

  const idx = db.users.findIndex((u) => {
    if (token && u.token === token) return true;
    if (email && password) {
      return (
        u.email.toLowerCase() === String(email).trim().toLowerCase() &&
        u.passwordHash === hashPassword(password)
      );
    }
    return false;
  });

  if (idx === -1) {
    return res.status(401).json({ error: 'Account could not be verified.' });
  }

  const removed = db.users[idx];
  db.users.splice(idx, 1);
  db.projects = db.projects.filter((p) => p.ownerId !== removed.id);
  writeDB(db);

  res.json({ success: true, message: 'Account and saved projects deleted.' });
});

// ============================================================================
// STICKER STUDIO METADATA LOGGING (NON-SENSITIVE)
// ============================================================================
app.post('/api/studio/stickers/log', (req, res) => {
  const { mode = 'text', shape = 'pill', format = 'png' } = req.body || {};
  const db = readDB();
  db.stickers.unshift({
    id: crypto.randomUUID(),
    mode: String(mode),
    shape: String(shape),
    format: String(format),
    createdAt: new Date().toISOString()
  });
  db.stickers = db.stickers.slice(0, 200);
  writeDB(db);
  res.json({ success: true });
});

// ============================================================================
// SINGLE & BULK CERTIFICATES + PASSWORD-PROTECTED VAULT UNLOCK
// ============================================================================
app.post('/api/studio/certificates/save', (req, res) => {
  const {
    certId,
    password,
    recipient = 'Hoknex Member',
    title = 'HOKNEX CERTIFICATE OF ACHIEVEMENT',
    description = 'Awarded for distinguished achievement within Hoknex.',
    issuer = 'Hoknex',
    format = 'certificate',
    themeKey = 'gallery',
    signatoryTitle = 'Authorized Signatory',
    sealStyle = 'gold-seal',
    date = null,
    logo = null,
    signature = null,
    backgroundImage = null,
    qrUrl = null
  } = req.body || {};

  const cleanId = String(certId || makeCertId()).trim().toUpperCase();
  const db = readDB();
  const existingIdx = db.certificates.findIndex((c) => c.certId.toUpperCase() === cleanId);

  if (existingIdx >= 0 && !isAdminRequest(req)) {
    return res.status(403).json({
      success: false,
      error: 'Only an authenticated Hoknex Admin can edit an existing certificate.'
    });
  }

  const finalPass = String(
    password || (existingIdx >= 0 ? db.certificates[existingIdx].password : makeCertPass())
  ).trim();

  const record = {
    certId: cleanId,
    password: finalPass,
    qrUrl: qrUrl || (existingIdx >= 0 ? db.certificates[existingIdx].qrUrl : null),
    recipient: String(recipient).trim(),
    title: String(title).trim(),
    description: String(description).trim(),
    issuer: String(issuer).trim() || 'Hoknex',
    format,
    themeKey,
    signatoryTitle: String(signatoryTitle || 'Authorized Signatory').trim(),
    sealStyle: String(sealStyle || 'gold-seal').trim(),
    date:
      date ||
      (existingIdx >= 0 && db.certificates[existingIdx].date) ||
      new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      }),
    logo: logo !== null ? logo : (existingIdx >= 0 ? db.certificates[existingIdx].logo : null),
    signature:
      signature !== null ? signature : (existingIdx >= 0 ? db.certificates[existingIdx].signature : null),
    backgroundImage:
      backgroundImage !== null
        ? backgroundImage
        : (existingIdx >= 0 ? db.certificates[existingIdx].backgroundImage : null),
    updatedAt: new Date().toISOString()
  };

  if (existingIdx >= 0) {
    db.certificates[existingIdx] = { ...db.certificates[existingIdx], ...record };
  } else {
    db.certificates.push({ ...record, createdAt: new Date().toISOString() });
  }

  writeDB(db);
  res.json({ success: true, certId: cleanId, password: finalPass, qrUrl: record.qrUrl });
});

app.post('/api/studio/certificates/bulk', (req, res) => {
  const {
    certificates = [],
    batchName = 'Hoknex Bulk Batch',
    themeKey = 'gallery',
    backgroundImage = null,
    logo = null,
    signature = null,
    issuer = 'Hoknex'
  } = req.body || {};

  if (!Array.isArray(certificates) || certificates.length === 0) {
    return res.status(400).json({ error: 'certificates array is required.' });
  }

  const db = readDB();
  const batchId = `BATCH-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const date = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  const saved = certificates.map((item, idx) => {
    const certId = String(
      item.certId ||
        `HKX-${String(idx + 1).padStart(3, '0')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
    )
      .trim()
      .toUpperCase();
    const password = String(item.password || makeCertPass()).trim();

    const certRecord = {
      certId,
      batchId,
      password,
      qrUrl: item.qrUrl || null,
      recipient: String(item.recipient || `Recipient #${idx + 1}`).trim(),
      title: String(item.title || 'HOKNEX VERIFIED CREDENTIAL').trim(),
      description: String(
        item.description ||
          `Officially awarded to ${item.recipient || `Recipient #${idx + 1}`} by ${issuer}.`
      ).trim(),
      issuer: String(item.issuer || issuer || 'Hoknex').trim(),
      format: 'certificate',
      themeKey: item.themeKey || themeKey,
      signatoryTitle: item.signatoryTitle || 'Authorized Signatory',
      sealStyle: item.sealStyle || 'gold-seal',
      date: item.date || date,
      logo: item.logo || logo || null,
      signature: item.signature || signature || null,
      backgroundImage: item.backgroundImage || backgroundImage || null,
      createdAt: new Date().toISOString()
    };

    const existingIdx = db.certificates.findIndex((c) => c.certId.toUpperCase() === certId);
    if (existingIdx >= 0) {
      db.certificates[existingIdx] = { ...db.certificates[existingIdx], ...certRecord };
    } else {
      db.certificates.push(certRecord);
    }

    return {
      certId,
      password,
      recipient: certRecord.recipient,
      title: certRecord.title,
      qrUrl: certRecord.qrUrl
    };
  });

  db.bulkBatches.unshift({
    batchId,
    batchName,
    count: saved.length,
    createdAt: new Date().toISOString()
  });

  writeDB(db);
  res.json({ success: true, batchId, count: saved.length, certificates: saved });
});

app.post('/api/studio/certificates/unlock', (req, res) => {
  const { certId, password } = req.body || {};
  if (!certId || !password) {
    return res.status(400).json({ valid: false, error: 'Credential ID and password are required.' });
  }

  const db = readDB();
  const cleanId = String(certId).trim().toUpperCase();
  const cleanPass = String(password).trim();

  const found = db.certificates.find(
    (c) =>
      c.certId.trim().toUpperCase() === cleanId &&
      (String(c.password).trim() === cleanPass ||
        String(c.password).trim().toLowerCase() === cleanPass.toLowerCase())
  );

  if (!found) {
    return res.status(401).json({ valid: false, error: 'Invalid Credential ID or Password.' });
  }

  const { password: _, ...safeCert } = found;
  res.json({ valid: true, certificate: safeCert });
});

// ============================================================================
// STUDIO PROJECTS (CREATE, LIST, RENAME, DELETE)
// ============================================================================
app.post('/api/studio/projects', (req, res) => {
  const { name, format, themeKey, canvasJSON, ownerId = null } = req.body || {};
  const db = readDB();
  const project = {
    id: crypto.randomUUID(),
    ownerId,
    name: name || 'Hoknex Studio Project',
    format: format || 'certificate',
    themeKey: themeKey || 'gallery',
    canvasJSON,
    updatedAt: new Date().toISOString()
  };
  db.projects.unshift(project);
  writeDB(db);
  res.json({ success: true, project });
});

app.get('/api/studio/projects', (req, res) => {
  const db = readDB();
  res.json({ projects: db.projects.slice(0, 30) });
});

app.patch('/api/studio/projects/:id', (req, res) => {
  const { id } = req.params;
  const { name } = req.body || {};
  if (!id || !name || !String(name).trim()) {
    return res.status(400).json({ success: false, error: 'Valid project ID and name are required.' });
  }
  const db = readDB();
  const proj = db.projects.find((p) => String(p.id) === String(id));
  if (!proj) {
    return res.status(404).json({ success: false, error: 'Project not found.' });
  }
  proj.name = String(name).trim();
  proj.updatedAt = new Date().toISOString();
  writeDB(db);
  res.json({ success: true, project: proj });
});

app.delete('/api/studio/projects/:id', (req, res) => {
  const { id } = req.params;
  const db = readDB();
  const before = db.projects.length;
  db.projects = db.projects.filter((p) => String(p.id) !== String(id));
  if (db.projects.length === before) {
    return res.status(404).json({ success: false, error: 'Project not found.' });
  }
  writeDB(db);
  res.json({ success: true, deletedId: id });
});

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: 'Invalid JSON payload.' });
  }
  console.error('Studio Server Error:', err);
  res.status(500).json({ success: false, error: 'Internal Studio Server error.' });
});

app.listen(PORT, () => {
  console.log(`Hoknex Studio Server running on port ${PORT}`);
});
