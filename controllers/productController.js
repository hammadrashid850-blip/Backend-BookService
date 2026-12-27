const supabase = require('../config/supabase');
const { uploadBase64ToR2: uploadBase64ToSupabase, deleteFromR2 } = require('../config/r2Storage');

const MAX_PRODUCTS_PER_SHOP = parseInt(process.env.MAX_PRODUCTS_PER_SHOP) || 50;

const normalizeCountryCode = (code) => {
  if (!code) return '';
  let s = String(code).replace(/\D/g, '');
  if (s.startsWith('00')) s = s.slice(2);
  return s;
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

const getLast10 = (p) => {
  const s = String(p || '').replace(/\D/g, '');
  if (!s) return '';
  return s.slice(-10);
};

const isSamePhone = (a, b) => {
  if (!a || !b) return false;
  const la = getLast10(a);
  const lb = getLast10(b);
  if (!la || !lb) return false;
  if (la === lb) return true;
  const na = String(a).replace(/\D/g, '');
  const nb = String(b).replace(/\D/g, '');
  return na === nb;
};

const phoneVariants = (phone, countryCode) => {
  const p = normalizePhone(phone, countryCode);
  if (!p) return [];
  const list = new Set();
  list.add(p);
  list.add('+' + p);
  const last10 = getLast10(p);
  if (last10) {
    list.add(last10);
    list.add('0' + last10);
    list.add('00' + p);
  }
  const cc = normalizeCountryCode(countryCode);
  if (cc && p.startsWith(cc)) {
    const local = p.slice(cc.length);
    list.add(local);
    list.add('0' + local);
  }
  return [...list].filter(Boolean);
};

const getCountryCodeFromReq = (req) => {
  let b = req.body || {};
  let q = req.query || {};
  let v = b.countryCode || b.dialCode || b.callingCode || b.country_code || q.countryCode || q.dialCode || '';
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

const findUserByPhone = async (phone, countryCode) => {
  const variants = phoneVariants(phone, countryCode);
  if (!variants.length) return null;
  const { data } = await supabase.from('users').select('*').in('phone', variants).maybeSingle();
  if (data) return data;
  const { data: all } = await supabase.from('users').select('*').limit(500);
  const found = (all || []).find(u => isSamePhone(u.phone, phone));
  return found || null;
};

const findProductForRating = async (productId, contactPhone) => {
  if (productId) {
    const { data } = await supabase.from('products').select('*').eq('id', productId).maybeSingle();
    if (data) return data;
  }
  if (!contactPhone) return null;
  const { data } = await supabase.from('products').select('*').order('created_at', { ascending: false }).limit(200);
  const found = (data || []).find(p => isSamePhone(p.phone, contactPhone) || isSamePhone(p.owner_phone, contactPhone) || isSamePhone(p.contact_number, contactPhone) || isSamePhone(p.contact_phone, contactPhone));
  return found || null;
};

const resolveShopOwner = async ({ ownerPhone, productId, contactPhone }) => {
  let user = await findUserByPhone(ownerPhone);
  if (user) return { user, ownerPhone: user.phone };
  const product = await findProductForRating(productId, contactPhone);
  const productOwnerPhone = product && (product.owner_phone || product.phone);
  user = await findUserByPhone(productOwnerPhone);
  return {
    user,
    product,
    ownerPhone: user ? user.phone : normalizePhone(productOwnerPhone || ownerPhone),
  };
};

const fixProductForShow = (p) => {
  if (!p) return p;
  const obj = { ...p };
  const displayNumber = obj.contact_number || obj.contact_phone || obj.phone || "";
  obj.contactNumber = displayNumber;
  obj.contactPhone = displayNumber;
  obj.displayPhone = displayNumber;
  obj.showPhone = displayNumber;
  obj.phone = obj.phone || obj.owner_phone || "";
  obj.ownerPhone = obj.owner_phone || obj.phone || "";
  const pics = [obj.pic_url, obj.pic_url2, obj.pic_url3, obj.pic_url4, obj.pic_url5].filter(u => u && String(u).startsWith('http'));
  obj.image = pics[0] || obj.pic_url || obj.image || "";
  obj.images = pics.length ? pics : (obj.pic_url ? [obj.pic_url] : []);
  const cityVal = obj.city || obj.city_name || "";
  if (cityVal) {
    obj.city = cityVal;
    obj.cityName = cityVal;
    obj.shopCity = cityVal;
  }
  const numVal = Number(obj.product_number || obj.product_no || obj.number) || 0;
  if (numVal) {
    obj.productNumber = numVal;
    obj.productNo = numVal;
    obj.number = numVal;
  }
  const descVal = String(obj.description || obj.desc || "").trim();
  obj.description = descVal;
  obj.desc = descVal;
  obj.saleType = obj.sale_type || "";
  obj.model = obj.model || "";
  obj.year = obj.year || "";
  obj.rentType = obj.rent_type || "";
  obj.pricePerDay = obj.price_per_day || "";
  obj.pricePerHour = obj.price_per_hour || "";
  obj._id = obj.id;
  obj.createdAt = obj.created_at;
  obj.likesCount = Number(obj.likes_count) || 0;
  obj.likes = obj.likesCount;
  obj.likedBy = Array.isArray(obj.liked_by) ? obj.liked_by : [];
  // ===== VIEWS =====
  obj.viewsCount = Number(obj.views_count) || 0;
  obj.views = obj.viewsCount;
  obj.viewedBy = Array.isArray(obj.viewed_by) ? obj.viewed_by : [];
  // ===== SCORE - Likes + Views mila kar =====
  obj.score = obj.viewsCount + (obj.likesCount * 5);
  return obj;
};

const cleanCity = (c) => (typeof c === 'string' ? c.trim() : '');

const deletePicFromStorage = async (url) => {
  try {
    if (!url || typeof url !== 'string') return;
    if (url.includes('pravatar')) return;
    await deleteFromR2(url);
    console.log('🖼️ Product Pic R2 se Delete:', url);
  } catch (e) { console.log('Product Pic R2 delete fail:', e.message); }
};

exports.getCurrentUser = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const { phone } = req.query;
    const user = await findUserByPhone(phone, cc);
    if (!user) return res.status(404).json({ message: "User nahi mila" });
    res.json({ user });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

exports.addProduct = async (req, res) => {
  try {
    const { name, price, stock, category, image, images, phone, ownerPhone, contactNumber, contactPhone, city, cityName, shopCity, productNumber, productNo, number, description, desc, saleType, model, year, rentType, pricePerDay, pricePerHour } = req.body;
    const cc = getCountryCodeFromReq(req);
    const loggedInPhone = normalizePhone(ownerPhone || phone, cc);
    if (!name || !price || !loggedInPhone) return res.status(400).json({ message: "Name, Price aur Login phone zaroori hai" });
    const finalCity = cleanCity(city || cityName || shopCity || "");
    console.log('📍 Product Add - City:', finalCity);
    const { data: existingProducts } = await supabase.from('products').select('phone,owner_phone,product_number').limit(500);
    const myProducts = (existingProducts || []).filter(p => isSamePhone(p.phone, loggedInPhone) || isSamePhone(p.owner_phone, loggedInPhone));
    const count = myProducts.length;
    if (count >= MAX_PRODUCTS_PER_SHOP) {
      return res.status(400).json({ message: `Limit Khatam! Ek Shop par sirf ${MAX_PRODUCTS_PER_SHOP} Product add kar sakte ho` });
    }
    let finalNumber = Number(productNumber || productNo || number) || 0;
    if (!finalNumber) {
      const lastNum = Math.max(0, ...myProducts.map(p => Number(p.product_number) || 0));
      finalNumber = Math.max(lastNum, count) + 1;
      console.log('🔢 Auto Product Number banaya:', finalNumber);
    } else {
      console.log('🔢 Frontend se Product Number aaya:', finalNumber);
    }
    const finalDesc = String(description || desc || "").trim();
    let allRawImages = [];
    if (Array.isArray(images) && images.length) allRawImages.push(...images);
    else if (image) allRawImages.push(image);
    allRawImages = [...new Set(allRawImages.filter(Boolean))].slice(0, 5);
    console.log('📸 Product Pics - Total Unique:', allRawImages.length);
    let finalImages = [];
    for (const img of allRawImages) {
      if (img && img.startsWith('data:image')) {
        finalImages.push(await uploadBase64ToSupabase(img, 'products'));
      } else if (img) {
        finalImages.push(img);
      }
    }
    const normContact = contactNumber || contactPhone ? normalizePhone(contactNumber || contactPhone, cc) : "";
    const { data: product, error } = await supabase.from('products').insert([{
      name, price, stock: stock || 0, category: category || '',
      pic_url: finalImages[0] || "",
      pic_url2: finalImages[1] || "",
      pic_url3: finalImages[2] || "",
      pic_url4: finalImages[3] || "",
      pic_url5: finalImages[4] || "",
      phone: loggedInPhone,
      owner_phone: loggedInPhone,
      contact_number: normContact,
      contact_phone: normContact,
      city: finalCity,
      city_name: finalCity,
      product_number: finalNumber,
      description: finalDesc,
      sale_type: saleType || "",
      model: model || "",
      year: year ? String(year) : "",
      rent_type: rentType || "",
      price_per_day: pricePerDay ? String(pricePerDay) : "",
      price_per_hour: pricePerHour ? String(pricePerHour) : "",
      // ===== VIEWS - Naya product 0 se shuru =====
      views_count: 0,
      viewed_by: [],
    }]).select().single();
    if (error) throw new Error(error.message);
    try {
      const variants = phoneVariants(loggedInPhone, cc);
      await supabase.from('users').update({ last_seen: new Date().toISOString() }).in('phone', variants);
    } catch (e) {}
    res.json({ message: "Product add ho gaya", product: fixProductForShow(product) });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

exports.getAllProducts = async (req, res) => {
  try {
    const city = cleanCity(req.query.city || "");
    console.log('📍 getAllProducts - City Filter:', city || 'KOI FILTER NAHI - SAARE BHEJ RAHE HAIN');
    let query = supabase
      .from('products')
      // ===== VIEWS bhi mangwao =====
      .select('id,name,price,stock,category,pic_url,pic_url2,pic_url3,pic_url4,pic_url5,phone,owner_phone,contact_number,contact_phone,city,city_name,product_number,description,created_at,status,likes_count,liked_by,views_count,viewed_by,sale_type,model,year,rent_type,price_per_day,price_per_hour')
      .order('created_at', { ascending: false })
      .limit(200);
    if (city) {
      query = query.eq('city', city);
    }
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    let products = (data || []).map(fixProductForShow);
    // ===== FIX - Likes + Views zyada wala upar =====
    products.sort((a, b) => (b.score - a.score) || ((Number(a.productNumber) || 999) - (Number(b.productNumber) || 999)));
    res.json({ products });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

exports.getShopProducts = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const { phone } = req.query;
    if (!phone) return res.json([]);
    const normPhone = normalizePhone(phone, cc);
    const { data, error } = await supabase
      .from('products')
      .select('id,name,price,stock,category,pic_url,pic_url2,pic_url3,pic_url4,pic_url5,phone,owner_phone,contact_number,contact_phone,city,city_name,product_number,description,created_at,status,likes_count,liked_by,views_count,viewed_by,sale_type,model,year,rent_type,price_per_day,price_per_hour')
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    const mine = (data || []).filter(p => isSamePhone(p.phone, normPhone) || isSamePhone(p.owner_phone, normPhone));
    res.json(mine.map(fixProductForShow));
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

exports.getShopDashboard = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const { phone } = req.query;
    const normPhone = normalizePhone(phone, cc);
    const { data, error } = await supabase.from('products').select('phone,owner_phone,status').limit(500);
    if (error) throw new Error(error.message);
    const mine = (data || []).filter(p => isSamePhone(p.phone, normPhone) || isSamePhone(p.owner_phone, normPhone));
    const totalProducts = mine.length;
    const active = mine.filter(p => p.status === 'active' || !p.status).length;
    res.json({ totalProducts: totalProducts || 0, active: active || totalProducts || 0, orders: 0, pending: 0 });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

exports.getProductById = async (req, res) => {
  try {
    const { data: product, error } = await supabase.from('products').select('*').eq('id', req.params.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!product) return res.status(404).json({ message: "Product nahi mila" });
    res.json({ product: fixProductForShow(product) });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

exports.updateProduct = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const body = { ...req.body };
    if (body.phone) body.phone = normalizePhone(body.phone, cc);
    if (body.ownerPhone) body.owner_phone = normalizePhone(body.ownerPhone, cc);
    if (body.contactNumber) body.contact_phone = normalizePhone(body.contactNumber, cc);
    if (body.contactPhone && !body.contactNumber) body.contact_number = normalizePhone(body.contactPhone, cc);
    const newCity = cleanCity(body.city || body.cityName || body.shopCity || "");
    if (newCity) {
      body.city = newCity;
      body.city_name = newCity;
    } else {
      delete body.city;
      delete body.city_name;
    }
    const numVal = Number(body.productNumber || body.productNo || body.number) || 0;
    if (numVal) body.product_number = numVal;
    if (body.description !== undefined || body.desc !== undefined) {
      body.description = String(body.description || body.desc || "").trim();
    }
    if (body.saleType !== undefined) body.sale_type = body.saleType || "";
    if (body.model !== undefined) body.model = body.model || "";
    if (body.year !== undefined) body.year = body.year ? String(body.year) : "";
    if (body.rentType !== undefined) body.rent_type = body.rentType || "";
    if (body.pricePerDay !== undefined) body.price_per_day = body.pricePerDay ? String(body.pricePerDay) : "";
    if (body.pricePerHour !== undefined) body.price_per_hour = body.pricePerHour ? String(body.pricePerHour) : "";
    let editImages = [];
    if (Array.isArray(body.images) && body.images.length) editImages = body.images;
    else if (body.image) editImages = [body.image];
    editImages = [...new Set(editImages.filter(Boolean))].slice(0, 5);
    if (editImages.length) {
      const finalEdit = [];
      for (const img of editImages) {
        if (img && img.startsWith('data:image')) {
          finalEdit.push(await uploadBase64ToSupabase(img, 'products'));
        } else {
          finalEdit.push(img);
        }
      }
      body.pic_url = finalEdit[0] || "";
      body.pic_url2 = finalEdit[1] || "";
      body.pic_url3 = finalEdit[2] || "";
      body.pic_url4 = finalEdit[3] || "";
      body.pic_url5 = finalEdit[4] || "";
    }
    delete body._id; delete body.productNumber; delete body.productNo; delete body.number;
    delete body.cityName; delete body.shopCity; delete body.ownerPhone; delete body.contactNumber; delete body.contactPhone;
    delete body.image; delete body.images; delete body.photo; delete body.desc; delete body.createdAt;
    delete body.rentType; delete body.saleType; delete body.pricePerDay; delete body.pricePerHour;
    // ===== VIEWS / LIKES edit se na badlen =====
    delete body.views; delete body.viewsCount; delete body.views_count; delete body.viewedBy; delete body.viewed_by;
    delete body.likes; delete body.likesCount; delete body.likes_count; delete body.likedBy; delete body.liked_by; delete body.score;
    const { data: product, error } = await supabase.from('products').update(body).eq('id', req.params.id).select().single();
    if (error) throw new Error(error.message);
    if (!product) return res.status(404).json({ message: "Product nahi mila" });
    res.json({ message: "Update ho gaya", product: fixProductForShow(product) });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

exports.deleteProduct = async (req, res) => {
  try {
    const { data: product } = await supabase.from('products').select('*').eq('id', req.params.id).maybeSingle();
    if (!product) return res.status(404).json({ message: "Product nahi mila" });
    if (product.pic_url) await deletePicFromStorage(product.pic_url);
    if (product.pic_url2) await deletePicFromStorage(product.pic_url2);
    if (product.pic_url3) await deletePicFromStorage(product.pic_url3);
    if (product.pic_url4) await deletePicFromStorage(product.pic_url4);
    if (product.pic_url5) await deletePicFromStorage(product.pic_url5);
    await supabase.from('products').delete().eq('id', req.params.id);
    res.json({ message: "Product delete ho gaya" });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

exports.rateShop = async (req, res) => {
  try {
    const { ownerPhone, productId, contactNumber } = req.body;
    const rating = Number(req.body.rating);
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ message: '1 se 5 tak valid rating zaroori hai' });
    }
    const resolved = await resolveShopOwner({ ownerPhone, productId, contactPhone: contactNumber || req.body.shopPhone });
    if (!resolved.ownerPhone) {
      return res.status(400).json({ message: 'Shop ka Login owner phone nahi mila' });
    }
    const ownerVariants = phoneVariants(resolved.ownerPhone);
    const { data: existing } = await supabase.from('shop_ratings').select('*').in('owner_phone', ownerVariants).maybeSingle();
    const ratingFields = {
      owner_phone: resolved.ownerPhone,
      shop_phone: resolved.user ? resolved.user.phone : "",
      shop_name: resolved.user ? resolved.user.name : "",
      shop_pic: resolved.user ? resolved.user.photo : "",
      shop_email: resolved.user ? resolved.user.email : "",
      last_rating: rating,
      product_id: resolved.product ? resolved.product.id : (productId || null),
    };
    let updated;
    if (existing) {
      const newTotal = (existing.total_rating || 0) + rating;
      const newCount = (existing.total_count || 0) + 1;
      const { data, error } = await supabase.from('shop_ratings').update({
        ...ratingFields,
        total_rating: newTotal,
        total_count: newCount,
        avg_rating: newTotal / newCount,
      }).eq('id', existing.id).select().single();
      if (error) throw new Error(error.message);
      updated = data;
    } else {
      const { data, error } = await supabase.from('shop_ratings').insert([{
        ...ratingFields,
        total_rating: rating,
        total_count: 1,
        avg_rating: rating,
      }]).select().single();
      if (error) throw new Error(error.message);
      updated = data;
    }
    res.json({ success: true, shop: updated });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

exports.getTopRatedShops = async (req, res) => {
  try {
    const { data: ratings } = await supabase.from('shop_ratings').select('*').order('avg_rating', { ascending: false }).order('total_count', { ascending: false }).limit(10);
    const shops = [];
    for (const shop of (ratings || [])) {
      const product = await findProductForRating(shop.product_id, shop.shop_phone);
      const productOwnerPhone = product && (product.owner_phone || product.phone);
      const user = await findUserByPhone(productOwnerPhone || shop.owner_phone || shop.shop_phone);
      if (!user) {
        shops.push({
          ...shop,
          adminStars: 0,
          admin_stars: 0,
          name: shop.shop_name || 'Shop Owner',
          shop_name: shop.shop_name || 'Shop Owner',
          phone: shop.shop_phone || shop.owner_phone || '',
          shop_phone: shop.shop_phone || shop.owner_phone || '',
          email: shop.shop_email || '',
          gmail: shop.shop_email || '',
          photo: shop.shop_pic || '',
          profilePic: shop.shop_pic || '',
          pic: shop.shop_pic || '',
          rating: shop.avg_rating || 0,
          avgRating: shop.avg_rating || 0,
          totalRatings: shop.total_count || 0,
        });
        continue;
      }
      const changed = shop.owner_phone !== user.phone || shop.shop_phone !== user.phone || shop.shop_name !== user.name || shop.shop_pic !== user.photo || shop.shop_email !== user.email;
      if (changed) {
        await supabase.from('shop_ratings').update({
          owner_phone: user.phone,
          shop_phone: user.phone,
          shop_name: user.name,
          shop_pic: user.photo,
          shop_email: user.email,
        }).eq('id', shop.id);
      }
      shops.push({
        ...shop,
        adminStars: user.admin_stars || 0,
        admin_stars: user.admin_stars || 0,
        owner_phone: user.phone,
        shop_phone: user.phone,
        shop_name: user.name,
        shop_pic: user.photo,
        shop_email: user.email,
        name: user.name || shop.shop_name || 'Shop Owner',
        phone: user.phone || shop.shop_phone || '',
        email: user.email || shop.shop_email || '',
        gmail: user.email || shop.shop_email || '',
        photo: user.photo || shop.shop_pic || '',
        profilePic: user.photo || shop.shop_pic || '',
        pic: user.photo || shop.shop_pic || '',
        city: user.city || shop.city || '',
        rating: shop.avg_rating || 0,
        avgRating: shop.avg_rating || 0,
        totalRatings: shop.total_count || 0,
        avg_rating: shop.avg_rating || 0,
      });
    }
    res.json({ shops, topShops: shops, success: true });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

exports.giveAdminStar = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.body.phone || req.body.shopPhone || req.body.ownerPhone || '', cc);
    let stars = Number(req.body.stars);
    if (!phone) return res.status(400).json({ success: false, message: 'Shop ka Phone nahi mila' });
    if (!stars || stars < 1) stars = 1;
    if (stars > 3) stars = 3;
    const user = await findUserByPhone(phone, cc);
    if (!user) return res.status(404).json({ success: false, message: 'Shop nahi mili' });
    const { data, error } = await supabase.from('users').update({ admin_stars: stars }).eq('phone', user.phone).select().single();
    if (error) throw new Error(error.message);
    console.log('⭐ Admin ne Star diya:', user.phone, stars);
    return res.json({ success: true, message: `${stars} Star De Diya Gaya ✓`, stars: data.admin_stars, adminStars: data.admin_stars, phone: data.phone });
  } catch (e) {
    console.log('Admin Star Error:', e.message);
    return res.status(500).json({ success: false, message: e.message });
  }
};

exports.getAdminStars = async (req, res) => {
  try {
    const cc = getCountryCodeFromReq(req);
    const phone = normalizePhone(req.params.phone || req.query.phone || '', cc);
    if (!phone) return res.status(400).json({ success: false, message: 'Phone chahiye' });
    const user = await findUserByPhone(phone, cc);
    if (!user) return res.status(404).json({ success: false, message: 'Shop nahi mili' });
    return res.json({ success: true, stars: user.admin_stars || 0, adminStars: user.admin_stars || 0, phone: user.phone });
  } catch (e) {
    return res.status(500).json({ success: false, message: e.message });
  }
};

exports.toggleProductLike = async (req, res) => {
  try {
    const phone = String(req.body.phone || req.body.userPhone || '').replace(/\D/g, '');
    if (!phone) return res.status(400).json({ success: false, message: 'Phone nahi mila' });
    const me = getLast10(phone);

    const { data: product, error } = await supabase
      .from('products')
      .select('id, liked_by, likes_count')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!product) return res.status(404).json({ success: false, message: 'Product nahi mila' });

    let likedBy = Array.isArray(product.liked_by) ? product.liked_by : [];
    let liked;
    if (likedBy.includes(me)) {
      likedBy = likedBy.filter(p => p !== me);
      liked = false;
    } else {
      likedBy.push(me);
      liked = true;
    }

    const { data, error: updateError } = await supabase
      .from('products')
      .update({ liked_by: likedBy, likes_count: likedBy.length })
      .eq('id', req.params.id)
      .select()
      .single();
    if (updateError) throw new Error(updateError.message);

    res.json({ success: true, liked, likesCount: likedBy.length, likes: likedBy.length, product: fixProductForShow(data) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

// ===== VIEWS - Ek phone se ek hi view, dobara kholne par nahi barhega =====
exports.addProductView = async (req, res) => {
  try {
    const phone = String(req.body.phone || req.body.userPhone || '').replace(/\D/g, '');
    if (!phone) return res.status(400).json({ success: false, message: 'Phone nahi mila' });
    const me = getLast10(phone);

    const { data: product, error } = await supabase
      .from('products')
      .select('id, viewed_by, views_count')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!product) return res.status(404).json({ success: false, message: 'Product nahi mila' });

    let viewedBy = Array.isArray(product.viewed_by) ? product.viewed_by : [];
    if (viewedBy.includes(me)) {
      return res.json({ success: true, alreadyViewed: true, viewsCount: viewedBy.length, views: viewedBy.length });
    }
    viewedBy.push(me);

    const { data, error: updateError } = await supabase
      .from('products')
      .update({ viewed_by: viewedBy, views_count: viewedBy.length })
      .eq('id', req.params.id)
      .select()
      .single();
    if (updateError) throw new Error(updateError.message);

    console.log('👁 Product View:', req.params.id, viewedBy.length);
    res.json({ success: true, alreadyViewed: false, viewsCount: viewedBy.length, views: viewedBy.length, product: fixProductForShow(data) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};