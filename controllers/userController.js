const supabase = require('../config/supabase');
const { uploadBase64ToR2: uploadBase64ToSupabase } = require('../config/r2Storage');
const bcrypt = require('bcryptjs');

// ✅ FINAL - 31 Din Wala Lock - Test Mode Khatam!
// Ab 1 Din = 24 Ghante, Total = 31 Din
const TOTAL_DAYS = 31;
const DAY_MS = 24 * 60 * 60 * 1000; // 1 Din = 24 Ghante
const TOTAL_MS = TOTAL_DAYS * DAY_MS; // Total = 31 Din

// ===== PURE WORLD - Sirf Admin Panel wala Logic =====
const normalizeCountryCode = (code) => {
  if (!code) return '';
  let s = String(code).replace(/\D/g, '');
  if (s.startsWith('00')) s = s.slice(2);
  return s;
};

const getCountryField = (c, ...keys) => {
  if (!c) return '';
  for (let k of keys) {
    let v = c[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return '';
};

const normalizePhone = (phone, countryCode) => {
  if (!phone || typeof phone !== 'string') return '';
  let s = phone.replace(/\D/g, '');
  if (!s) return '';
  if (s.startsWith('00')) s = s.slice(2);
  const cc = normalizeCountryCode(countryCode);
  if (cc && s.startsWith(cc) && s.length > 10) return s;
  if (s.startsWith('0')) {
    if (cc) return cc + s.slice(1);
    return s;
  }
  if (cc) return cc + s;
  return s;
};

const phoneVariants = (phone, countryCode) => {
  if (!phone) return [];
  const list = new Set();
  const norm = normalizePhone(phone, countryCode);
  list.add(norm);
  list.add('+' + norm);
  const cc = normalizeCountryCode(countryCode);
  if (cc && norm.startsWith(cc)) {
    const local = norm.slice(cc.length);
    list.add(local);
    list.add('0' + local);
    list.add('00' + norm);
  }
  if (!cc && norm.startsWith('0')) {
    list.add(norm.slice(1));
  }
  if (!cc && !norm.startsWith('0') && norm.length === 10) {
    list.add('0' + norm);
    list.add('92' + norm);
  }
  return [...list].filter(Boolean);
};

// ✅ FIX - publicUser Sirf Response me Aliases Bhejega - Database me Nahi!
const publicUser = (user) => {
  if (!user) return null;
  const result = { ...user };
  delete result.pin;
  result._id = result.id;
  result.name = result.name || '';
  result.shopName = result.name || '';
  result.email = result.email || '';
  result.gmail = result.email || '';
  result.photo = result.photo || '';
  result.profilePic = result.photo || '';
  result.pic = result.photo || '';
  return result;
};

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

const validatePhoneFirstDigit = async (phone, reqCountryCode) => {
  const { data: countries } = await supabase.from('countries').select('*').eq('is_active', true);
  if (!countries || countries.length === 0) return null;
  let matched = null;
  const wanted = normalizeCountryCode(reqCountryCode);
  if (wanted) {
    matched = countries.find(c => normalizeCountryCode(getCountryField(c, 'code', 'dialCode', 'callingCode', 'countryCode')) === wanted);
  }
  if (!matched && reqCountryCode && !wanted) {
    matched = countries.find(c => String(getCountryField(c, 'name', 'countryName', 'country') || '').toLowerCase() === String(reqCountryCode).toLowerCase());
  }
  if (!matched) {
    const sorted = [...countries].sort((a, b) => normalizeCountryCode(getCountryField(b, 'code', 'dialCode', 'callingCode', 'countryCode')).length - normalizeCountryCode(getCountryField(a, 'code', 'dialCode', 'callingCode', 'countryCode')).length);
    const phoneWithout0 = phone.startsWith('0') ? phone.slice(1) : phone;
    matched = sorted.find(c => {
      const code = normalizeCountryCode(getCountryField(c, 'code', 'dialCode', 'callingCode', 'countryCode'));
      if (!code) return false;
      if (phone.startsWith(code)) return true;
      const allowed2 = String(getCountryField(c, 'first_digit', 'first_digits', 'firstDigit', 'firstDigits') || '').replace(/[^0-9]/g, '');
      const len2Raw = getCountryField(c, 'phone_length', 'phoneLength', 'numberLength', 'phoneNumberLength');
      const len2 = len2Raw ? parseInt(len2Raw) : 0;
      if (allowed2 && allowed2.includes(phoneWithout0.charAt(0))) {
        if (!len2 || phoneWithout0.length === len2) return true;
      }
      return false;
    });
  }
  if (!matched) return 'Phone number ka country code active Country record se match nahi hua';
  let countryName = String(getCountryField(matched, 'name', 'countryName', 'country') || '').trim();
  let isIdLike = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(countryName);
  if (!countryName || isIdLike) countryName = 'Country';
  const allowed = String(getCountryField(matched, 'first_digit', 'first_digits', 'firstDigit', 'firstDigits') || '').replace(/[^0-9]/g, '');
  if (!allowed) return `${countryName} ka First Digit rule AdminPanel me set nahi hai`;
  let localNumber = phone;
  const matchedCode = normalizeCountryCode(getCountryField(matched, 'code', 'dialCode', 'callingCode', 'countryCode'));
  if (matchedCode && localNumber.startsWith(matchedCode)) localNumber = localNumber.slice(matchedCode.length);
  else if (localNumber.startsWith('0')) localNumber = localNumber.slice(1);
  const expectedLenRaw = getCountryField(matched, 'phone_length', 'phoneLength', 'numberLength', 'phoneNumberLength');
  const expectedLen = expectedLenRaw ? parseInt(expectedLenRaw) : null;
  if (expectedLen && localNumber.length !== expectedLen) {
    return `${countryName} ka Number ${expectedLen} digit ka hona chahiye`;
  }
  if (!localNumber || !allowed.includes(localNumber.charAt(0))) {
    return `${countryName} ka Number ${allowed.length > 1 ? allowed.split('').join(', ') + ' me se kisi ek' : allowed} se shuru hona chahiye`;
  }
  return null;
};

const getUserByPhone = async (phone, countryCode) => {
  const variants = phoneVariants(phone, countryCode);
  for (const v of variants) {
    const { data } = await supabase.from('users').select('*').eq('phone', v).maybeSingle();
    if (data) return data;
  }
  return null;
};

const getCountryCodeFromReq = (req) => {
  let b = req.body || {};
  let q = req.query || {};
  let v = b.countryCode || b.dialCode || b.callingCode || b.country_code || b.countryCodeValue || q.countryCode || q.dialCode || q.callingCode || '';
  if (v && /^[0-9+]+$/.test(String(v).trim())) return v;
  if (v && typeof v === 'string') return v;
  if (b.country && typeof b.country === 'string' && b.country.length < 30) return b.country;
  if (b.countryName && typeof b.countryName === 'string') return b.countryName;
  if (b.selectedCountry && typeof b.selectedCountry === 'object') {
    const sc = b.selectedCountry;
    const scCode = sc.code || sc.dialCode || sc.callingCode || sc.countryCode || '';
    if (scCode) return scCode;
    if (sc.name) return sc.name;
  }
  return '';
};

exports.checkPhone = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    if (!phone) return res.status(400).json({ success: false, message: 'Valid phone chahiye' });
    const user = await getUserByPhone(phone, cc);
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
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    if (!phone) return res.status(400).json({ success: false, message: 'Valid phone chahiye' });
    const firstDigitError = await validatePhoneFirstDigit(phone, cc);
    if (firstDigitError) {
      return res.status(400).json({ success: false, message: firstDigitError });
    }
    let user = await getUserByPhone(phone, cc);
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
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    const { pin } = req.body;
    if (!phone) return res.status(400).json({ success: false, message: 'Valid phone chahiye' });
    const firstDigitError = await validatePhoneFirstDigit(phone, cc);
    if (firstDigitError) {
      return res.status(400).json({ success: false, message: firstDigitError });
    }
    if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) {
      return res.status(400).json({ success: false, message: '4 Digit PIN Chahiye' });
    }
    let user = await getUserByPhone(phone, cc);
    if (user && user.pin) {
      return res.status(409).json({ success: false, message: 'Is number ka PIN pehle se bana hua hai' });
    }
    const hashedPin = await bcrypt.hash(pin, 10);
    if (user) {
      const { data, error } = await supabase.from('users').update({ pin: hashedPin }).eq('phone', user.phone).select().single();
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
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    const { pin } = req.body;
    if (!phone || !pin) return res.status(400).json({ success: false, message: 'Phone aur PIN dono chahiye' });
    const user = await getUserByPhone(phone, cc);
    if (!user) return res.status(404).json({ success: false, message: 'User nahi mila' });
    if (!user.pin) return res.status(400).json({ success: false, message: 'PIN bana hua nahi hai. Naya PIN banao.' });
    const isHashedPin = /^\$2[aby]\$/.test(user.pin);
    const isValidPin = isHashedPin ? await bcrypt.compare(pin, user.pin) : user.pin === pin;
    if (!isValidPin) return res.status(401).json({ success: false, message: 'Galat PIN. Purana PIN likho.' });
    if (!isHashedPin) {
      const hashed = await bcrypt.hash(pin, 10);
      await supabase.from('users').update({ pin: hashed }).eq('phone', user.phone);
    }
    res.json({ success: true, message: 'PIN Sahi Hai', user: publicUser(user) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.changePin = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    const oldPin = req.body.oldPin || req.body.old_pin || req.body.currentPin || req.body.current_pin || '';
    const newPin = req.body.newPin || req.body.new_pin || req.body.pin || '';
    if (!phone) return res.status(400).json({ success: false, message: 'Valid phone chahiye' });
    if (!oldPin || !newPin) return res.status(400).json({ success: false, message: 'Purana aur Naya PIN dono chahiye' });
    if (typeof newPin !== 'string' || !/^\d{4}$/.test(newPin)) {
      return res.status(400).json({ success: false, message: '4 Digit PIN Chahiye' });
    }
    if (String(oldPin) === String(newPin)) {
      return res.status(400).json({ success: false, message: 'Naya PIN purane PIN se alag hona chahiye' });
    }
    const user = await getUserByPhone(phone, cc);
    if (!user) return res.status(404).json({ success: false, message: 'User nahi mila' });
    if (!user.pin) return res.status(400).json({ success: false, message: 'PIN bana hua nahi hai. Naya PIN banao.' });
    const isHashedPin = /^\$2[aby]\$/.test(user.pin);
    const isValidPin = isHashedPin ? await bcrypt.compare(String(oldPin), user.pin) : user.pin === String(oldPin);
    if (!isValidPin) return res.status(401).json({ success: false, message: 'Purana PIN galat hai' });
    const hashedPin = await bcrypt.hash(String(newPin), 10);
    const { data, error } = await supabase.from('users').update({ pin: hashedPin }).eq('phone', user.phone).select().single();
    if (error) throw new Error(error.message);
    res.json({ success: true, message: 'PIN Change Ho Gaya', user: publicUser(data) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.resetPin = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    const newPin = req.body.newPin || req.body.new_pin || req.body.pin || '';
    if (!phone) return res.status(400).json({ success: false, message: 'Valid phone chahiye' });
    if (typeof newPin !== 'string' || !/^\d{4}$/.test(newPin)) {
      return res.status(400).json({ success: false, message: '4 Digit PIN Chahiye' });
    }
    const user = await getUserByPhone(phone, cc);
    if (!user) return res.status(404).json({ success: false, message: 'User nahi mila' });
    const hashedPin = await bcrypt.hash(String(newPin), 10);
    const { data, error } = await supabase.from('users').update({ pin: hashedPin }).eq('phone', user.phone).select().single();
    if (error) throw new Error(error.message);
    res.json({ success: true, message: 'Naya PIN Save Ho Gaya', user: publicUser(data) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};
exports.forgotPin = exports.resetPin;

exports.saveCity = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    const { city, country } = req.body;
    const update = {};
    if (city !== undefined) update.city = city;
    if (country !== undefined) update.country = country;
    const user = await getUserByPhone(phone, cc);
    if (!user) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    const { data, error } = await supabase.from('users').update(update).eq('phone', user.phone).select().single();
    if (error || !data) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    res.json({ success: true, message: 'City Save Ho Gayi', user: publicUser(data) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.saveName = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    const { name, email } = req.body;
    const update = {};
    if (name !== undefined) update.name = name;
    if (email !== undefined) update.email = email;
    const user = await getUserByPhone(phone, cc);
    if (!user) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    const { data, error } = await supabase.from('users').update(update).eq('phone', user.phone).select().single();
    if (error || !data) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    res.json({ success: true, message: 'Name Save Ho Gaya', user: publicUser(data) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.saveEmail = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    const { email } = req.body;
    if (!phone || !email) return res.status(400).json({ success: false, message: 'Phone aur Email dono chahiye' });
    const user = await getUserByPhone(phone, cc);
    if (!user) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    const { data, error } = await supabase.from('users').update({ email }).eq('phone', user.phone).select().single();
    if (error || !data) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    res.json({ success: true, message: 'Email Save Ho Gayi', user: publicUser(data) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.savePhoto = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    let { photo } = req.body;
    if (!phone || !photo) return res.status(400).json({ success: false, message: 'Phone aur Photo dono chahiye' });
    if (photo && photo.startsWith('data:image')) {
      photo = await uploadBase64ToSupabase(photo, 'profile');
    }
    const user = await getUserByPhone(phone, cc);
    if (!user) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    const { data, error } = await supabase.from('users').update({ photo }).eq('phone', user.phone).select().single();
    if (error || !data) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    res.json({ success: true, message: 'Photo Save Ho Gayi', user: publicUser(data) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.saveRole = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    const { role } = req.body;
    if (!phone || !role) return res.status(400).json({ success: false, message: 'Phone aur Role dono chahiye' });
    const user = await getUserByPhone(phone, cc);
    if (!user) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    const { data, error } = await supabase.from('users').update({ role, is_active: true, last_seen: new Date().toISOString() }).eq('phone', user.phone).select().single();
    if (error || !data) return res.status(404).json({ success: false, message: 'Pehle Phone Save Karo' });
    res.json({ success: true, message: 'Role Save Ho Gaya', user: publicUser(data) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.saveProfile = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    // ✅ Sirf Asli Column lo - gmail / shopName / profilePic Database me Nahi Hain!
    let { name, email, photo, country, city, role } = req.body;
    if (req.body.gmail && !email) email = req.body.gmail;
    if (req.body.shopName && !name) name = req.body.shopName;
    if (req.body.profilePic && !photo) photo = req.body.profilePic;
    if (!phone) return res.status(400).json({ success: false, message: 'Phone chahiye' });
    const firstDigitError = await validatePhoneFirstDigit(phone, cc);
    if (firstDigitError) {
      return res.status(400).json({ success: false, message: firstDigitError });
    }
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
    let user = await getUserByPhone(phone, cc);
    if (user) {
      const { data, error } = await supabase.from('users').update(update).eq('phone', user.phone).select().single();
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
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    if (!phone) return res.status(400).json({ success: false, message: 'Valid phone chahiye' });
    const user = await getUserByPhone(phone, cc);
    if (user) await supabase.from('users').update({ is_active: true, last_seen: new Date().toISOString() }).eq('phone', user.phone);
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
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    const email = req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    if (!phone && !email) {
      return res.status(400).json({ success: false, message: 'Phone ya Email chahiye' });
    }
    const variants = phoneVariants(phone, cc);
    const deleted = {};
    if (phone) {
      const user = await getUserByPhone(phone, cc);
      if (user) {
        const { data: u } = await supabase.from('users').delete().eq('phone', user.phone).select();
        deleted.users = u ? u.length : 0;
      } else deleted.users = 0;
      const { data: p } = await supabase.from('products').delete().in('phone', variants).select();
      deleted.products = p ? p.length : 0;
      const { data: c1 } = await supabase.from('worker_cards').delete().in('phone', variants).select();
      const { data: c2 } = await supabase.from('worker_cards').delete().in('owner_phone', variants).select();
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

// ===== ✅ FINAL SUBSCRIPTION LOGIC - 31 Din Pure -> Lock -> Admin Approve -> 0 se Start =====
exports.startSubscription = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    if (!phone) return res.status(400).json({ success: false, message: 'Phone chahiye' });
    const user = await getUserByPhone(phone, cc);
    if (!user) return res.status(404).json({ success: false, message: 'User nahi mila' });
    if (!user.shop_sub_start) {
      const startDate = new Date().toISOString();
      let update = supabase.from('users').update({
        shop_sub_start: startDate,
        shop_force_lock: false,
        shop_lock_approved: false,
      }).eq('phone', user.phone);
      if (user.shop_sub_start === null || user.shop_sub_start === undefined) {
        update = update.is('shop_sub_start', null);
      } else {
        update = update.eq('shop_sub_start', user.shop_sub_start);
      }
      const { data, error } = await update.select().maybeSingle();
      if (error) throw new Error(error.message);
      if (data) {
        return res.json({ success: true, message: '31 Din Shuru Ho Gaye', shopSubStart: data.shop_sub_start });
      }
      const latestUser = await getUserByPhone(phone, cc);
      if (!latestUser?.shop_sub_start) {
        return res.status(409).json({ success: false, message: 'Subscription start date set nahi ho saki' });
      }
      return res.json({ success: true, message: '31 Din Shuru Ho Gaye', shopSubStart: latestUser.shop_sub_start });
    }
    res.json({ success: true, message: '31 Din Shuru Ho Gaye', shopSubStart: user.shop_sub_start });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

// ✅ FINAL - Har 31 Din Baad Lock
exports.getLockStatus = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.params.phone || req.body.phone || req.query.phone, cc);
    if (!phone) return res.status(400).json({ success: false, message: 'Phone chahiye' });
    const user = await getUserByPhone(phone, cc);
    if (!user || !user.shop_sub_start) {
      return res.json({ success: true, isLocked: false, daysLeft: TOTAL_DAYS, daysUsed: 0, shopForceLock: false });
    }
    const elapsedMs = new Date() - new Date(user.shop_sub_start);
    const used = Math.floor(elapsedMs / DAY_MS);
    const safeUsed = used < 0 ? 0 : used;
    const left = TOTAL_DAYS - safeUsed;
    const isLocked = elapsedMs >= TOTAL_MS || user.shop_force_lock === true;
    res.json({ success: true, isLocked, daysLeft: left > 0 ? left : 0, daysUsed: safeUsed > TOTAL_DAYS ? TOTAL_DAYS : safeUsed, shopForceLock: user.shop_force_lock, shopSubStart: user.shop_sub_start });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

// ✅ SIRF TAB RESET KARO JAB SHOP LOCK HO - NAHI TO PURANI DATE HI RAKHO
const unlockShopByPhone = async (phone, source = 'admin', cc = '') => {
  const user = await getUserByPhone(phone, cc);
  if (!user) return null;
  if (!user.shop_sub_start) {
    const startDate = new Date().toISOString();
    let update = supabase.from('users').update({
      shop_sub_start: startDate,
      shop_last_pay: startDate,
      shop_force_lock: false,
      shop_lock_approved: true,
      last_payment_source: source,
    }).eq('phone', user.phone);
    if (user.shop_sub_start === null || user.shop_sub_start === undefined) {
      update = update.is('shop_sub_start', null);
    } else {
      update = update.eq('shop_sub_start', user.shop_sub_start);
    }
    const { data, error } = await update.select().maybeSingle();
    if (error) return null;
    if (data) return { user: data, restarted: true };
    const latestUser = await getUserByPhone(phone, cc);
    return latestUser ? { user: latestUser, restarted: false } : null;
  }
  const elapsedMs = new Date() - new Date(user.shop_sub_start);
  const isExpired = elapsedMs >= TOTAL_MS;
  const isForceLocked = user.shop_force_lock === true;
  if (!isExpired) {
    if (!isForceLocked) {
      console.log('Unlock Skip - 31 din pure nahi hue; shop_sub_start barqarar hai:', phone);
      return { user, restarted: false };
    }
    let update = supabase.from('users').update({
      shop_force_lock: false,
      shop_lock_approved: true,
      last_payment_source: source,
    }).eq('phone', user.phone).eq('shop_sub_start', user.shop_sub_start);
    const { data, error } = await update.select().maybeSingle();
    if (error) return null;
    if (data) return { user: data, restarted: false };
    const latestUser = await getUserByPhone(phone, cc);
    return latestUser ? { user: latestUser, restarted: false } : null;
  }
  const startDate = new Date().toISOString();
  const { data, error } = await supabase.from('users').update({
    shop_sub_start: startDate,
    shop_last_pay: startDate,
    shop_force_lock: false,
    shop_lock_approved: true,
    last_payment_source: source,
  }).eq('phone', user.phone).eq('shop_sub_start', user.shop_sub_start).select().maybeSingle();
  if (error) return null;
  if (data) return { user: data, restarted: true };
  const latestUser = await getUserByPhone(phone, cc);
  return latestUser ? { user: latestUser, restarted: false } : null;
};

exports.unlockShop = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    if (!phone) return res.status(400).json({ success: false, message: 'Phone chahiye' });
    const result = await unlockShopByPhone(phone, 'admin', cc);
    if (!result) return res.status(404).json({ success: false, message: 'Shop nahi mili' });
    const message = result.restarted
      ? 'Admin ne Approve kar diya, naya 31 Din shuru ho gaya'
      : 'Admin ne Approve kar diya; pehle se chal raha 31 Din barqarar hai';
    res.json({ success: true, message, shopSubStart: result.user.shop_sub_start });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

exports.lockShop = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    if (!phone) return res.status(400).json({ success: false, message: 'Phone chahiye' });
    const user = await getUserByPhone(phone, cc);
    if (!user) return res.status(404).json({ success: false, message: 'Shop nahi mili' });
    await supabase.from('users').update({ shop_force_lock: true, shop_lock_approved: false }).eq('phone', user.phone);
    res.json({ success: true, message: 'Shop Lock Kar Di Gayi' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

// ✅ FIX - reportShopLock Ab Sirf Asli Column Save Karega!
exports.reportShopLock = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone, cc);
    const isLocked = req.body.isLocked;
    const daysUsed = req.body.daysUsed;
    const name = req.body.name || req.body.shopName || '';
    const email = req.body.email || req.body.gmail || '';
    const photo = req.body.photo || req.body.profilePic || req.body.image || req.body.avatar || '';
    const city = req.body.city || '';
    const country = req.body.country || '';
    if (phone) {
      console.log('Lock Report mili:', phone, 'Locked:', isLocked, 'DaysUsed:', daysUsed, 'Name:', name, 'Email:', email, 'Photo:', photo ? 'Hai' : 'Nahi');
      const user = await getUserByPhone(phone, cc);
      if (user) {
        const update = {};
        if (name) update.name = name;
        if (email) update.email = email;
        if (photo) update.photo = photo;
        if (city) update.city = city;
        if (country) update.country = country;
        if (Object.keys(update).length > 0) {
          const { error } = await supabase.from('users').update(update).eq('phone', user.phone);
          if (error) console.log('❌ Lock Report Save Fail:', error.message);
          else console.log('✅ Lock Report SAVE ho gayi');
        }
      }
    }
    res.json({ success: true, message: 'Lock Report Save Ho Gayi' });
  } catch (e) {
    console.log('Report Error:', e.message);
    res.json({ success: true, message: 'Lock Report mil gayi' });
  }
};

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
    qr = await uploadBase64ToSupabase(qr, 'payment');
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
    qr = await uploadBase64ToSupabase(qr, 'payment');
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

// ✅ FINAL - Admin Panel me bhi Har 31 Din Baad Lock
exports.getLockedShops = async (req, res) => {
  try {
    const { data: all } = await supabase.from('users').select('*').order('updated_at', { ascending: false });
    const locked = [];
    for (const u of (all || [])) {
      if (!u.shop_sub_start && !u.shop_force_lock) continue;
      const elapsedMs = u.shop_sub_start ? (new Date() - new Date(u.shop_sub_start)) : 0;
      const used = Math.floor(elapsedMs / DAY_MS);
      const safeUsed = used < 0 ? 0 : used;
      const left = TOTAL_DAYS - safeUsed;
      const isLocked = elapsedMs >= TOTAL_MS || u.shop_force_lock === true;
      if (!isLocked) continue;
      locked.push({
        _id: u.id,
        phone: u.phone,
        name: u.name || 'Naam nahi hai',
        shopName: u.name || 'Naam nahi hai',
        email: u.email || '',
        gmail: u.email || '',
        city: u.city || '',
        country: u.country || '',
        photo: u.photo || '',
        profilePic: u.photo || '',
        pic: u.photo || '',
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

// ✅ FINAL - Admin Panel me bhi Har 31 Din Baad Lock
exports.getAllShopsForAdmin = async (req, res) => {
  try {
    const { data: all } = await supabase.from('users').select('*').eq('role', 'shop').order('updated_at', { ascending: false });
    const shops = (all || []).map((u) => {
      let daysUsed = 0;
      let daysLeft = TOTAL_DAYS;
      let isLocked = false;
      if (u.shop_sub_start) {
        const elapsedMs = new Date() - new Date(u.shop_sub_start);
        const used = Math.floor(elapsedMs / DAY_MS);
        daysUsed = used < 0 ? 0 : used;
        daysLeft = TOTAL_DAYS - daysUsed;
        if (daysLeft < 0) daysLeft = 0;
        isLocked = elapsedMs >= TOTAL_MS || u.shop_force_lock === true;
      }
      return {
        _id: u.id,
        phone: u.phone,
        name: u.name || 'Naam nahi hai',
        shopName: u.name || 'Naam nahi hai',
        email: u.email || '',
        gmail: u.email || '',
        city: u.city || '',
        country: u.country || '',
        photo: u.photo || '',
        profilePic: u.photo || '',
        pic: u.photo || '',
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

exports.deleteShopForAdmin = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone || req.body.fullPhone || req.query.phone, cc);
    if (!phone) return res.status(400).json({ success: false, message: 'Shop ka Phone nahi mila' });
    const variants = phoneVariants(phone, cc);
    const deleted = {};
    try {
      const { data: p } = await supabase.from('products').delete().in('phone', variants).select();
      deleted.products = p ? p.length : 0;
    } catch (e) { deleted.products = 0; }
    try { await supabase.from('products').delete().in('owner_phone', variants); } catch (e) {}
    try { await supabase.from('products').delete().in('shop_phone', variants); } catch (e) {}
    try {
      const { data: c1 } = await supabase.from('worker_cards').delete().in('phone', variants).select();
      const { data: c2 } = await supabase.from('worker_cards').delete().in('owner_phone', variants).select();
      deleted.cards = (c1 ? c1.length : 0) + (c2 ? c2.length : 0);
    } catch (e) { deleted.cards = 0; }
    const user = await getUserByPhone(phone, cc);
    if (user) {
      const { data: u } = await supabase.from('users').delete().eq('phone', user.phone).select();
      deleted.users = u ? u.length : 0;
    } else deleted.users = 0;
    console.log('🗑️ Admin ne Shop Delete ki:', phone, deleted, '- Jaise kabhi thi hi nahi');
    return res.json({ success: true, message: 'Shop ka Sara Data Delete ho gaya - Jaise kabhi thi hi nahi', deleted });
  } catch (e) {
    console.log('Admin Delete Shop Error:', e.message);
    return res.json({ success: false, message: e.message });
  }
};
// ===== ADMIN PANEL - Total Users / Shop / Customer / Worker gintee =====
exports.getAdminStats = async (req, res) => {
  try {
    const countByRole = async (role) => {
      const { count, error } = await supabase
        .from('users')
        .select('*', { count: 'exact', head: true })
        .eq('role', role);
      if (error) throw new Error(error.message);
      return count || 0;
    };

    const { count: totalUsers, error } = await supabase
      .from('users')
      .select('*', { count: 'exact', head: true });
    if (error) throw new Error(error.message);

    const [totalShops, totalCustomers, totalWorkers] = await Promise.all([
      countByRole('shop'),
      countByRole('customer'),
      countByRole('worker'),
    ]);

    const total = totalUsers || 0;
    const noRole = total - totalShops - totalCustomers - totalWorkers;

    console.log('📊 Admin Stats:', { total, totalShops, totalCustomers, totalWorkers, noRole });

    res.json({
      success: true,
      totalUsers: total,
      totalShops,
      totalCustomers,
      totalWorkers,
      noRole: noRole > 0 ? noRole : 0,
      // Admin panel ke purane naam bhi bhej diye, jo bhi use ho chal jayega
      users: total,
      shops: totalShops,
      customers: totalCustomers,
      workers: totalWorkers,
    });
  } catch (e) {
    console.log('Admin Stats Error:', e.message);
    res.status(500).json({ success: false, message: e.message });
  }
};