require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cloudinary = require('cloudinary').v2;

const app = express();
app.set('trust proxy', 1);

const hoknexStoreCors = {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-username', 'x-user-id', 'x-hoknex-admin-key'],
    credentials: true,
    optionsSuccessStatus: 204
};

app.use(cors(hoknexStoreCors));
app.options(/.*/, cors(hoknexStoreCors));

app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: false
}));

const storeLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 400,
    message: 'Too many store requests from this IP, please try again later.'
});
app.use('/api/store/', storeLimiter);

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME || 'wnnotcmw',
    api_key: process.env.CLOUDINARY_API_KEY || '316289158118826',
    api_secret: process.env.CLOUDINARY_API_SECRET || 'l9kGKimUME38BQhYcCC6NMm5LhY'
});

let isStoreDbConnected = false;

const connectStoreDB = async () => {
    if (isStoreDbConnected && mongoose.connection.readyState === 1) return;
    try {
        let uri = process.env.MONGO_URI || '';
        if (!uri) {
            uri = 'mongodb+srv://hoknexadmin:hoknexadmin@cluster0.qzerkk4.mongodb.net/test?retryWrites=true&w=majority';
        } else if (uri.includes('.net/')) {
            uri = uri.replace(/\.net\/[^?]*(\?|$)/, '.net/test$1');
        } else if (!uri.includes('.net/')) {
            uri = uri.replace(/\/?(\?|$)/, '/test$1');
        }

        const db = await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
        isStoreDbConnected = db.connections[0].readyState === 1;
        console.log('Store Server connected to MongoDB:', mongoose.connection.name);
    } catch (err) {
        console.error('Store MongoDB connection error:', err);
    }
};

app.use(async (req, res, next) => {
    await connectStoreDB();
    next();
});

app.get('/ping', (req, res) => {
    res.status(200).send('Hoknex Store Server OK');
});

async function sendStoreEmailViaBrevo({ toEmails, subject, htmlContent, textContent }) {
    const cleanRecipients = Array.from(new Set((toEmails || []).map(e => String(e || '').trim()).filter(Boolean)));
    if (cleanRecipients.length === 0) {
        return { sent: false, reason: 'No recipient emails provided' };
    }

    const apiKey = process.env.BREVO_API_KEY;
    if (!apiKey) {
        console.log(`📧 [DEV FALLBACK] BREVO_API_KEY missing. Subject: "${subject}" -> To: ${cleanRecipients.join(', ')}`);
        return { sent: true, fallback: true };
    }

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
            'accept': 'application/json',
            'api-key': apiKey,
            'content-type': 'application/json'
        },
        body: JSON.stringify({
            sender: { name: 'Hoknex Official Store', email: 'hoknex.in@gmail.com' },
            to: cleanRecipients.map(email => ({ email })),
            subject,
            htmlContent,
            textContent
        })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        console.error('Brevo Store Email Error:', data);
        return { sent: false, error: data };
    }
    return { sent: true, data };
}

// ==========================================
// --- STORE SCHEMAS ---
// ==========================================

const StoreConfigSchema = new mongoose.Schema({
    announcement: { type: String, default: '' },
    pointsPerRupee: { type: Number, default: 1 },
    redeemPointsPerRupee: { type: Number, default: 50 },
    updatedAt: { type: Date, default: Date.now }
});
const StoreConfig = mongoose.models.StoreConfig || mongoose.model('StoreConfig', StoreConfigSchema);

const StoreLoyaltySchema = new mongoose.Schema({
    userKey: { type: String, required: true, unique: true, index: true },
    points: { type: Number, default: 50 },
    discountRupees: { type: Number, default: 0 },
    updatedAt: { type: Date, default: Date.now }
});
const StoreLoyalty = mongoose.models.StoreLoyalty || mongoose.model('StoreLoyalty', StoreLoyaltySchema);

const StoreHeroBannerSchema = new mongoose.Schema({
    imageUrl: { type: String, required: true },
    mediaType: { type: String, default: 'image' },
    updatedAt: { type: Date, default: Date.now }
});
const StoreHeroBanner = mongoose.models.StoreHeroBanner || mongoose.model('StoreHeroBanner', StoreHeroBannerSchema);

const StoreDropCountdownSchema = new mongoose.Schema({
    targetDate: { type: String, required: true },
    updatedAt: { type: Date, default: Date.now }
});
const StoreDropCountdown = mongoose.models.StoreDropCountdown || mongoose.model('StoreDropCountdown', StoreDropCountdownSchema);

const StoreDropAlertSchema = new mongoose.Schema({
    email: { type: String, required: true },
    productId: String,
    productTitle: String,
    productImage: String,
    date: { type: String, default: () => new Date().toLocaleString() },
    createdAt: { type: Date, default: Date.now }
});
const StoreDropAlert = mongoose.models.StoreDropAlert || mongoose.model('StoreDropAlert', StoreDropAlertSchema);

const ProductSchema = new mongoose.Schema({
    name: { type: String, required: true },
    category: { type: String, required: true },
    price: { type: Number, required: true },
    deliveryFee: { type: Number, default: 0 },
    description: String,
    image: String,
    video: { type: String, default: '' },
    galleryImages: [String],
    inStock: { type: Boolean, default: true },
    sizes: { type: [String], default: ['S', 'M', 'L', 'XL'] },
    ratings: [Number],
    votes: { type: Number, default: 0 },
    wishlistCount: { type: Number, default: 0 },
    badge: { type: String, default: 'New Arrival' },
    reviews: [{
        reviewerName: String,
        rating: Number,
        comment: String,
        photoUrl: String,
        date: String
    }],
    faqs: [{
        q: String,
        a: String
    }]
});
const Product = mongoose.models.Product || mongoose.model('Product', ProductSchema);

const StoreOrderSchema = new mongoose.Schema({
    orderId: String,
    name: String,
    phone: String,
    email: String,
    address: String,
    payMode: String,
    items: Array,
    subtotal: Number,
    deliveryFee: Number,
    total: Number,
    status: String,
    timeline: Array,
    customMessage: String,
    customImage: String,
    paymentProofUrl: String,
    date: String
});
const StoreOrder = mongoose.models.StoreOrder || mongoose.model('StoreOrder', StoreOrderSchema);

const StoreSubscriberSchema = new mongoose.Schema({
    email: String,
    date: String
});
const StoreSubscriber = mongoose.models.StoreSubscriber || mongoose.model('StoreSubscriber', StoreSubscriberSchema);

const StoreQRSchema = new mongoose.Schema({
    imageUrl: String
});
const StoreQR = mongoose.models.StoreQR || mongoose.model('StoreQR', StoreQRSchema);

const ComingSoonDropSchema = new mongoose.Schema({
    title: String,
    desc: String,
    image: String
});
const ComingSoonDrop = mongoose.models.ComingSoonDrop || mongoose.model('ComingSoonDrop', ComingSoonDropSchema);

const CampaignSchema = new mongoose.Schema({
    title: String,
    desc: String,
    image: String
});
const Campaign = mongoose.models.Campaign || mongoose.model('Campaign', CampaignSchema);

// ==========================================
// --- STORE ROUTES ---
// ==========================================

app.get('/api/store/config', async (req, res) => {
    try {
        const cfg = await StoreConfig.findOne().sort({ updatedAt: -1 });
        res.json(cfg || { announcement: '', pointsPerRupee: 1, redeemPointsPerRupee: 50 });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/store/config', async (req, res) => {
    try {
        const { announcement, pointsPerRupee, redeemPointsPerRupee } = req.body || {};
        await StoreConfig.deleteMany({});
        const cfg = new StoreConfig({
            announcement: announcement ?? '',
            pointsPerRupee: Number(pointsPerRupee || 1),
            redeemPointsPerRupee: Number(redeemPointsPerRupee || 50),
            updatedAt: new Date()
        });
        await cfg.save();
        res.json({ success: true, config: cfg });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/store/loyalty/:userKey', async (req, res) => {
    try {
        const key = String(req.params.userKey || '').trim().toLowerCase();
        const doc = await StoreLoyalty.findOne({ userKey: key });
        res.json(doc || { userKey: key, points: 50, discountRupees: 0 });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/store/loyalty/:userKey', async (req, res) => {
    try {
        const key = String(req.params.userKey || '').trim().toLowerCase();
        const { points, discountRupees } = req.body || {};
        const doc = await StoreLoyalty.findOneAndUpdate(
            { userKey: key },
            {
                userKey: key,
                points: Math.max(0, Number(points ?? 50)),
                discountRupees: Math.max(0, Number(discountRupees ?? 0)),
                updatedAt: new Date()
            },
            { upsert: true, new: true }
        );
        res.json({ success: true, loyalty: doc });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/store/hero-banner', async (req, res) => {
    try {
        const banner = await StoreHeroBanner.findOne().sort({ updatedAt: -1 });
        if (!banner) return res.json({});
        const detectedType = banner.mediaType || (/\.(mp4|webm|mov)(\?|$)/i.test(banner.imageUrl || '') ? 'video' : 'image');
        res.json({ ...banner.toObject(), mediaType: detectedType });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/store/hero-banner', async (req, res) => {
    try {
        const { imageUrl, mediaType } = req.body;
        if (!imageUrl) return res.status(400).json({ error: 'Banner imageUrl is required.' });
        const resolvedType = mediaType || (/\.(mp4|webm|mov)(\?|$)/i.test(imageUrl) ? 'video' : 'image');
        await StoreHeroBanner.deleteMany({});
        const banner = new StoreHeroBanner({ imageUrl, mediaType: resolvedType, updatedAt: new Date() });
        await banner.save();
        res.json({ success: true, banner });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/store/drop-countdown', async (req, res) => {
    try {
        const cfg = await StoreDropCountdown.findOne().sort({ updatedAt: -1 });
        res.json(cfg || {});
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/store/drop-countdown', async (req, res) => {
    try {
        const { targetDate } = req.body;
        if (!targetDate) return res.status(400).json({ error: 'targetDate is required.' });
        await StoreDropCountdown.deleteMany({});
        const cfg = new StoreDropCountdown({ targetDate, updatedAt: new Date() });
        await cfg.save();
        res.json({ success: true, targetDate: cfg.targetDate });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/store/drop-alerts', async (req, res) => {
    try {
        const alerts = await StoreDropAlert.find().sort({ createdAt: -1 });
        res.json(alerts);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/store/drop-alerts', async (req, res) => {
    try {
        const { email, productId, productTitle, productImage, date } = req.body;
        if (!email) return res.status(400).json({ error: 'Email is required.' });
        const alert = new StoreDropAlert({
            email,
            productId: productId || '',
            productTitle: productTitle || 'Upcoming Release',
            productImage: productImage || '',
            date: date || new Date().toLocaleString()
        });
        await alert.save();
        res.status(201).json({ success: true, alert });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/store/send-drop-launch-email', async (req, res) => {
    try {
        const { recipients, productTitle, productDesc, productImage, storeUrl } = req.body;
        const title = productTitle || 'Hoknex Atelier Drop';
        const desc = productDesc || 'Your requested upcoming release is now live at the Hoknex Store.';

        const dbAlerts = await StoreDropAlert.find({ productTitle: title });
        const combinedRecipients = [
            ...(Array.isArray(recipients) ? recipients : []),
            ...dbAlerts.map(a => a.email)
        ];

        const matchedProd = await Product.findOne({ name: title });
        const baseStoreUrl = /^https?:\/\//i.test(String(storeUrl || '').trim())
            ? String(storeUrl).trim()
            : 'https://hoknex.pages.dev/store';
        const directStoreUrl = matchedProd && matchedProd._id
            ? `${baseStoreUrl}${baseStoreUrl.includes('?') ? '&' : '?'}product=${matchedProd._id}`
            : baseStoreUrl;

        let resolvedImg = String(productImage || '').trim();
        if (!/^https:\/\//i.test(resolvedImg)) {
            const matchedDrop = await ComingSoonDrop.findOne({ title });
            if (matchedDrop && /^https:\/\//i.test(String(matchedDrop.image || '').trim())) {
                resolvedImg = String(matchedDrop.image).trim();
            } else if (matchedProd && /^https:\/\//i.test(String(matchedProd.image || '').trim())) {
                resolvedImg = String(matchedProd.image).trim();
            } else {
                const alertWithImg = dbAlerts.find(a => /^https:\/\//i.test(String(a.productImage || '').trim()));
                if (alertWithImg) resolvedImg = String(alertWithImg.productImage).trim();
            }
        }

        const isHttpImage = /^https:\/\//i.test(resolvedImg) && !/\.(mp4|webm|mov)(\?|$)/i.test(resolvedImg);
        const imgBlock = isHttpImage
            ? `
                <div style="margin:18px 0; text-align:center; background:#F2ECE1; padding:14px; border-radius:8px; border:1px solid #E2DBD0;">
                    <a href="${directStoreUrl}" target="_blank" style="display:inline-block; text-decoration:none;">
                        <img src="${resolvedImg}" alt="${title}" style="max-width:100%; max-height:300px; border-radius:6px; display:block;">
                    </a>
                </div>
            `
            : '';

        const htmlContent = `
            <div style="font-family:'Plus Jakarta Sans',Arial,sans-serif; max-width:580px; margin:0 auto; background:#FAF6F0; color:#2C1E16; border:1px solid #E2DBD0; border-radius:12px; overflow:hidden;">
                <div style="background:#2C1E16; color:#FAF6F0; padding:20px 24px;">
                    <div style="font-size:11px; letter-spacing:2.5px; text-transform:uppercase; color:#E5C158; font-weight:700;">Hoknex Official Store • Drop Launched</div>
                    <h2 style="margin:6px 0 0 0; font-size:21px; font-weight:600; color:#FAF6F0;">${title} Is Now Live</h2>
                </div>
                <div style="padding:24px; line-height:1.65; font-size:14px;">
                    <p style="margin:0 0 12px 0; color:#6E5D52;">${desc}</p>
                    ${imgBlock}
                    <div style="text-align:center; margin:20px 0 10px 0;">
                        <a href="${directStoreUrl}" target="_blank" style="display:inline-block; background:#C05621; color:#FFFFFF; text-decoration:none; padding:12px 24px; border-radius:6px; font-weight:700; font-size:13px; letter-spacing:0.6px; text-transform:uppercase;">
                            Shop Now on Hoknex Store →
                        </a>
                    </div>
                    <div style="margin-top:20px; padding-top:14px; border-top:1px solid #E2DBD0; font-size:12px; color:#6E5D52; text-align:center;">
                        Sent by <strong style="color:#2C1E16;">Hoknex Official Store</strong> • hoknex.in@gmail.com
                    </div>
                </div>
            </div>
        `;
        const textContent = `Hoknex Official Store (hoknex.in@gmail.com)\n\n${title} Is Now Live!\n${desc}\nOrder now: ${directStoreUrl}${isHttpImage ? `\nProduct Image: ${resolvedImg}` : ''}`;

        const result = await sendStoreEmailViaBrevo({
            toEmails: combinedRecipients,
            subject: `Now Live: ${title} — Hoknex Store`,
            htmlContent,
            textContent
        });

        res.json({ success: true, result });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/store/report-fake-payment', async (req, res) => {
    try {
        const { orderId, customerName, customerEmail, proofUrl } = req.body;
        if (!customerEmail) {
            return res.status(400).json({ error: 'Customer email is required.' });
        }

        const safeOrderId = orderId || 'N/A';
        const safeName = customerName || 'Valued Customer';
        const safeProofUrl = String(proofUrl || '').trim();

        const attachmentBlock = /^https?:\/\//i.test(safeProofUrl)
            ? `
                <div style="margin:18px 0; padding:12px; background:#F2ECE1; border:1px solid #E2DBD0; border-radius:6px;">
                    <p style="margin:0 0 8px 0; font-size:12px; font-weight:700; color:#2C1E16; text-transform:uppercase; letter-spacing:1px;">Submitted Payment Screenshot</p>
                    <img src="${safeProofUrl}" alt="Submitted Payment Proof" style="max-width:100%; max-height:260px; border-radius:4px; border:1px solid #E2DBD0; display:block;">
                    <p style="margin:8px 0 0 0; font-size:12px;"><a href="${safeProofUrl}" target="_blank" style="color:#C05621; font-weight:600; text-decoration:none;">Open Full Screenshot ↗</a></p>
                </div>
            `
            : '';

        const htmlContent = `
            <div style="font-family:'Plus Jakarta Sans',Arial,sans-serif; max-width:580px; margin:0 auto; background:#FAF6F0; color:#2C1E16; border:1px solid #E2DBD0; border-radius:10px; overflow:hidden;">
                <div style="background:#2C1E16; color:#FAF6F0; padding:18px 24px;">
                    <div style="font-size:11px; letter-spacing:2.5px; text-transform:uppercase; color:#E5C158; font-weight:700;">Hoknex Atelier • Payment Verification</div>
                    <h2 style="margin:6px 0 0 0; font-size:20px; font-weight:600; color:#FAF6F0;">Payment Proof Requires Attention — Order #${safeOrderId}</h2>
                </div>
                <div style="padding:24px; line-height:1.65; font-size:14px;">
                    <p style="margin:0 0 12px 0;">Hello <strong>${safeName}</strong>,</p>
                    <p style="margin:0 0 12px 0; color:#6E5D52;">
                        Our verification desk reviewed the payment proof submitted for Order <strong>#${safeOrderId}</strong> and could not confirm a valid, completed settlement matching your order.
                    </p>
                    ${attachmentBlock}
                    <p style="margin:0 0 12px 0; color:#6E5D52;">
                        If you completed the payment via UPI, please reply to <strong>hoknex.in@gmail.com</strong> with a clear, unedited transaction receipt/UTR reference so we can verify and process your order smoothly. Submitting invalid or altered payment proofs may result in order cancellation.
                    </p>
                    <div style="margin-top:20px; padding-top:14px; border-top:1px solid #E2DBD0; font-size:12px; color:#6E5D52;">
                        Warm regards,<br>
                        <strong style="color:#2C1E16;">Hoknex Official Store Team</strong> • hoknex.in@gmail.com
                    </div>
                </div>
            </div>
        `;

        const textContent = `Hoknex Official Store (hoknex.in@gmail.com)\n\nHello ${safeName},\n\nWe could not verify the payment screenshot for Order #${safeOrderId}. Please reply to hoknex.in@gmail.com with a valid payment receipt or UTR details.\n${safeProofUrl ? `Submitted Proof: ${safeProofUrl}` : ''}`;

        const result = await sendStoreEmailViaBrevo({
            toEmails: [customerEmail],
            subject: `Payment Verification Notice — Order #${safeOrderId} | Hoknex Store`,
            htmlContent,
            textContent
        });

        res.json({ success: true, result });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/store/products', async (req, res) => {
    try { const products = await Product.find(); res.json(products); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/store/products', async (req, res) => {
    try { const p = new Product(req.body); await p.save(); res.json({ success: true, p }); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/store/products/:id', async (req, res) => {
    try {
        const allowed = {};
        if (req.body.name !== undefined) allowed.name = String(req.body.name).trim();
        if (req.body.price !== undefined) allowed.price = Number(req.body.price);
        if (req.body.deliveryFee !== undefined) allowed.deliveryFee = Number(req.body.deliveryFee);
        if (req.body.badge !== undefined) allowed.badge = String(req.body.badge).trim();
        if (req.body.inStock !== undefined) allowed.inStock = Boolean(req.body.inStock);
        const updated = await Product.findByIdAndUpdate(req.params.id, allowed, { new: true });
        if (!updated) return res.status(404).json({ error: 'Product not found' });
        res.json({ success: true, product: updated });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/store/products/:id', async (req, res) => {
    try { await Product.findByIdAndDelete(req.params.id); res.json({ success: true }); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/store/products/:id/stock', async (req, res) => {
    try {
        await Product.findByIdAndUpdate(req.params.id, { inStock: req.body.inStock, sizes: req.body.sizes });
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/store/products/:id/vote', async (req, res) => {
    try {
        const prod = await Product.findById(req.params.id);
        if (!prod) return res.status(404).json({ error: 'Product not found' });
        prod.votes = (prod.votes || 0) + 1;
        await prod.save();
        res.json({ success: true, votes: prod.votes });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/store/products/:id/rate', async (req, res) => {
    try {
        const { rating } = req.body;
        const prod = await Product.findById(req.params.id);
        if (!prod) return res.status(404).json({ error: 'Product not found' });
        if (!prod.ratings) prod.ratings = [];
        prod.ratings.push(Number(rating));
        await prod.save();
        res.json({ success: true, ratings: prod.ratings });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/store/products/:id/wishlist', async (req, res) => {
    try {
        const delta = Number(req.body.delta);
        const step = delta === -1 ? -1 : 1;
        const prod = await Product.findById(req.params.id);
        if (!prod) return res.status(404).json({ error: 'Product not found' });
        prod.wishlistCount = Math.max(0, Number(prod.wishlistCount || 0) + step);
        await prod.save();
        res.json({ success: true, wishlistCount: prod.wishlistCount });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/store/products/:id/reviews', async (req, res) => {
    try {
        const prod = await Product.findById(req.params.id).select('reviews ratings');
        if (!prod) return res.status(404).json({ error: 'Product not found' });
        res.json({ reviews: prod.reviews || [], ratings: prod.ratings || [] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/store/products/:id/reviews', async (req, res) => {
    try {
        const { reviewerName, rating, comment, photoUrl, date } = req.body;
        const prod = await Product.findById(req.params.id);
        if (!prod) return res.status(404).json({ error: 'Product not found' });

        if (!prod.reviews) prod.reviews = [];
        const newReview = {
            reviewerName: reviewerName || 'Customer',
            rating: Number(rating) || 5,
            comment: comment || '',
            photoUrl: photoUrl || '',
            date: date || new Date().toLocaleDateString()
        };
        prod.reviews.unshift(newReview);

        if (!prod.ratings) prod.ratings = [];
        prod.ratings.push(Number(rating) || 5);

        await prod.save();
        res.status(201).json({ success: true, review: newReview, reviews: prod.reviews, ratings: prod.ratings });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/store/products/:id/faqs', async (req, res) => {
    try {
        const prod = await Product.findById(req.params.id).select('faqs');
        if (!prod) return res.status(404).json({ error: 'Product not found' });
        res.json({ faqs: prod.faqs || [] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/store/products/:id/faqs', async (req, res) => {
    try {
        const { q, a } = req.body;
        if (!q) return res.status(400).json({ error: 'Question is required' });
        const prod = await Product.findById(req.params.id);
        if (!prod) return res.status(404).json({ error: 'Product not found' });

        if (!prod.faqs) prod.faqs = [];
        const newFaq = { q, a: a || 'Submitted! Our team will update the answer shortly.' };
        prod.faqs.push(newFaq);
        await prod.save();
        res.status(201).json({ success: true, faq: newFaq, faqs: prod.faqs });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/store/products/:id/faqs/:idx', async (req, res) => {
    try {
        const idx = Number(req.params.idx);
        const prod = await Product.findById(req.params.id);
        if (!prod) return res.status(404).json({ error: 'Product not found' });
        if (!Array.isArray(prod.faqs) || idx < 0 || idx >= prod.faqs.length) {
            return res.status(404).json({ error: 'FAQ item not found' });
        }
        prod.faqs.splice(idx, 1);
        await prod.save();
        res.json({ success: true, faqs: prod.faqs });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/store/orders', async (req, res) => {
    try { const orders = await StoreOrder.find(); res.json(orders); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/store/orders', async (req, res) => {
    try { const o = new StoreOrder(req.body); await o.save(); res.json({ success: true, o }); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/store/orders/:id', async (req, res) => {
    try {
        const { status, customMessage } = req.body;
        let updateObj = {};
        if (status) {
            updateObj.status = status;
            await StoreOrder.findByIdAndUpdate(req.params.id, { $push: { timeline: { title: status, time: new Date().toLocaleString() } }, status });
        }
        if (customMessage !== undefined) updateObj.customMessage = customMessage;
        await StoreOrder.findByIdAndUpdate(req.params.id, updateObj);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/store/orders/:id', async (req, res) => {
    try { await StoreOrder.findByIdAndDelete(req.params.id); res.json({ success: true }); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/store/subscribers', async (req, res) => {
    try { const subs = await StoreSubscriber.find(); res.json(subs); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/store/subscribers', async (req, res) => {
    try { const s = new StoreSubscriber(req.body); await s.save(); res.json({ success: true }); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/store/subscribers/:id', async (req, res) => {
    try { await StoreSubscriber.findByIdAndDelete(req.params.id); res.json({ success: true }); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/store/qrs', async (req, res) => {
    try { const qrs = await StoreQR.find(); res.json(qrs); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/store/qrs', async (req, res) => {
    try { const q = new StoreQR(req.body); await q.save(); res.json({ success: true }); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/store/qrs/:id', async (req, res) => {
    try { await StoreQR.findByIdAndDelete(req.params.id); res.json({ success: true }); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/store/drops', async (req, res) => {
    try { const drops = await ComingSoonDrop.find(); res.json(drops); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/store/drops', async (req, res) => {
    try { const d = new ComingSoonDrop(req.body); await d.save(); res.json({ success: true }); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/store/drops/:id', async (req, res) => {
    try { await ComingSoonDrop.findByIdAndDelete(req.params.id); res.json({ success: true }); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/store/campaigns', async (req, res) => {
    try { const camps = await Campaign.find(); res.json(camps); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/store/campaigns', async (req, res) => {
    try { const c = new Campaign(req.body); await c.save(); res.json({ success: true, c }); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/store/campaigns/:id', async (req, res) => {
    try { await Campaign.findByIdAndDelete(req.params.id); res.json({ success: true }); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

const STORE_PORT = process.env.STORE_PORT || 5001;
app.listen(STORE_PORT, () => {
    console.log(`Hoknex Store Server running on port ${STORE_PORT} 🛍️`);
});
