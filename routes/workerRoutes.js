const express = require('express');
const router = express.Router();
const supabase = require('../config/supabase');
const { uploadBase64ToR2: uploadBase64ToSupabase } = require('../config/r2Storage');

const MAX_WORKER_CARDS = parseInt(process.env.MAX_WORKER_CARDS) || 3;

const phoneVariants = (phone) => {
  const p = (typeof phone === 'string' ? phone.replace(/\D/g, '') : '');
  if (!p) return [];
  const list = [p];
  if (p.startsWith('92')) {
    list.push('0' + p.slice(2));
    list.push(p.slice(2));
    list.push('+' + p);
  }
  if (p.startsWith('0')) {
    list.push('92' + p.slice(1));
    list.push(p.slice(1));
  }
  return [...new Set(list)];
};

async function safeUploadPhoto(photo, folder) {
  let finalPhoto = photo || '';
  if (finalPhoto && finalPhoto.startsWith('data:image')) {
    try {
      finalPhoto = await uploadBase64ToSupabase(finalPhoto, folder);
    } catch (e) {
      console.log('Photo R2 upload fail, dummy photo lagegi:', e.message);
      finalPhoto = 'https://i.pravatar.cc/100?img=22';
    }
  }
  if (finalPhoto && !finalPhoto.startsWith('http')) {
    finalPhoto = 'https://i.pravatar.cc/100?img=22';
  }
  return finalPhoto;
}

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
    workerPhone: row.phone,
    cardPhone: row.phone,
    displayPhone: row.phone,
    contactPhone: row.phone,
    name: row.name,
    category: row.category,
    photo: row.pic_url,
    profilePic: row.pic_url,
    photoUrl: row.pic_url,
    city: row.city,
    cityName: row.city,
    shopCity: row.city,
    location: row.city,
    area: row.area || '',
    workerArea: row.area || '',
    country: row.country || '',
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

router.post('/save-profile', async (req, res) => {
  try {
    const { phone, name, profilePic, category, area, workerArea, city } = req.body;
    if (!phone) return res.json({ success: false, message: 'Phone chahiye' });
    let finalPic = await safeUploadPhoto(profilePic || '', 'profile');
    const finalArea = String(area || workerArea || '').trim();
    const { data: existing } = await supabase
      .from('users')
      .select('*')
      .eq('phone', phone)
      .maybeSingle();
    let worker;
    if (existing) {
      const update = {
        name: name || existing.name,
        photo: finalPic || existing.photo,
        category: category || existing.category,
      };
      if (finalArea) update.area = finalArea;
      if (city) update.city = city;
      const { data, error } = await supabase
        .from('users')
        .update(update)
        .eq('phone', phone)
        .select()
        .single();
      if (error) throw new Error(error.message);
      worker = data;
    } else {
      const { data, error } = await supabase
        .from('users')
        .insert([{ phone, name: name || '', photo: finalPic, category: category || '', area: finalArea, city: city || '' }])
        .select()
        .single();
      if (error) throw new Error(error.message);
      worker = data;
    }
    const formatted = {
      ...worker,
      profilePic: worker.photo,
      photo: worker.photo,
      photoUrl: worker.photo,
      area: worker.area || '',
      workerArea: worker.area || '',
    };
    res.json({ success: true, worker: formatted });
  } catch (e) {
    res.json({ success: false, message: e.message });
  }
});

router.post('/save-card', async (req, res) => {
  try {
    const { ownerPhone, phone, name, profilePic, photo, category, city, cityName, shopCity, location, country, area, workerArea } = req.body;
    const normalizedOwnerPhone = typeof ownerPhone === 'string' ? ownerPhone.replace(/\D/g, '') : '';
    if (!normalizedOwnerPhone) {
      return res.status(400).json({ success: false, message: 'Owner phone chahiye' });
    }
    if (!phone) return res.status(400).json({ success: false, message: 'Card phone chahiye' });
    const variants = phoneVariants(normalizedOwnerPhone);
    const { count, error: countError } = await supabase
      .from('worker_cards')
      .select('*', { count: 'exact', head: true })
      .in('owner_phone', variants);
    if (countError) return res.status(500).json({ success: false, message: countError.message });
    if (count >= MAX_WORKER_CARDS) {
      return res.status(400).json({
        success: false,
        message: `Limit Khatam! Ek Phone par sirf ${MAX_WORKER_CARDS} Worker Card add kar sakte ho. Naya add karne ke liye pehle purana delete karo.`
      });
    }
    const finalCity = (city || cityName || shopCity || location || '').toString().trim();
    let finalPhoto = await safeUploadPhoto(photo || profilePic || '', 'cards');

    // ===== AREA FIX - App se area lo, na mile to worker ke profile se uthao =====
    let finalArea = String(area || workerArea || '').trim();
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

    const { data: card, error } = await supabase
      .from('worker_cards')
      .insert([{
        owner_phone: normalizedOwnerPhone,
        phone: phone,
        name: name || '',
        category: category || '',
        pic_url: finalPhoto,
        city: finalCity || 'Karachi',
        area: finalArea,
        country: country || '',
        is_online: true,
      }])
      .select()
      .single();
    if (error) throw new Error(error.message);
    res.json({ success: true, message: `Card Add Ho Gaya ${count + 1}/${MAX_WORKER_CARDS}`, card: formatCard(card) });
  } catch (e) {
    console.log('SAVE CARD ERROR:', e.message);
    res.status(500).json({ success: false, message: e.message });
  }
});

router.post('/online-status', async (req, res) => {
  try {
    const ownerPhone = typeof (req.body.ownerPhone || req.body.phone || "") === 'string' ? (req.body.ownerPhone || req.body.phone || "").replace(/\D/g, '') : "";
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
    const city = (req.query.city || '').toString().trim();
    const area = (req.query.area || '').toString().trim();
    const { data, error } = await supabase
      .from('worker_cards')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    let workers = (data || []).map(formatCard);
    workers = workers.filter(w => w.isOnline === true);
    if (city) {
      const lowerCity = city.toLowerCase();
      workers = workers.filter(w => {
        const c1 = (w.city || '').toLowerCase();
        return c1 === lowerCity || !c1 || c1 === '';
      });
    }
    // ===== AREA FIX - Area manga ho to sirf usi area ke card =====
    if (area) {
      const lowerArea = area.toLowerCase();
      workers = workers.filter(w => (w.area || '').toLowerCase() === lowerArea);
    }
    workers = await attachRatings(workers);
    workers = sortByRatingViews(workers);
    res.json({ success: true, workers, cards: workers });
  } catch (e) {
    res.json({ success: false, message: e.message });
  }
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
    const phone = typeof req.body.phone === 'string' ? req.body.phone.replace(/\D/g, '') : '';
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

module.exports = router;