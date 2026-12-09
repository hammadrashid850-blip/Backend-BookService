const express = require('express');
const router = express.Router();
const supabase = require('../config/supabase'); // NAYA - config Folder me hai
const { uploadBase64ToSupabase } = require('../config/supabaseStorage'); // NAYA - Pics ke liye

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

// Card ko Frontend wale format me badalna - taake App ko fark na lage
function formatCard(row) {
  if (!row) return row;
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
    country: row.country || '',
  };
}

// Worker Profile Save - Supabase users Table me
router.post('/save-profile', async (req, res) => {
  try {
    const { phone, name, profilePic, category } = req.body;
    if (!phone) return res.json({ success: false, message: 'Phone chahiye' });

    // Pic agar base64 hai to pehle Supabase Storage par daalo, Link lo
    let finalPic = profilePic || '';
    if (finalPic && finalPic.startsWith('data:image')) {
      finalPic = await uploadBase64ToSupabase(finalPic, 'profile');
    }

    // Pehle check karo Worker pehle se hai ya nahi
    const { data: existing } = await supabase
      .from('users')
      .select('*')
      .eq('phone', phone)
      .maybeSingle();

    let worker;
    if (existing) {
      const { data, error } = await supabase
        .from('users')
        .update({
          name: name || existing.name,
          photo: finalPic || existing.photo,
          category: category || existing.category,
        })
        .eq('phone', phone)
        .select()
        .single();
      if (error) throw new Error(error.message);
      worker = data;
    } else {
      const { data, error } = await supabase
        .from('users')
        .insert([{ phone, name: name || '', photo: finalPic, category: category || '' }])
        .select()
        .single();
      if (error) throw new Error(error.message);
      worker = data;
    }

    // Frontend wale format me bhejo
    const formatted = {
      ...worker,
      profilePic: worker.photo,
      photo: worker.photo,
      photoUrl: worker.photo,
    };

    res.json({ success: true, worker: formatted });
  } catch (e) {
    res.json({ success: false, message: e.message });
  }
});

// Card Save - Supabase worker_cards Table me
router.post('/save-card', async (req, res) => {
  try {
    const { ownerPhone, phone, name, profilePic, photo, category, city, cityName, shopCity, location, country } = req.body;
    const normalizedOwnerPhone = typeof ownerPhone === 'string' ? ownerPhone.replace(/\D/g, '') : '';
    if (!normalizedOwnerPhone) {
      return res.status(400).json({ success: false, message: 'Owner phone chahiye' });
    }
    if (!phone) return res.status(400).json({ success: false, message: 'Card phone chahiye' });

    const variants = phoneVariants(normalizedOwnerPhone);

    // Count - Supabase se
    const { count, error: countError } = await supabase
      .from('worker_cards')
      .select('*', { count: 'exact', head: true })
      .in('owner_phone', variants);

    if (countError) return res.status(500).json({ success: false, message: countError.message });

    console.log(' Save Card - Is Phone pe pehle se:', count, '/', MAX_WORKER_CARDS);

    if (count >= MAX_WORKER_CARDS) {
      return res.status(400).json({
        success: false,
        message: `Limit Khatam! Ek Phone par sirf ${MAX_WORKER_CARDS} Worker Card add kar sakte ho. Naya add karne ke liye pehle purana delete karo.`
      });
    }

    const finalCity = (city || cityName || shopCity || location || '').toString().trim();
    console.log('💾 Card Save - City:', finalCity || 'KOI CITY NAHI AAYI');

    // Pic - Agar base64 hai to pehle Supabase Storage par daalo, Link lo
    let finalPhoto = photo || profilePic || '';
    if (finalPhoto && finalPhoto.startsWith('data:image')) {
      console.log('📸 Worker Card Pic Supabase Storage par ja rahi hai...');
      finalPhoto = await uploadBase64ToSupabase(finalPhoto, 'cards');
    }

    const { data: card, error } = await supabase
      .from('worker_cards')
      .insert([{
        owner_phone: normalizedOwnerPhone,
        phone: phone,
        name: name || '',
        category: category || '',
        pic_url: finalPhoto, // Yahan sirf Link jayega
        city: finalCity || 'Karachi',
        country: country || '',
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

// List - Supabase se
router.get('/list', async (req, res) => {
  try {
    const city = (req.query.city || '').toString().trim();
    console.log('📍 Customer Card List - City Filter:', city || 'KOI FILTER NAHI');

    const { data, error } = await supabase
      .from('worker_cards')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);

    let workers = (data || []).map(formatCard);

    // City Filter - Pehle jaisa hi, City khaali wale bhi dikhenge
    if (city) {
      const lowerCity = city.toLowerCase();
      workers = workers.filter(w => {
        const c1 = (w.city || '').toLowerCase();
        return c1 === lowerCity || !c1 || c1 === '';
      });
    }

    console.log('📍 Customer ko Cards mile:', workers.length);
    res.json({ success: true, workers, cards: workers });
  } catch (e) {
    res.json({ success: false, message: e.message });
  }
});

module.exports = router;