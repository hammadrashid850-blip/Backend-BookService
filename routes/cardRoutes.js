const express = require('express');
const router = express.Router();
const supabase = require('../config/supabase'); // Database - Supabase par hi rahega
const { uploadBase64ToR2: uploadBase64ToSupabase, deleteFromR2 } = require('../config/r2Storage'); // Pics - R2 par

const MAX_WORKER_CARDS = parseInt(process.env.MAX_WORKER_CARDS) || 3;

const normalizePhone = (phone) => (typeof phone === 'string' ? phone.replace(/\D/g, '') : '');

const phoneVariants = (phone) => {
  const p = normalizePhone(phone);
  if (!p) return [];
  const list = [p];
  if (p.startsWith('92')) { list.push('0' + p.slice(2)); list.push(p.slice(2)); list.push('+' + p); }
  if (p.startsWith('0')) { list.push('92' + p.slice(1)); list.push(p.slice(1)); }
  return [...new Set(list)];
};

const cleanCity = (c) => (typeof c === 'string' ? c.trim() : '');

// Card ko Frontend wale format me badalna - taake App ko fark na lage
function formatCard(row) {
  if (!row) return row;
  // ===== FIX - Online / Offline - Backend se App tak isOnline jayega =====
  const online = row.is_online ?? row.isOnline ?? row.online ?? true;
  const isOnline = !(online === false || online === 'false' || online === 0 || online === '0');
  return {
    ...row,
    id: row.id,
    _id: row.id,
    ownerPhone: row.owner_phone,
    phone: row.phone,
    cardPhone: row.phone,
    displayPhone: row.phone,
    contactPhone: row.phone,
    photo: row.pic_url,
    profilePic: row.pic_url,
    photoUrl: row.pic_url,
    city: row.city,
    cityName: row.city,
    shopCity: row.city,
    isOnline: isOnline,
    is_online: isOnline,
    online: isOnline,
  };
}

async function saveCardHandler(req, res) {
  try {
    const ownerPhoneRaw = req.body.ownerPhone || "";
    const ownerPhone = normalizePhone(ownerPhoneRaw);
    if (!ownerPhone) return res.status(400).json({ success: false, message: 'Phone nahi mila, pehle Login karo' });

    let cardPhone = String(req.body.cardPhone || req.body.displayPhone || req.body.contactPhone || req.body.phone || '').trim();
    cardPhone = cardPhone.replace(/[\s-]/g, '');
    if (!cardPhone) return res.status(400).json({ success: false, message: 'Card wala Number nahi mila' });

    const variants = phoneVariants(ownerPhone);

    // Count - Supabase Database se
    const { count, error: countError } = await supabase
      .from('worker_cards')
      .select('*', { count: 'exact', head: true })
      .in('owner_phone', variants);

    if (countError) return res.status(500).json({ success: false, message: countError.message });

    console.log('📍 Card Add:', count, '/', MAX_WORKER_CARDS, 'Photo:', req.body.photo ? 'HAI' : 'NAHI', '| Owner:', ownerPhone, '| Card Phone Jaisa Aaya Waisa Save:', cardPhone);

    if (count >= MAX_WORKER_CARDS) {
      return res.status(400).json({ success: false, message: `Limit Khatam! Ek Phone par sirf ${MAX_WORKER_CARDS} Card add kar sakte ho. Naya add karne ke liye pehle purana delete karo.` });
    }

    // Pic - Agar base64 hai to pehle R2 par daalo, Link lo
    let finalPhoto = req.body.photo || req.body.photoUrl || req.body.profilePic || req.body.image || '';
    if (finalPhoto && finalPhoto.startsWith('data:image')) {
      console.log('📸 Card Pic R2 par ja rahi hai...');
      finalPhoto = await uploadBase64ToSupabase(finalPhoto, 'cards');
      console.log('✅ Card Pic ka Link mil gaya:', finalPhoto);
    }

    // Data - Supabase Database me save karo
    const { data: newCard, error } = await supabase
      .from('worker_cards')
      .insert([{
        owner_phone: ownerPhone,
        phone: cardPhone,
        name: req.body.name || '',
        category: req.body.category || '',
        city: req.body.city || req.body.cityName || req.body.shopCity || 'Karachi',
        pic_url: finalPhoto, // Yahan sirf Link jayega, base64 nahi
        // ===== FIX - Naya Card bante hi Online hoga - Taake Customer ko dikhe =====
        is_online: req.body.isOnline ?? req.body.is_online ?? req.body.online ?? true,
      }])
      .select()
      .single();

    if (error) return res.status(500).json({ success: false, message: error.message });

    const formatted = formatCard(newCard);
    console.log('✅ Card Save Ho Gaya - Phone:', formatted.phone, '| Owner:', formatted.ownerPhone);
    res.json({ success: true, message: `Card Add Ho Gaya ${count + 1}/${MAX_WORKER_CARDS}`, card: formatted });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
}

router.post('/', saveCardHandler);
router.post('/save-card', saveCardHandler);

// ===== FIX - Online / Offline Route - WorkerHomeScreen isi ko call karta hai =====
// POST /worker/online-status - Body: { ownerPhone, isOnline }
// Worker Online karega to uske saare Cards Online, Offline karega to saare Offline
router.post('/online-status', async (req, res) => {
  try {
    const ownerPhone = normalizePhone(req.body.ownerPhone || req.body.phone || "");
    if (!ownerPhone) return res.status(400).json({ success: false, message: 'Phone nahi mila' });

    const raw = req.body.isOnline ?? req.body.is_online ?? req.body.online;
    const isOnline = !(raw === false || raw === 'false' || raw === 0 || raw === '0');

    const variants = phoneVariants(ownerPhone);

    const { data, error } = await supabase
      .from('worker_cards')
      .update({ is_online: isOnline })
      .in('owner_phone', variants)
      .select();

    if (error) return res.status(500).json({ success: false, message: error.message });

    console.log(isOnline ? '🟢 Worker ONLINE:' : '🔴 Worker OFFLINE:', ownerPhone, '| Cards Updated:', (data || []).length);
    res.json({ success: true, message: isOnline ? 'Online ho gaye - Card Customer ko show ho raha hai' : 'Offline ho gaye - Card Customer ko chhupa diya', isOnline, cards: (data || []).map(formatCard) });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.get('/list', async (req, res) => {
  try {
    const city = cleanCity(req.query.city || "");
    const { data, error } = await supabase
      .from('worker_cards')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) return res.status(500).json({ success: false, message: error.message });

    let cards = (data || []).map(formatCard);

    // ===== FIX - Customer wali List - Sirf Online wale Card dikhao - Offline wala chhupa do =====
    cards = cards.filter(c => c.isOnline === true);

    // City Filter - Pehle jaisa hi, City khaali wale bhi dikhenge
    if (city) {
      const lowerCity = city.toLowerCase();
      cards = cards.filter(c => {
        const c1 = (c.city || '').toLowerCase();
        const c2 = (c.cityName || '').toLowerCase();
        return c1 === lowerCity || c2 === lowerCity || !c1 || c1 === '';
      });
    }

    res.json({ success: true, cards, workers: cards });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:id', async (req, res) => {
  try {
    const { data: deleted, error } = await supabase
      .from('worker_cards')
      .delete()
      .eq('id', req.params.id)
      .select()
      .maybeSingle();

    if (error) return res.status(500).json({ success: false, message: error.message });
    if (!deleted) return res.status(404).json({ success: false, message: 'Card nahi mila' });

    // Card ki Pic bhi R2 se delete kar do
    if (deleted.pic_url) {
      try { await deleteFromR2(deleted.pic_url); } catch (e) {}
    }

    res.json({ success: true, message: 'Card delete ho gaya', card: formatCard(deleted) });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.get('/:ownerPhone', async (req, res) => {
  try {
    if (req.params.ownerPhone === 'list' || req.params.ownerPhone === 'save-card' || req.params.ownerPhone === 'online-status') return res.status(404).json({ success: false, message: 'Not found' });

    const ownerPhone = normalizePhone(req.params.ownerPhone);
    if (!ownerPhone) return res.status(400).json({ success: false, message: 'Valid owner phone chahiye' });

    const variants = phoneVariants(ownerPhone);
    const city = cleanCity(req.query.city || "");

    const { data, error } = await supabase
      .from('worker_cards')
      .select('*')
      .in('owner_phone', variants)
      .order('created_at', { ascending: false });

    if (error) return res.status(500).json({ success: false, message: error.message });

    // ===== FIX - Worker ko apne SAAB Card dikhenge - Offline wala bhi - Taake usko pata chale =====
    // Is liye yahan Online wala filter NAHI lagaya - Sirf /list me lagaya hai
    let cards = (data || []).map(formatCard);

    if (city) {
      const lowerCity = city.toLowerCase();
      cards = cards.filter(c => {
        const c1 = (c.city || '').toLowerCase();
        return c1 === lowerCity || !c1 || c1 === '';
      });
    }

    res.json({ success: true, cards });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

module.exports = router;