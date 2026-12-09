const supabase = require('../config/supabase'); // NAYA
const { uploadBase64ToSupabase } = require('../config/supabaseStorage'); // NAYA - Pics ke liye

const MAX_PRODUCTS_PER_SHOP = parseInt(process.env.MAX_PRODUCTS_PER_SHOP) || 50;

const normalizePhone = (phone) => (typeof phone === 'string' ? phone.replace(/\D/g, '') : '');

const phoneVariants = (phone) => {
  const p = normalizePhone(phone);
  if (!p) return [];
  const list = new Set([p]);
  if (p.startsWith('92')) {
    const local = p.slice(2);
    list.add('0' + local);
    list.add(local);
    list.add('+' + p);
  } else if (p.startsWith('0')) {
    const local = p.slice(1);
    const international = '92' + local;
    list.add(local);
    list.add(international);
    list.add('+' + international);
  } else if (/^3\d{9}$/.test(p)) {
    list.add('0' + p);
    list.add('92' + p);
    list.add('+92' + p);
  }
  return [...list];
};

const findUserByPhone = async (phone) => {
  const variants = phoneVariants(phone);
  if (!variants.length) return null;
  const { data } = await supabase.from('users').select('*').in('phone', variants).maybeSingle();
  return data;
};

const findProductForRating = async (productId, contactPhone) => {
  if (productId) {
    const { data } = await supabase.from('products').select('*').eq('id', productId).maybeSingle();
    if (data) return data;
  }
  const variants = phoneVariants(contactPhone);
  if (!variants.length) return null;
  const { data } = await supabase.from('products').select('*').in('phone', variants).order('created_at', { ascending: false }).limit(1).maybeSingle();
  return data;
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

// Product ko Frontend wale format me badalna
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
  obj.image = obj.pic_url || obj.image || "";
  obj.images = obj.images || (obj.pic_url ? [obj.pic_url] : []);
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
  obj._id = obj.id;
  obj.createdAt = obj.created_at;
  return obj;
};

const cleanCity = (c) => (typeof c === 'string' ? c.trim() : '');

// Supabase Storage se Pic Delete karne ka Helper - URL se Path nikal kar Delete karta hai
const deletePicFromStorage = async (url) => {
  try {
    if (!url || typeof url !== 'string') return;
    if (url.includes('pravatar') || url.includes('cloudinary')) return;
    if (!url.includes('/pics/')) return;
    const path = url.split('/pics/')[1].split('?')[0];
    if (!path) return;
    const { error } = await supabase.storage.from('pics').remove([decodeURIComponent(path)]);
    if (error) {
      const { error: error2 } = await supabase.storage.from('pics').remove([path]);
      if (!error2) console.log('🖼️ Product Pic Storage se Delete:', path);
      else console.log('Product Pic Storage delete fail:', path, error2.message);
    } else console.log('🖼️ Product Pic Storage se Delete:', path);
  } catch (e) { console.log('Product Pic Storage delete fail:', e.message); }
};

exports.getCurrentUser = async (req, res) => {
  try {
    const { phone } = req.query;
    const user = await findUserByPhone(phone);
    if (!user) return res.status(404).json({ message: "User nahi mila" });
    res.json({ user });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

exports.addProduct = async (req, res) => {
  try {
    const { name, price, stock, category, image, images, phone, ownerPhone, contactNumber, contactPhone, city, cityName, shopCity, productNumber, productNo, number, description, desc } = req.body;
    const loggedInPhone = normalizePhone(ownerPhone || phone);
    if (!name || !price || !loggedInPhone) return res.status(400).json({ message: "Name, Price aur Login phone zaroori hai" });

    const finalCity = cleanCity(city || cityName || shopCity || "");
    console.log('📍 Product Add - City:', finalCity);

    // 50 Product Limit Check
    const variants = phoneVariants(loggedInPhone);
    const { count } = await supabase.from('products').select('*', { count: 'exact', head: true }).in('phone', variants);
    if (count >= MAX_PRODUCTS_PER_SHOP) {
      return res.status(400).json({ message: `Limit Khatam! Ek Shop par sirf ${MAX_PRODUCTS_PER_SHOP} Product add kar sakte ho` });
    }

    let finalNumber = Number(productNumber || productNo || number) || 0;
    if (!finalNumber) {
      const { data: allProducts } = await supabase.from('products').select('product_number').in('phone', variants).order('product_number', { ascending: false }).limit(1);
      const lastNum = Number(allProducts?.[0]?.product_number) || 0;
      finalNumber = Math.max(lastNum, count) + 1;
      console.log('🔢 Auto Product Number banaya:', finalNumber);
    } else {
      console.log('🔢 Frontend se Product Number aaya:', finalNumber);
    }

    const finalDesc = String(description || desc || "").trim();

    // ===== FIX - 2 Pics nahi banengi, sirf 1 banegi, wahi Show hogi =====
    // Agar image aur images[0] dono same hain to sirf 1 dafa Upload karo, 2 dafa nahi
    // Pehle saari Pics ko ek List me jama karo, Duplicate hatao, phir sirf 1 dafa Upload karo
    let allRawImages = [];
    if (image) allRawImages.push(image);
    if (Array.isArray(images)) allRawImages.push(...images);
    // Duplicate Base64 hata do - Wahi Pic 2 dafa Upload na ho
    allRawImages = [...new Set(allRawImages.filter(Boolean))];
    console.log('📸 Product Pics - Total Unique:', allRawImages.length);

    let finalImages = [];
    for (const img of allRawImages) {
      if (img && img.startsWith('data:image')) {
        console.log('📸 Product Pic Supabase Storage par ja rahi hai... 1 dafa');
        finalImages.push(await uploadBase64ToSupabase(img, 'products'));
      } else if (img) {
        finalImages.push(img);
      }
    }
    let finalPicUrl = finalImages[0] || "";

    const { data: product, error } = await supabase.from('products').insert([{
      name, price, stock: stock || 0, category: category || '',
      pic_url: finalPicUrl,
      phone: loggedInPhone,
      owner_phone: loggedInPhone,
      contact_number: contactNumber || contactPhone || "",
      contact_phone: contactNumber || contactPhone || "",
      city: finalCity,
      city_name: finalCity,
      product_number: finalNumber,
      description: finalDesc,
    }]).select().single();

    if (error) throw new Error(error.message);

    try {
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
    const { data, error } = await supabase.from('products').select('*').order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    let products = (data || []).map(fixProductForShow);
    if (city) {
      const lowerCity = city.toLowerCase();
      products = products.filter(p => (p.city || '').toLowerCase() === lowerCity);
    }
    res.json({ products });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

exports.getShopProducts = async (req, res) => {
  try {
    const { phone } = req.query;
    if (!phone) return res.json({ products: [] });
    const variants = phoneVariants(phone);
    const { data, error } = await supabase.from('products').select('*').in('phone', variants).order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    res.json({ products: (data || []).map(fixProductForShow) });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

exports.getShopDashboard = async (req, res) => {
  try {
    const { phone } = req.query;
    const variants = phoneVariants(phone);
    const { count: totalProducts } = await supabase.from('products').select('*', { count: 'exact', head: true }).in('phone', variants);
    const { count: active } = await supabase.from('products').select('*', { count: 'exact', head: true }).in('phone', variants).eq('status', 'active');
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
    const body = { ...req.body };
    if (body.phone) body.phone = normalizePhone(body.phone);
    if (body.ownerPhone) body.owner_phone = normalizePhone(body.ownerPhone);
    if (body.contactNumber) body.contact_phone = body.contactNumber;
    if (body.contactPhone && !body.contactNumber) body.contact_number = body.contactPhone;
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
    // Pic agar base64 hai to Storage par daalo - Purani Pic bhi Delete karo taake Orphan na bane
    if (body.image && body.image.startsWith('data:image')) {
      try {
        const { data: old } = await supabase.from('products').select('pic_url').eq('id', req.params.id).maybeSingle();
        if (old?.pic_url) await deletePicFromStorage(old.pic_url);
      } catch (e) {}
      body.pic_url = await uploadBase64ToSupabase(body.image, 'products');
    }
    if (body.pic_url && body.pic_url.startsWith('data:image')) {
      try {
        const { data: old } = await supabase.from('products').select('pic_url').eq('id', req.params.id).maybeSingle();
        if (old?.pic_url) await deletePicFromStorage(old.pic_url);
      } catch (e) {}
      body.pic_url = await uploadBase64ToSupabase(body.pic_url, 'products');
    }
    // Purane wale extra fields hata do
    delete body._id; delete body.productNumber; delete body.productNo; delete body.number;
    delete body.cityName; delete body.shopCity; delete body.ownerPhone; delete body.contactNumber; delete body.contactPhone;
    delete body.image; delete body.images; delete body.desc; delete body.createdAt;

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
    // ===== FIX - Pehle Storage se Pic Delete karo, phir Database se Product =====
    // Warna Pic Orphan ban kar Storage me pari rehti hai, phir Shop Delete par bhi nahi milti
    const picUrl = product.pic_url || product.image || product.photo || "";
    if (picUrl) await deletePicFromStorage(picUrl);
    if (Array.isArray(product.images)) {
      for (const img of product.images) {
        if (img && img !== picUrl) await deletePicFromStorage(img);
      }
    }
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

// FIX - Top Rated Shops - Ab Naam / Phone / Gmail / Pic sab aayega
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
          // 👇 NAYA - 3 Star Wala Admin Logic - User nahi mila to 0 Star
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
        // 👇 NAYA - 3 Star Wala Admin Logic - Users Table se Admin Star lo
        adminStars: user.admin_stars || 0,
        admin_stars: user.admin_stars || 0,
        owner_phone: user.phone,
        shop_phone: user.phone,
        shop_name: user.name,
        shop_pic: user.photo,
        shop_email: user.email,
        // Dono naam bhej diye - Admin Panel ko jo chahiye wo mil jayega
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

// ===== NAYA - 3 STAR WALA ADMIN LOGIC - Yahan se Shuru =====
// Admin Panel: 3 Khali Star -> Click -> Alert "Aap Star Dena Chahte Hain Kya?" -> OK -> Yahan Save hoga
// App: Shop ke Profile me Yahi 3 Star dikhenge - Jitne Admin ne diye, Utne Bhare hue
exports.giveAdminStar = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone || req.body.shopPhone || req.body.ownerPhone || '');
    let stars = Number(req.body.stars);
    if (!phone) return res.status(400).json({ success: false, message: 'Shop ka Phone nahi mila' });
    if (!stars || stars < 1) stars = 1;
    if (stars > 3) stars = 3;

    const user = await findUserByPhone(phone);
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

// App ke liye - Shop ke Profile me Admin wale 3 Star dikhane ke liye
exports.getAdminStars = async (req, res) => {
  try {
    const phone = normalizePhone(req.params.phone || req.query.phone || '');
    if (!phone) return res.status(400).json({ success: false, message: 'Phone chahiye' });
    const user = await findUserByPhone(phone);
    if (!user) return res.status(404).json({ success: false, message: 'Shop nahi mili' });
    return res.json({ success: true, stars: user.admin_stars || 0, adminStars: user.admin_stars || 0, phone: user.phone });
  } catch (e) {
    return res.status(500).json({ success: false, message: e.message });
  }
};
// ===== NAYA - 3 STAR WALA ADMIN LOGIC - Yahan Khatam =====