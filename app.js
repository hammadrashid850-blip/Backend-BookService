require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { v2: cloudinary } = require('cloudinary'); // SIRF Ads ke liye rakha hai
const supabase = require('./config/supabase');
const { uploadPicToSupabase, uploadBase64ToSupabase } = require('./config/supabaseStorage'); // NAYA - Baaki sab Pics ke liye
const userRoutes = require('./routes/userRoutes');
const workerRoutes = require('./routes/workerRoutes');
const productRoutes = require('./routes/productRoutes');

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// ===== HEALTH CHECK - cron-job.org ke liye - Render ko jagaye rakhne ke liye =====
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'OK', message: 'Server is awake' });
});
// ================================================================================

// Cloudinary - SIRF Ads (Admin Panel) ke liye, baaki Pics is par nahi jayengi
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Payment - Supabase Database me
const getPaymentFromDB = async () => {
  try {
    const { data } = await supabase.from('payment_settings').select('*').eq('id', 1).maybeSingle();
    if (!data) return { qr: '', whatsappNumber: '' };
    return { qr: data.qr_url || '', whatsappNumber: data.whatsapp_number || '' };
  } catch (e) { console.log('Payment DB Get Fail:', e.message); return { qr: '', whatsappNumber: '' }; }
};

const savePaymentToDB = async (qr, wa) => {
  try {
    const update = { id: 1, updated_at: new Date().toISOString() };
    if (qr) update.qr_url = qr;
    if (wa) update.whatsapp_number = String(wa).trim();
    await supabase.from('payment_settings').upsert(update, { onConflict: 'id' });
    return true;
  } catch (e) { console.log('Payment DB Save Fail:', e.message); return false; }
};

app.get('/api/payment-settings', async (req, res) => {
  const d = await getPaymentFromDB();
  console.log('QR MANGI GAYI - Supabase Length:', d.qr ? d.qr.length : 0);
  res.json({ success: true, qrUrl: d.qr, qr: d.qr, qrImage: d.qr, whatsappNumber: d.whatsappNumber, whatsapp: d.whatsappNumber });
});

app.post('/api/payment-settings', async (req, res) => {
  let qr = req.body.qrUrl || req.body.qr || req.body.qrImage || req.body.image || req.body.pic || '';
  const wa = req.body.whatsappNumber || req.body.whatsapp || req.body.paymentWhatsapp || '';
  console.log('SAVE PAYMENT AAYA - QR Length:', qr ? qr.length : 0, 'WhatsApp:', wa);
  if (!qr && !wa) return res.json({ success: false, message: 'QR ya WhatsApp kuch to bhejo' });
  if (qr && qr.startsWith('data:image')) {
    qr = await uploadBase64ToSupabase(qr, 'payment');
  }
  await savePaymentToDB(qr, wa);
  const d = await getPaymentFromDB();
  res.json({ success: true, message: 'QR + WhatsApp Save ho gaya', whatsappNumber: d.whatsappNumber, qrLength: d.qr.length });
});

app.post('/api/upload-payment-qr', async (req, res) => {
  const qr = req.body.qrUrl || req.body.qr || req.body.qrImage || req.body.image || req.body.pic || '';
  const wa = req.body.whatsappNumber || req.body.whatsapp || req.body.paymentWhatsapp || '';
  if (wa) await savePaymentToDB('', wa);
  if (!qr || qr.length < 100) return res.json({ success: false, message: 'Pehle QR Pic select karo!' });
  let finalQr = qr;
  if (qr.startsWith('data:image')) {
    finalQr = await uploadBase64ToSupabase(qr, 'payment');
  }
  await savePaymentToDB(finalQr, wa);
  res.json({ success: true, message: 'QR + WhatsApp Save ho gaya', whatsappNumber: wa });
});

app.get('/api/payment-accounts', async (req, res) => {
  const d = await getPaymentFromDB();
  if (d.qr || d.whatsappNumber) {
    return res.json({ success: true, accounts: [{ qrUrl: d.qr, qr: d.qr, whatsappNumber: d.whatsappNumber, whatsapp: d.whatsappNumber }], count: 1 });
  }
  res.json({ success: true, accounts: [], count: 0 });
});

app.delete('/api/payment-accounts', async (req, res) => {
  try { await supabase.from('payment_settings').delete().eq('id', 1); } catch (e) {}
  res.json({ success: true, message: 'QR + WhatsApp Delete ho gaya' });
});

app.post('/api/upload-photo', upload.single('photo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Photo nahi mili' });
    const fileName = `profile/${Date.now()}-${req.file.originalname}`;
    const url = await uploadPicToSupabase(req.file.buffer, fileName, req.file.mimetype);
    console.log('📸 Profile Pic Supabase Storage par gayi - Link:', url);
    res.json({ success: true, photoUrl: url, url, photo: url });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Photo Upload nahi hui: ' + e.message });
  }
});

app.post('/api/worker/upload-photo', upload.single('photo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Photo nahi mili' });
    const fileName = `cards/${Date.now()}-${req.file.originalname}`;
    const url = await uploadPicToSupabase(req.file.buffer, fileName, req.file.mimetype);
    res.json({ success: true, photoUrl: url, url, photo: url });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Photo Upload nahi hui: ' + e.message });
  }
});

app.post('/api/cards/upload-photo', upload.single('photo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Photo nahi mili' });
    const fileName = `cards/${Date.now()}-${req.file.originalname}`;
    const url = await uploadPicToSupabase(req.file.buffer, fileName, req.file.mimetype);
    res.json({ success: true, photoUrl: url, url, photo: url });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Photo Upload nahi hui: ' + e.message });
  }
});

app.post('/api/worker/add-card-direct', async (req, res) => {
  try {
    const { ownerPhone, name, phone, category, photo, photoUrl, profilePic, city, cityName } = req.body;
    if (!name || !phone || !category) return res.json({ success: false, message: 'Naam, Phone, Category lazmi hai' });
    let finalPhoto = photo || photoUrl || profilePic || 'https://i.pravatar.cc/100?img=22';
    if (finalPhoto && finalPhoto.startsWith('data:image')) {
      finalPhoto = await uploadBase64ToSupabase(finalPhoto, 'cards');
    }
    const { data: card, error } = await supabase.from('worker_cards').insert([{
      owner_phone: ownerPhone,
      name: name.trim(),
      phone: phone.trim(),
      category,
      pic_url: finalPhoto,
      city: city || cityName || 'Karachi',
      is_online: true,
    }]).select().single();
    if (error) return res.json({ success: false, message: 'Supabase me Save nahi hua: ' + error.message });
    res.json({ success: true, message: 'Card Supabase me Save ho gaya', card });
  } catch (e) {
    res.json({ success: false, message: 'Supabase me Save nahi hua: ' + e.message });
  }
});

const MY_API_KEY = process.env.ADMIN_API_KEY || "myapp-secret-key-12345";
const checkApiKey = (req, res, next) => {
  const key = req.headers['x-api-key'];
  if (key !== MY_API_KEY) {
    return res.status(401).json({ success: false, message: "Galat API Key" });
  }
  next();
};
module.exports.checkApiKey = checkApiKey;

app.use((req, res, next) => {
  if (req.url.includes('/cities') || req.url.includes('/countries')) {
    console.log(`➡️ ${req.method} ${req.url} - Body:`, req.body);
  }
  next();
});

app.get('/', (req, res) => res.send('Shop & Worker Backend Running - Supabase Storage + Cloudinary Ads'));

app.post('/api/update-last-seen', async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone) return res.json({ success: false, message: 'Phone chahiye' });
    await supabase.from('users').upsert({ phone, last_seen: new Date().toISOString() }, { onConflict: 'phone' });
    res.json({ success: true });
  } catch (e) {
    res.json({ success: false, message: e.message });
  }
});

const getLast10 = (p) => {
  if (!p) return '';
  const d = String(p).replace(/\D/g, '');
  return d.length > 10 ? d.slice(-10) : d;
};

const collectPicsFromRow = (row) => {
  const urls = [];
  if (!row || typeof row !== 'object') return urls;
  for (const val of Object.values(row)) {
    if (typeof val === 'string' && (val.includes('/pics/') || val.includes('supabase') || val.includes('storage/v1/object'))) {
      const found = val.match(/https?:\/\/[^\s"',\]]+/g);
      if (found) urls.push(...found);
      else urls.push(val);
    } else if (Array.isArray(val)) {
      val.forEach(v => {
        if (typeof v === 'string' && (v.includes('/pics/') || v.includes('supabase'))) urls.push(v);
        else if (v && typeof v === 'object') urls.push(...collectPicsFromRow(v));
      });
    } else if (val && typeof val === 'object') {
      urls.push(...collectPicsFromRow(val));
    }
  }
  return urls;
};

const deletePicsFileByUrl = async (url) => {
  try {
    if (!url || typeof url !== 'string') return;
    if (url.includes('pravatar') || url.includes('cloudinary')) return;
    console.log('🖼️ Pic Delete ki koshish:', url);
    let path = '';
    if (url.includes('/pics/')) {
      path = url.split('/pics/')[1].split('?')[0];
    } else if (url.includes('/storage/v1/object/public/')) {
      const after = url.split('/storage/v1/object/public/')[1];
      path = after.split('/').slice(1).join('/');
    } else return;
    if (!path) return;
    const cleanPath = decodeURIComponent(path);
    const { error } = await supabase.storage.from('pics').remove([cleanPath]);
    if (error) {
      const { error: error2 } = await supabase.storage.from('pics').remove([path]);
      if (error2) console.log('Storage delete fail:', cleanPath, error2.message);
      else console.log('🖼️ Storage se Pic Delete:', cleanPath);
    } else console.log('🖼️ Storage se Pic Delete:', cleanPath);
  } catch (e) { console.log('Storage delete fail:', e.message); }
};

app.delete('/api/user/admin/delete-shop', async (req, res) => {
  try {
    const phone = req.body?.phone || req.body?.fullPhone || req.query?.phone;
    if (!phone) return res.json({ success: false, message: 'Shop ka Phone nahi mila' });
    const targetLast10 = getLast10(phone);
    if (!targetLast10) return res.json({ success: false, message: 'Phone sahi nahi hai' });
    console.log('🗑️ Delete shuru - Phone:', phone, 'Last10:', targetLast10);

    let photoUrls = [];
    let userIds = [];
    let productIds = [];
    let cardIds = [];

    try {
      const { data: users } = await supabase.from('users').select('*').limit(1000);
      if (users) {
        users.forEach(u => {
          if (getLast10(u.phone) === targetLast10) {
            userIds.push(u.id);
            photoUrls.push(...collectPicsFromRow(u));
          }
        });
      }
    } catch (e) { console.log('Users fetch fail:', e.message); }

    try {
      const { data: prods } = await supabase.from('products').select('*').limit(1000);
      if (prods) {
        prods.forEach(p => {
          const phones = [p.phone, p.owner_phone, p.shop_phone, p.ownerPhone, p.shopPhone, p.user_phone].filter(Boolean);
          if (phones.some(ph => getLast10(ph) === targetLast10)) {
            productIds.push(p.id);
            photoUrls.push(...collectPicsFromRow(p));
          }
        });
      }
    } catch (e) { console.log('Products fetch fail:', e.message); }

    try {
      const { data: cards } = await supabase.from('worker_cards').select('*').limit(1000);
      if (cards) {
        cards.forEach(c => {
          const phones = [c.phone, c.owner_phone, c.ownerPhone, c.user_phone].filter(Boolean);
          if (phones.some(ph => getLast10(ph) === targetLast10)) {
            cardIds.push(c.id);
            photoUrls.push(...collectPicsFromRow(c));
          }
        });
      }
    } catch (e) { console.log('Cards fetch fail:', e.message); }

    photoUrls = [...new Set(photoUrls.filter(Boolean))];
    console.log('Milay - Users:', userIds.length, 'Products:', productIds.length, 'Cards:', cardIds.length, 'Pics:', photoUrls.length, photoUrls);

    for (const url of photoUrls) { await deletePicsFileByUrl(url); }

    if (productIds.length) { try { await supabase.from('products').delete().in('id', productIds); } catch (e) {} }
    if (cardIds.length) { try { await supabase.from('worker_cards').delete().in('id', cardIds); } catch (e) {} }

    try { await supabase.from('shop_ratings').delete().in('shop_phone', [phone]); } catch (e) {}
    try { await supabase.from('shop_ratings').delete().in('phone', [phone]); } catch (e) {}
    try { await supabase.from('locked_shops').delete().in('phone', [phone]); } catch (e) {}
    try { await supabase.from('shop_lock_reports').delete().in('phone', [phone]); } catch (e) {}

    if (userIds.length) { try { await supabase.from('users').delete().in('id', userIds); } catch (e) {} }

    console.log('✅ Delete mukammal - Database + Storage dono se:', phone, 'Users:', userIds.length, 'Pics:', photoUrls.length);
    res.json({ success: true, message: 'Shop ka Sara Data Delete ho gaya - Database + Storage dono se - Jaise kabhi thi hi nahi', deletedUsers: userIds.length, deletedProducts: productIds.length, deletedCards: cardIds.length, deletedPics: photoUrls.length });
  } catch (e) {
    console.log('Admin Delete Shop Error:', e.message);
    res.json({ success: false, message: 'Shop Delete nahi hui: ' + e.message });
  }
});

// ===== FIX - Online / Offline - Seedha server.js me - 404 se UPAR rakha hai - Taake Route mile =====
const getPhoneVariants = (rawPhone) => {
  const p = String(rawPhone || '').replace(/\D/g, '');
  if (!p) return [];
  const variants = [p];
  if (p.startsWith('92')) { variants.push('0' + p.slice(2)); variants.push(p.slice(2)); variants.push('+' + p); }
  if (p.startsWith('0')) { variants.push('92' + p.slice(1)); variants.push(p.slice(1)); }
  return [...new Set(variants)];
};

const onlineStatusHandler = async (req, res) => {
  try {
    const rawPhone = req.body.ownerPhone || req.body.phone || "";
    const p = String(rawPhone).replace(/\D/g, '');
    if (!p) return res.status(400).json({ success: false, message: 'Phone nahi mila' });
    const raw = req.body.isOnline ?? req.body.is_online ?? req.body.online;
    const isOnline = !(raw === false || raw === 'false' || raw === 0 || raw === '0');
    const variants = getPhoneVariants(p);
    const { data, error } = await supabase
      .from('worker_cards')
      .update({ is_online: isOnline })
      .in('owner_phone', variants)
      .select();
    if (error) return res.status(500).json({ success: false, message: error.message });
    console.log(isOnline ? '🟢 Worker ONLINE:' : '🔴 Worker OFFLINE:', p, '| Cards Updated:', (data || []).length);
    res.json({ success: true, message: isOnline ? 'Online ho gaye - Card Customer ko show ho raha hai' : 'Offline ho gaye - Card Customer ko chhupa diya', isOnline, cards: data || [] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
};

app.post('/api/worker/online-status', onlineStatusHandler);
app.post('/api/cards/online-status', onlineStatusHandler);

app.use('/api/ads', require('./routes/adRoutes'));
app.use('/api/user', userRoutes);
app.use('/api/users', userRoutes);
app.use('/api/worker', workerRoutes);
app.use('/api/cards', require('./routes/cardRoutes'));
app.use('/api/cities', require('./routes/cityRoutes'));
app.use('/api/countries', require('./routes/countryRoutes'));
app.use('/api', productRoutes);
app.use('/api/*', (req, res) => {
  res.status(404).json({ success: false, message: `Route nahi mila: ${req.method} ${req.originalUrl}` });
});

module.exports = app;

if (require.main === module) {
  const PORT = process.env.PORT || 5001;
  app.listen(PORT, () => console.log(`✅ Server chal raha hai ${PORT} pe - Supabase Storage + Cloudinary Ads`));
}