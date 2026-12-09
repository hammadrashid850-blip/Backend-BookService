const supabase = require('../config/supabase'); // NAYA
const { uploadBase64ToSupabase } = require('../config/supabaseStorage'); // NAYA - Pics ke liye
const bcrypt = require('bcryptjs');

const TEST_MODE = false; // FIX - TEST OFF - Ab Asli 31 Din wala Lock chalega
const TOTAL_DAYS = 31;
const TOTAL_MS = 31 * 24 * 60 * 60 * 1000; // FIX - 31 Din

const normalizePhone = (phone) => {
  if (!phone || typeof phone !== 'string') return '';
  let s = phone.replace(/\D/g, '');
  if (s.startsWith('0092')) s = '0' + s.slice(4);
  else if (s.startsWith('92') && s.length === 12) s = '0' + s.slice(2);
  if (s.length === 10 && !s.startsWith('0')) s = '0' + s;
  return s;
};

const normalizeCountryCode = (code) => {
  if (!code) return '';
  let s = String(code).replace(/\D/g, '');
  if (s.startsWith('0092')) s = s.slice(4);
  else if (s.startsWith('92')) s = s.slice(2);
  return '0';
};

const publicUser = (user) => {
  if (!user) return null;
  const result = { ...user };
  delete result.pin;
  // Frontend wale format me
  result._id = result.id;
  result.photo = result.photo || '';
  return result;
};

// Payment - Ab File me nahi, Supabase me
const getPaymentFromDB = async () => {
  const { data } = await supabase.from('payment_settings').select('*').eq('id', 1).maybeSingle();
  if (!data) return { qr: '', whatsappNumber: '' };
  return { qr: data.qr_url || '', whatsappNumber: data.whatsapp_number || '' };
};

const savePaymentToDB = async (qr, wa) => {
  const update = { id: 1, updated_at: new Date().toISOString() };
  if (qr !== undefined && qr !== null) update.qr_url = qr;
  if (wa !== undefined && wa !== null) update.whatsapp_number = String(wa).trim();
  await supabase.from('payment_settings').upsert(update, { onConflict: 'id' });
};

const validatePhoneFirstDigit = async (phone) => {
  const { data: countries } = await supabase.from('countries').select('*').eq('is_active', true);
  if (!countries || countries.length === 0) {
    // Agar Countries Table me kuch nahi hai to check mat karo, aage jaane do
    return null;
  }
  const matched = countries.find(c => {
    const code = normalizeCountryCode(c.code);
    return code && phone.startsWith(code);
  });
  if (!matched) return 'Phone number ka country code active Country record se match nahi hua';
  const allowed = String(matched.first_digit ?? matched.first_digits ?? '').replace(/[^0-9]/g, '');
  if (!allowed) return `${matched.name} ka First Digit rule AdminPanel me set nahi hai`;
  let localNumber = phone.startsWith('0') ? phone.slice(1) : phone;
  if (!localNumber || !allowed.includes(localNumber.charAt(0))) {
    return `${matched.name} ka Number ${allowed.length > 1 ? allowed.split('').join(', ') + ' me se kisi ek' : allowed} se shuru hona chahiye`;
  }
  return null;
};

const getUserByPhone = async (phone) => {
  const { data } = await supabase.from('users').select('*').eq('phone', phone).maybeSingle();
  return data;
};

exports.checkPhone = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    if (!phone) return res.status(400).json({ success: false, message: 'Valid phone chahiye' });
    const user = await getUserByPhone(phone);
    res.json({
      success: true,
      exists: Boolean(user && user.pin),
      isNewUser: !user || !user.pin,
      user: user ? publicUser(user) : null,
    });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.savePhone = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    if (!phone) return res.status(400).json({ success: false, message: 'Valid phone chahiye' });
    const firstDigitError = await validatePhoneFirstDigit(phone);
    if (firstDigitError) {
      return res.status(400).json({ success: false, message: firstDigitError });
    }
    let user = await getUserByPhone(phone);
    if (!user) {
      const { data, error } = await supabase.from('users').insert([{ phone }]).select().single();
      if (error) throw new Error(error.message);
      user = data;
    }
    res.json({
      success: true,
      message: 'Phone Check Ho Gaya',
      isNewUser: !user || !user.pin,
      user: user ? publicUser(user) : null,
    });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.savePin = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const { pin } = req.body;
    if (!phone) return res.status(400).json({ success: false, message: 'Valid phone chahiye' });
    const firstDigitError = await validatePhoneFirstDigit(phone);
    if (firstDigitError) {
      return res.status(400).json({ success: false, message: firstDigitError });
    }
    if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) {
      return res.status(400).json({ success: false, message: '4 Digit PIN Chahiye' });
    }
    let user = await getUserByPhone(phone);
    if (user && user.pin) {
      return res.status(409).json({ success: false, message: 'Is number ka PIN pehle se bana hua hai' });
    }
    const hashedPin = await bcrypt.hash(pin, 10);
    if (user) {
      const { data, error } = await supabase.from('users').update({ pin: hashedPin }).eq('phone', phone).select().single();
      if (error) throw new Error(error.message);
      user = data;
    } else {
      const { data, error } = await supabase.from('users').insert([{ phone, pin: hashedPin }]).select().single();
      if (error) throw new Error(error.message);
      user = data;
    }
    res.json({ success: true, message: 'PIN Save Ho Gaya', user: publicUser(user) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.verifyPin = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const { pin } = req.body;
    if (!phone || !pin) return res.status(400).json({ success: false, message: 'Phone aur PIN dono chahiye' });
    const user = await getUserByPhone(phone);
    if (!user) return res.status(404).json({ success: false, message: 'User nahi mila' });
    if (!user.pin) return res.status(400).json({ success: false, message: 'PIN bana hua nahi hai. Naya PIN banao.' });
    const isHashedPin = /^\$2[aby]\$/.test(user.pin);
    const isValidPin = isHashedPin ? await bcrypt.compare(pin, user.pin) : user.pin === pin;
    if (!isValidPin) return res.status(401).json({ success: false, message: 'Galat PIN. Purana PIN likho.' });
    if (!isHashedPin) {
      const hashed = await bcrypt.hash(pin, 10);
      await supabase.from('users').update({ pin: hashed }).eq('phone', phone);
    }
    res.json({ success: true, message: 'PIN Sahi Hai', user: publicUser(user) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.saveCity = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const { city, country } = req.body;
    const update = {};
    if (city !== undefined) update.city = city;
    if (country !== undefined) update.country = country;
    const { data: user, error } = await supabase.from('users').update(update).eq('phone', phone).select().single();
    if (error || !user) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    res.json({ success: true, message: 'City Save Ho Gayi', user: publicUser(user) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.saveName = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const { name, email } = req.body;
    const update = {};
    if (name !== undefined) update.name = name;
    if (email !== undefined) update.email = email;
    const { data: user, error } = await supabase.from('users').update(update).eq('phone', phone).select().single();
    if (error || !user) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    res.json({ success: true, message: 'Name Save Ho Gaya', user: publicUser(user) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.saveEmail = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const { email } = req.body;
    if (!phone || !email) return res.status(400).json({ success: false, message: 'Phone aur Email dono chahiye' });
    const { data: user, error } = await supabase.from('users').update({ email }).eq('phone', phone).select().single();
    if (error || !user) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    res.json({ success: true, message: 'Email Save Ho Gayi', user: publicUser(user) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.savePhoto = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    let { photo } = req.body;
    if (!phone || !photo) return res.status(400).json({ success: false, message: 'Phone aur Photo dono chahiye' });
    // Photo agar base64 hai to pehle Supabase Storage par daalo, Link lo
    if (photo && photo.startsWith('data:image')) {
      photo = await uploadBase64ToSupabase(photo, 'profile');
    }
    const { data: user, error } = await supabase.from('users').update({ photo }).eq('phone', phone).select().single();
    if (error || !user) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    res.json({ success: true, message: 'Photo Save Ho Gayi', user: publicUser(user) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.saveRole = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const { role } = req.body;
    if (!phone || !role) return res.status(400).json({ success: false, message: 'Phone aur Role dono chahiye' });
    const { data: user, error } = await supabase.from('users').update({ role, is_active: true, last_seen: new Date().toISOString() }).eq('phone', phone).select().single();
    if (error || !user) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    res.json({ success: true, message: 'Role Save Ho Gaya', user: publicUser(user) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.saveProfile = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    let { name, email, photo, country, city, role } = req.body;
    if (!phone) return res.status(400).json({ success: false, message: 'Phone chahiye' });
    const firstDigitError = await validatePhoneFirstDigit(phone);
    if (firstDigitError) {
      return res.status(400).json({ success: false, message: firstDigitError });
    }
    // Photo agar base64 hai to Supabase Storage par daalo
    if (photo && photo.startsWith('data:image')) {
      photo = await uploadBase64ToSupabase(photo, 'profile');
    }
    const update = { last_seen: new Date().toISOString() };
    if (name !== undefined) update.name = name;
    if (email !== undefined) update.email = email;
    if (photo !== undefined) update.photo = photo;
    if (country !== undefined) update.country = country;
    if (city !== undefined) update.city = city;
    if (role !== undefined) update.role = role;

    let user = await getUserByPhone(phone);
    if (user) {
      const { data, error } = await supabase.from('users').update(update).eq('phone', phone).select().single();
      if (error) throw new Error(error.message);
      user = data;
    } else {
      const { data, error } = await supabase.from('users').insert([{ phone, ...update }]).select().single();
      if (error) throw new Error(error.message);
      user = data;
    }
    res.json({ success: true, message: 'Profile Save Ho Gaya', user: publicUser(user) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.heartbeat = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    if (!phone) return res.status(400).json({ success: false, message: 'Valid phone chahiye' });
    await supabase.from('users').update({ is_active: true, last_seen: new Date().toISOString() }).eq('phone', phone);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.getActiveWorkers = async (req, res) => {
  try {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const { data: workers, error } = await supabase.from('users').select('*').eq('role', 'worker').neq('name', '').gte('last_seen', thirtyDaysAgo).order('updated_at', { ascending: false });
    if (error) throw new Error(error.message);
    res.json({ success: true, workers: (workers || []).map(publicUser) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.deleteAccount = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const email = req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    if (!phone && !email) {
      return res.status(400).json({ success: false, message: 'Phone ya Email chahiye' });
    }
    const phoneVariants = [];
    if (phone) {
      phoneVariants.push(phone);
      if (phone.startsWith('92')) {
        phoneVariants.push('0' + phone.slice(2));
        phoneVariants.push(phone.slice(2));
        phoneVariants.push('+' + phone);
      }
      if (phone.startsWith('0')) {
        phoneVariants.push('92' + phone.slice(1));
        phoneVariants.push(phone.slice(1));
      }
    }
    const deleted = {};
    if (phone) {
      const { data: u } = await supabase.from('users').delete().eq('phone', phone).select();
      deleted.users = u ? u.length : 0;
      const { data: p } = await supabase.from('products').delete().in('phone', phoneVariants).select();
      deleted.products = p ? p.length : 0;
      const { data: c1 } = await supabase.from('worker_cards').delete().in('phone', phoneVariants).select();
      const { data: c2 } = await supabase.from('worker_cards').delete().in('owner_phone', phoneVariants).select();
      deleted.cards = (c1 ? c1.length : 0) + (c2 ? c2.length : 0);
    } else {
      const { data: u } = await supabase.from('users').delete().eq('email', email).select();
      deleted.users = u ? u.length : 0;
      deleted.products = 0;
      deleted.cards = 0;
    }
    console.log('SAFE DELETE DONE:', deleted);
    return res.json({ success: true, message: 'Account + Products + Cards sab delete ho gaya', deleted });
  } catch (e) {
    console.log('Delete account error:', e.message);
    return res.status(500).json({ success: false, message: e.message });
  }
};

exports.startSubscription = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    if (!phone) return res.status(400).json({ success: false, message: 'Phone chahiye' });
    const user = await getUserByPhone(phone);
    if (!user) return res.status(404).json({ success: false, message: 'User nahi mila' });
    if (!user.shop_sub_start) {
      const { data, error } = await supabase.from('users').update({ shop_sub_start: new Date().toISOString(), shop_force_lock: false, shop_lock_approved: false }).eq('phone', phone).select().single();
      if (error) throw new Error(error.message);
      return res.json({ success: true, message: '31 Din Shuru Ho Gaye', shopSubStart: data.shop_sub_start });
    }
    res.json({ success: true, message: '31 Din Shuru Ho Gaye', shopSubStart: user.shop_sub_start });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.getLockStatus = async (req, res) => {
  try {
    const phone = normalizePhone(req.params.phone);
    if (!phone) return res.status(400).json({ success: false, message: 'Phone chahiye' });
    const user = await getUserByPhone(phone);
    if (!user || !user.shop_sub_start) {
      return res.json({ success: true, isLocked: false, daysLeft: TOTAL_DAYS, daysUsed: 0, shopForceLock: false });
    }
    const elapsedMs = new Date() - new Date(user.shop_sub_start);
    const used = Math.floor(elapsedMs / (24 * 60 * 60 * 1000));
    const safeUsed = used < 0 ? 0 : used;
    const left = TOTAL_DAYS - safeUsed;
    const isLocked = elapsedMs >= TOTAL_MS || user.shop_force_lock === true;
    res.json({ success: true, isLocked, daysLeft: left > 0 ? left : 0, daysUsed: safeUsed, shopForceLock: user.shop_force_lock, shopSubStart: user.shop_sub_start });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

const unlockShopByPhone = async (phone, source = 'admin') => {
  const user = await getUserByPhone(phone);
  if (!user) return null;
  const { data, error } = await supabase.from('users').update({
    shop_sub_start: new Date().toISOString(),
    shop_last_pay: new Date().toISOString(),
    shop_force_lock: false,
    shop_lock_approved: true,
    last_payment_source: source,
  }).eq('phone', phone).select().single();
  if (error) return null;
  return data;
};

exports.unlockShop = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    if (!phone) return res.status(400).json({ success: false, message: 'Phone chahiye' });
    const user = await unlockShopByPhone(phone, 'admin');
    if (!user) return res.status(404).json({ success: false, message: 'Shop nahi mili' });
    res.json({ success: true, message: 'Admin ne Approve kar diya, Shop Unlock Ho Gayi, Naye 31 Din Shuru' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.lockShop = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    if (!phone) return res.status(400).json({ success: false, message: 'Phone chahiye' });
    const user = await getUserByPhone(phone);
    if (!user) return res.status(404).json({ success: false, message: 'Shop nahi mili' });
    await supabase.from('users').update({ shop_force_lock: true, shop_lock_approved: false }).eq('phone', phone);
    res.json({ success: true, message: 'Shop Lock Kar Di Gayi' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.reportShopLock = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const isLocked = req.body.isLocked;
    const daysUsed = req.body.daysUsed;
    if (phone) {
      console.log('Lock Report mili:', phone, 'Locked:', isLocked, 'DaysUsed:', daysUsed);
    }
    res.json({ success: true, message: 'Lock Report Save Ho Gayi' });
  } catch (e) {
    res.json({ success: true, message: 'Lock Report mil gayi' });
  }
};

// Payment Settings - Ab File me nahi, Supabase me + QR Pic Supabase Storage par
exports.getPaymentSettings = async (req, res) => {
  const d = await getPaymentFromDB();
  console.log('QR MANGI GAYI - Length:', d.qr ? d.qr.length : 0, 'Last:', d.qr ? d.qr.slice(-20) : 'KHALLI');
  res.json({ success: true, qrUrl: d.qr, qr: d.qr, qrImage: d.qr, whatsappNumber: d.whatsappNumber, whatsapp: d.whatsappNumber });
};

exports.savePaymentSettings = async (req, res) => {
  let qr = req.body.qrUrl || req.body.qr || req.body.qrImage || req.body.image || req.body.pic || '';
  const wa = req.body.whatsappNumber || req.body.whatsapp || req.body.paymentWhatsapp || '';
  console.log('SAVE PAYMENT AAYA - QR Length:', qr ? qr.length : 0, 'WhatsApp:', wa, 'Body Keys:', Object.keys(req.body || {}));
  if (qr && qr.startsWith('data:image')) {
    qr = await uploadBase64ToSupabase(qr, 'payment'); // Supabase Storage
  }
  if (qr) {
    await savePaymentToDB(qr, wa);
  } else if (wa) {
    await savePaymentToDB(undefined, wa);
  }
  const d = await getPaymentFromDB();
  console.log('QR SAVE HO GAYA - Nayi Length:', d.qr.length);
  res.json({ success: true, message: 'QR + WhatsApp Save ho gaya', whatsappNumber: d.whatsappNumber, qrLength: d.qr.length });
};

exports.uploadPaymentQr = async (req, res) => {
  let qr = req.body.qrUrl || req.body.qr || req.body.qrImage || req.body.image || req.body.pic || '';
  const wa = req.body.whatsappNumber || req.body.whatsapp || req.body.paymentWhatsapp || '';
  console.log('UPLOAD QR AAYA - Length:', qr ? qr.length : 0, 'WhatsApp:', wa);
  if (!qr || qr.length < 100) return res.json({ success: false, message: 'Pehle QR Pic select karo!' });
  if (qr.startsWith('data:image')) {
    qr = await uploadBase64ToSupabase(qr, 'payment'); // Supabase Storage
  }
  await savePaymentToDB(qr, wa);
  const d = await getPaymentFromDB();
  res.json({ success: true, message: 'QR + WhatsApp Save ho gaya', whatsappNumber: d.whatsappNumber, qrLength: d.qr.length });
};

exports.getPaymentAccounts = async (req, res) => {
  const d = await getPaymentFromDB();
  if (d.qr || d.whatsappNumber) {
    return res.json({ success: true, accounts: [{ qrUrl: d.qr, qr: d.qr, whatsappNumber: d.whatsappNumber, whatsapp: d.whatsappNumber }], count: 1 });
  }
  res.json({ success: true, accounts: [], count: 0 });
};

exports.deletePaymentAccount = async (req, res) => {
  await supabase.from('payment_settings').delete().eq('id', 1);
  res.json({ success: true, message: 'QR + WhatsApp Delete ho gaya' });
};

exports.getLockedShops = async (req, res) => {
  try {
    const { data: all } = await supabase.from('users').select('*').order('updated_at', { ascending: false });
    const locked = [];
    for (const u of (all || [])) {
      if (!u.shop_sub_start && !u.shop_force_lock) continue;
      const elapsedMs = u.shop_sub_start ? (new Date() - new Date(u.shop_sub_start)) : 0;
      const used = Math.floor(elapsedMs / (24 * 60 * 60 * 1000));
      const safeUsed = used < 0 ? 0 : used;
      const left = TOTAL_DAYS - safeUsed;
      const isLocked = elapsedMs >= TOTAL_MS || u.shop_force_lock === true;
      if (!isLocked) continue;
      locked.push({
        _id: u.id,
        phone: u.phone,
        name: u.name || 'Naam nahi hai',
        email: u.email || '',
        city: u.city || '',
        country: u.country || '',
        photo: u.photo || '',
        role: u.role || 'shop',
        shopSubStart: u.shop_sub_start,
        shopLastPay: u.shop_last_pay || null,
        daysUsed: safeUsed,
        daysLeft: left > 0 ? left : 0,
        isLocked: true,
        shopForceLock: u.shop_force_lock || false,
        shopLockApproved: u.shop_lock_approved || false,
        lastSeen: u.last_seen || null,
        lastPaymentSource: u.last_payment_source || 'admin',
      });
    }
    res.json({ success: true, lockedShops: locked, count: locked.length });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.getAllShopsForAdmin = async (req, res) => {
  try {
    const { data: all } = await supabase.from('users').select('*').eq('role', 'shop').order('updated_at', { ascending: false });
    const shops = (all || []).map((u) => {
      let daysUsed = 0;
      let daysLeft = TOTAL_DAYS;
      let isLocked = false;
      if (u.shop_sub_start) {
        const elapsedMs = new Date() - new Date(u.shop_sub_start);
        const used = Math.floor(elapsedMs / (24 * 60 * 60 * 1000));
        daysUsed = used < 0 ? 0 : used;
        daysLeft = TOTAL_DAYS - daysUsed;
        if (daysLeft < 0) daysLeft = 0;
        isLocked = elapsedMs >= TOTAL_MS || u.shop_force_lock === true;
      }
      return {
        _id: u.id,
        phone: u.phone,
        name: u.name || 'Naam nahi hai',
        email: u.email || '',
        city: u.city || '',
        country: u.country || '',
        photo: u.photo || '',
        role: u.role || 'shop',
        shopSubStart: u.shop_sub_start || null,
        shopLastPay: u.shop_last_pay || null,
        daysUsed,
        daysLeft,
        isLocked,
        shopForceLock: u.shop_force_lock || false,
        lastPaymentSource: u.last_payment_source || 'admin',
      };
    });
    res.json({ success: true, shops, count: shops.length });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

// ===== ADMIN DELETE SHOP - Admin Panel ke Delete Button se chalega =====
// Sirf usi Shop ka Name, Number, PIN, Gmail, Pic, Product, Card delete hoga
// Dusri Shop ka kuch nahi hoga - Jaise wo Shop kabhi thi hi nahi
exports.deleteShopForAdmin = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone || req.body.fullPhone || req.query.phone);
    if (!phone) return res.status(400).json({ success: false, message: 'Shop ka Phone nahi mila' });

    const phoneVariants = [phone];
    if (phone.startsWith('92')) {
      phoneVariants.push('0' + phone.slice(2));
      phoneVariants.push(phone.slice(2));
      phoneVariants.push('+' + phone);
    }
    if (phone.startsWith('0')) {
      phoneVariants.push('92' + phone.slice(1));
      phoneVariants.push(phone.slice(1));
      phoneVariants.push('+92' + phone.slice(1));
    }

    const deleted = {};

    // 1. Products - Is Shop ke sare Products
    try {
      const { data: p } = await supabase.from('products').delete().in('phone', phoneVariants).select();
      deleted.products = p ? p.length : 0;
    } catch (e) { deleted.products = 0; }
    try { await supabase.from('products').delete().in('owner_phone', phoneVariants); } catch (e) {}
    try { await supabase.from('products').delete().in('shop_phone', phoneVariants); } catch (e) {}

    // 2. Worker Cards - Is Shop ke sare Cards
    try {
      const { data: c1 } = await supabase.from('worker_cards').delete().in('phone', phoneVariants).select();
      const { data: c2 } = await supabase.from('worker_cards').delete().in('owner_phone', phoneVariants).select();
      deleted.cards = (c1 ? c1.length : 0) + (c2 ? c2.length : 0);
    } catch (e) { deleted.cards = 0; }

    // 3. User - Name, Number, PIN, Gmail, Pic sab isi me hai - Sab se aakhir me delete
    const { data: u } = await supabase.from('users').delete().eq('phone', phone).select();
    deleted.users = u ? u.length : 0;

    console.log('🗑️ Admin ne Shop Delete ki:', phone, deleted, '- Jaise kabhi thi hi nahi');
    return res.json({ success: true, message: 'Shop ka Sara Data Delete ho gaya - Jaise kabhi thi hi nahi', deleted });
  } catch (e) {
    console.log('Admin Delete Shop Error:', e.message);
    return res.status(500).json({ success: false, message: e.message });
  }
};