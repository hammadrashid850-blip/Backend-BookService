const supabase = require('../config/supabase'); // NAYA - MongoDB hata diya

const normalizePhone = (phone) => (typeof phone === 'string' ? phone.replace(/\D/g, '') : '');

const phoneVariants = (phone) => {
  const p = normalizePhone(phone);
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

const checkProductLimit = async (req, res, next) => {
  try {
    const shopPhone = req.body?.ownerPhone || req.body?.phone;

    if (!shopPhone) {
      return res.status(400).json({ success: false, message: "Phone nahi mila" });
    }

    const variants = phoneVariants(shopPhone);
    const MAX_LIMIT = parseInt(process.env.MAX_PRODUCTS_PER_SHOP) || 50;

    // Supabase se Count - MongoDB wala countDocuments hata diya
    const { count, error } = await supabase
      .from('products')
      .select('*', { count: 'exact', head: true })
      .in('phone', variants);

    if (error) throw new Error(error.message);

    if (count >= MAX_LIMIT) {
      return res.status(400).json({
        success: false,
        message: `Limit Khatam! Aap sirf ${MAX_LIMIT} Product add kar sakte ho. Abhi ${count} hain.`
      });
    }

    next();
  } catch (err) {
    // Agar Check me Error aaye to bhi aage jaane do, Controller khud Check karega
    console.log('Limit check me error:', err.message);
    next();
  }
};

module.exports = checkProductLimit;