require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;

const app = express();
const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI || process.env.MONGODB_URI;
const ADMIN_SECRET_KEY = process.env.ADMIN_SECRET_KEY;

// ==========================================
// CLOUDINARY & MULTER SETUP
// ==========================================
const hasCloudinary = Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
);

if (hasCloudinary) {
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET
    });
}

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024 } // 8MB max
});

// ==========================================
// CORS & BODY PARSERS
// ==========================================
const allowedOrigins = [
    'https://hoknex.com',
    'https://www.hoknex.com',
    'https://omarya.hoknex.com',
    'https://hoknex.pages.dev',
    'http://localhost:3000',
    'http://localhost:5173',
    'http://localhost:5500',
    'http://127.0.0.1:5500'
];

const corsOptions = {
    origin: function (origin, callback) {
        if (!origin || allowedOrigins.includes(origin) || origin.endsWith('.pages.dev')) {
            return callback(null, true);
        }
        return callback(new Error('Not allowed by CORS'));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-hoknex-admin-key']
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json({ limit: '12mb' }));
app.use(express.urlencoded({ extended: true, limit: '12mb' }));

// ==========================================
// MONGODB CONNECTION
// ==========================================
if (!MONGO_URI) {
    console.error('❌ Missing MONGO_URI (or MONGODB_URI) environment variable.');
} else {
    mongoose.connect(MONGO_URI)
        .then(() => console.log('✅ Connected to MongoDB for Omarya Games'))
        .catch((err) => console.error('❌ MongoDB connection error:', err.message));
}

// ==========================================
// ADMIN AUTH HELPER
// ==========================================
function requireAdminKey(req, res, next) {
    const providedKey = req.headers['x-hoknex-admin-key'] || req.body?.adminKey;
    if (!ADMIN_SECRET_KEY) {
        return res.status(500).json({ error: 'Server ADMIN_SECRET_KEY is not configured.' });
    }
    if (!providedKey || providedKey !== ADMIN_SECRET_KEY) {
        return res.status(401).json({ error: 'Unauthorized admin key.' });
    }
    next();
}

// ==========================================
// SCHEMAS & MODELS
// ==========================================
const omaryaGameSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true },
    tagline: { type: String, default: 'Action Arcade', trim: true },
    status: { type: String, default: 'Live • v1.0', trim: true },
    description: { type: String, required: true, trim: true },
    embedUrl: { type: String, default: '', trim: true },
    itchPageUrl: { type: String, default: '', trim: true },
    playStoreUrl: { type: String, default: '', trim: true },
    bannerTheme: { type: String, enum: ['crimson', 'cyan', 'purple'], default: 'crimson' },
    platforms: { type: [String], default: ['Desktop', 'Mobile Touch', 'Google Play'] },
    featured: { type: Boolean, default: true },
    createdAt: { type: Date, default: Date.now }
});

const OmaryaGame = mongoose.models.OmaryaGame || mongoose.model('OmaryaGame', omaryaGameSchema);

const omaryaSettingsSchema = new mongoose.Schema({
    key: { type: String, default: 'default', unique: true },
    heroBannerUrl: { type: String, default: 'omarya-hero-banner.jpg', trim: true },
    logoUrl: { type: String, default: 'omarya-logo.jpg', trim: true },
    updatedAt: { type: Date, default: Date.now }
});

const OmaryaSettings = mongoose.models.OmaryaSettings || mongoose.model('OmaryaSettings', omaryaSettingsSchema);

// ==========================================
// HEALTH CHECK
// ==========================================
app.get('/', (req, res) => {
    res.json({
        service: 'Omarya Games API',
        status: 'online',
        dbConnected: mongoose.connection.readyState === 1,
        cloudinaryConfigured: hasCloudinary
    });
});

// ==========================================
// IMAGE UPLOAD ROUTE (HERO BANNER & LOGO)
// ==========================================
app.post('/api/upload', (req, res) => {
    const handler = upload.fields([{ name: 'file', maxCount: 1 }, { name: 'image', maxCount: 1 }]);

    handler(req, res, async (multerErr) => {
        if (multerErr) {
            return res.status(400).json({ error: 'Upload error: ' + multerErr.message });
        }

        try {
            const uploadedFile = req.files?.file?.[0] || req.files?.image?.[0];
            if (!uploadedFile) {
                return res.status(400).json({ error: 'No image file received.' });
            }

            // If Cloudinary env vars are set on Render, upload to Cloudinary
            if (hasCloudinary) {
                const result = await new Promise((resolve, reject) => {
                    const stream = cloudinary.uploader.upload_stream(
                        { folder: 'omarya-games', resource_type: 'image' },
                        (err, uploadResult) => {
                            if (err) reject(err);
                            else resolve(uploadResult);
                        }
                    );
                    stream.end(uploadedFile.buffer);
                });
                return res.json({ url: result.secure_url, secure_url: result.secure_url });
            }

            // Fallback if Cloudinary keys aren't set yet: return base64 Data URL so saving still works
            const mime = uploadedFile.mimetype || 'image/jpeg';
            const dataUri = `data:${mime};base64,${uploadedFile.buffer.toString('base64')}`;
            return res.json({ url: dataUri, secure_url: dataUri });
        } catch (err) {
            console.error('❌ Upload error:', err.message);
            return res.status(500).json({ error: 'Image upload failed: ' + err.message });
        }
    });
});

// ==========================================
// OMARYA GAMES CATALOG ROUTES
// ==========================================
app.get('/api/omarya/games', async (req, res) => {
    try {
        const games = await OmaryaGame.find().sort({ featured: -1, createdAt: -1 });
        res.json({ games });
    } catch (err) {
        res.status(500).json({ error: 'Failed to load Omarya Games catalog.' });
    }
});

app.post('/api/omarya/games', requireAdminKey, async (req, res) => {
    const { title, tagline, status, description, embedUrl, itchPageUrl, playStoreUrl, bannerTheme, platforms, featured } = req.body;
    if (!title || !description) {
        return res.status(400).json({ error: 'Game title and description are required.' });
    }

    try {
        const game = await OmaryaGame.create({
            title: title.trim(),
            tagline: (tagline || 'Action Arcade').trim(),
            status: (status || 'Live • v1.0').trim(),
            description: description.trim(),
            embedUrl: (embedUrl || '').trim(),
            itchPageUrl: (itchPageUrl || '').trim(),
            playStoreUrl: (playStoreUrl || '').trim(),
            bannerTheme: ['crimson', 'cyan', 'purple'].includes(bannerTheme) ? bannerTheme : 'crimson',
            platforms: Array.isArray(platforms) && platforms.length ? platforms : ['Desktop', 'Mobile Touch', 'Google Play'],
            featured: typeof featured === 'boolean' ? featured : true
        });
        res.status(201).json({ message: 'Game published to Omarya Games!', game });
    } catch (err) {
        res.status(500).json({ error: 'Failed to save game.' });
    }
});

app.put('/api/omarya/games/:id', requireAdminKey, async (req, res) => {
    const { title, tagline, status, description, embedUrl, itchPageUrl, playStoreUrl, bannerTheme, platforms, featured } = req.body;
    if (!title || !description) {
        return res.status(400).json({ error: 'Game title and description are required.' });
    }

    try {
        const updated = await OmaryaGame.findByIdAndUpdate(
            req.params.id,
            {
                title: title.trim(),
                tagline: (tagline || 'Action Arcade').trim(),
                status: (status || 'Live • v1.0').trim(),
                description: description.trim(),
                embedUrl: (embedUrl || '').trim(),
                itchPageUrl: (itchPageUrl || '').trim(),
                playStoreUrl: (playStoreUrl || '').trim(),
                bannerTheme: ['crimson', 'cyan', 'purple'].includes(bannerTheme) ? bannerTheme : 'crimson',
                platforms: Array.isArray(platforms) && platforms.length ? platforms : ['Desktop', 'Mobile Touch', 'Google Play'],
                ...(typeof featured === 'boolean' ? { featured } : {})
            },
            { new: true, runValidators: true }
        );
        if (!updated) {
            return res.status(404).json({ error: 'Game not found.' });
        }
        res.json({ message: 'Game updated!', game: updated });
    } catch (err) {
        res.status(500).json({ error: 'Failed to update game.' });
    }
});

app.delete('/api/omarya/games/:id', requireAdminKey, async (req, res) => {
    try {
        const deleted = await OmaryaGame.findByIdAndDelete(req.params.id);
        if (!deleted) {
            return res.status(404).json({ error: 'Game not found.' });
        }
        res.json({ message: 'Game removed from catalog.' });
    } catch (err) {
        res.status(500).json({ error: 'Failed to delete game.' });
    }
});

// ==========================================
// OMARYA STUDIO SETTINGS (HERO BANNER & LOGO)
// ==========================================
app.get('/api/omarya/settings', async (req, res) => {
    try {
        const settings = await OmaryaSettings.findOne({ key: 'default' });
        res.json({
            heroBannerUrl: settings?.heroBannerUrl || 'omarya-hero-banner.jpg',
            logoUrl: settings?.logoUrl || 'omarya-logo.jpg'
        });
    } catch (err) {
        res.status(500).json({ error: 'Failed to load Omarya studio settings.' });
    }
});

app.post('/api/omarya/settings', requireAdminKey, async (req, res) => {
    const { heroBannerUrl, logoUrl } = req.body;
    try {
        const updateFields = { updatedAt: new Date() };
        if (typeof heroBannerUrl === 'string' && heroBannerUrl.trim()) {
            updateFields.heroBannerUrl = heroBannerUrl.trim();
        }
        if (typeof logoUrl === 'string' && logoUrl.trim()) {
            updateFields.logoUrl = logoUrl.trim();
        }

        const updated = await OmaryaSettings.findOneAndUpdate(
            { key: 'default' },
            { $set: updateFields },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );
        res.json({ message: 'Omarya studio banner & logo updated!', settings: updated });
    } catch (err) {
        res.status(500).json({ error: 'Failed to save Omarya studio settings.' });
    }
});

// ==========================================
// START SERVER
// ==========================================
app.listen(PORT, () => {
    console.log(`🎮 Omarya Games server running on port ${PORT}`);
});
