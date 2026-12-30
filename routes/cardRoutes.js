const express = require('express');
const router = express.Router();
const supabase = require('../config/supabase');
const { uploadBase64ToR2: uploadBase64ToSupabase, deleteFromR2 } = require('../config/r2Storage');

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

function formatCard(row) {
  if (!row) return row;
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
    area: row.area || '',
    workerArea: row.area || '',
    isOnline: isOnline,
    is_online: isOnline,
    online: isOnline,
    views: Number(row.views || 0),
    ratingAvg: Number(row.ratingAvg || 0),
    ratingCount: Number(row.ratingCount || 0),
  };
}

async function attachRatings(cards) {
  try {
    const { data: ratings } = await supabase.from('worker_card_ratings').select('card_id, rating');
    const map = {};
    (ratings || []).forEach(r => {
      const id = String(r.card_id);
      if (!map[id]) map[id] = { total: 0, count: 0 };
      map[id].total += Number(r.rating || 0);
      map[id].count += 1;
    });
    return cards.map(c => {
      const m = map[String(c.id)];
      return {
        ...c,
        ratingAvg: m ? Number((m.total / m.count).toFixed(1)) : 0,
        ratingCount: m ? m.count : 0,
      };
    });
  } catch (e) {
    return cards;
  }
}

function sortByRatingViews(cards) {
  return [...cards].sort((a, b) => {
    const scoreA = (Number(a.ratingAvg || 0) * 1000) + (Number(a.ratingCount || 0) * 50) + Number(a.views || 0);
    const scoreB = (Number(b.ratingAvg || 0) * 1000) + (Number(b.ratingCount || 0) * 50) + Number(b.views || 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return new Date(b.created_at || 0) - new Date(a.created_at || 0);
  });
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

    const { count, error: countError } = await supabase
      .from('worker_cards')
      .select('*', { count: 'exact', head: true })
      .in('owner_phone', variants);

    if (countError) return res.status(500).json({ success: false, message: countError.message });

    if (count >= MAX_WORKER_CARDS) {
      return res.status(400).json({ success: false, message: `Limit Khatam! Ek Phone par sirf ${MAX_WORKER_CARDS} Card add kar sakte ho. Naya add karne ke liye pehle purana delete karo.` });
    }

    let finalPhoto = req.body.photo || req.body.photoUrl || req.body.profilePic || req.body.image || '';
    if (finalPhoto && finalPhoto.startsWith('data:image')) {
      try {
        finalPhoto = await uploadBase64ToSupabase(finalPhoto, 'cards');
      } catch (e) {
        console.log('Card photo R2 upload fail, card dummy photo ke saath save hoga:', e.message);
        finalPhoto = 'https://i.pravatar.cc/100?img=22';
      }
    }
    if (finalPhoto && !finalPhoto.startsWith('http')) {
      finalPhoto = 'https://i.pravatar.cc/100?img=22';
    }

    // ===== AREA FIX - App se area lo, na mile to worker ke profile se uthao =====
    let finalArea = String(req.body.area || req.body.workerArea || '').trim();
    if (!finalArea) {
      try {
        const { data: ownerRows } = await supabase
          .from('users')
          .select('phone, area')
          .in('phone', variants);
        const owner = (ownerRows || []).find(u => u.area);
        if (owner) finalArea = String(owner.area).trim();
      } catch (e) {}
    }

    const { data: newCard, error } = await supabase
      .from('worker_cards')
      .insert([{
        owner_phone: ownerPhone,
        phone: cardPhone,
        name: req.body.name || '',
        category: req.body.category || '',
        city: req.body.city || req.body.cityName || req.body.shopCity || 'Karachi',
        area: finalArea,
        pic_url: finalPhoto,
        is_online: req.body.isOnline ?? req.body.is_online ?? req.body.online ?? true,
      }])
      .select()
      .single();

    if (error) return res.status(500).json({ success: false, message: error.message });

    res.json({ success: true, message: `Card Add Ho Gaya ${count + 1}/${MAX_WORKER_CARDS}`, card: formatCard(newCard) });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
}

router.post('/', saveCardHandler);
router.post('/save-card', saveCardHandler);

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

    res.json({ success: true, message: isOnline ? 'Online ho gaye - Card Customer ko show ho raha hai' : 'Offline ho gaye - Card Customer ko chhupa diya', isOnline, cards: (data || []).map(formatCard) });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.get('/list', async (req, res) => {
  try {
    const city = cleanCity(req.query.city || "");
    const area = cleanCity(req.query.area || "");
    const { data, error } = await supabase
      .from('worker_cards')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) return res.status(500).json({ success: false, message: error.message });

    let cards = (data || []).map(formatCard);
    cards = cards.filter(c => c.isOnline === true);

    if (city) {
      const lowerCity = city.toLowerCase();
      cards = cards.filter(c => {
        const c1 = (c.city || '').toLowerCase();
        const c2 = (c.cityName || '').toLowerCase();
        return c1 === lowerCity || c2 === lowerCity || !c1 || c1 === '';
      });
    }

    // ===== AREA FIX - Area manga ho to sirf usi area ke card =====
    if (area) {
      const lowerArea = area.toLowerCase();
      cards = cards.filter(c => (c.area || '').toLowerCase() === lowerArea);
    }

    cards = await attachRatings(cards);
    cards = sortByRatingViews(cards);

    res.json({ success: true, cards, workers: cards });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:id/view', async (req, res) => {
  try {
    const { data: card, error } = await supabase
      .from('worker_cards')
      .select('id, views')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) return res.status(500).json({ success: false, message: error.message });
    if (!card) return res.status(404).json({ success: false, message: 'Card nahi mila' });

    const newViews = Number(card.views || 0) + 1;
    const { error: upError } = await supabase
      .from('worker_cards')
      .update({ views: newViews })
      .eq('id', req.params.id);
    if (upError) return res.status(500).json({ success: false, message: upError.message });

    res.json({ success: true, views: newViews });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:id/rating', async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone || '');
    const rating = Number(req.body.rating);
    if (!phone) return res.status(400).json({ success: false, message: 'Pehle login karo, phir rating do' });
    if (!rating || rating < 1 || rating > 5) return res.status(400).json({ success: false, message: 'Rating 1 se 5 tak do' });

    const { error } = await supabase
      .from('worker_card_ratings')
      .upsert(
        [{ card_id: String(req.params.id), phone, rating }],
        { onConflict: 'card_id,phone' }
      );
    if (error) return res.status(500).json({ success: false, message: error.message });

    const { data: all } = await supabase
      .from('worker_card_ratings')
      .select('rating')
      .eq('card_id', String(req.params.id));

    const count = (all || []).length;
    const total = (all || []).reduce((sum, r) => sum + Number(r.rating || 0), 0);
    const ratingAvg = count ? Number((total / count).toFixed(1)) : 0;

    res.json({ success: true, message: 'Rating save ho gayi', ratingAvg, ratingCount: count });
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

    try { await supabase.from('worker_card_ratings').delete().eq('card_id', String(req.params.id)); } catch (e) {}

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

    let cards = (data || []).map(formatCard);
    cards = await attachRatings(cards);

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