const express = require('express');
const router = express.Router();
const supabase = require('../config/supabase');
const { uploadPicToR2, uploadBase64ToR2, deleteFromR2 } = require('../config/r2Storage');
const multer = require('multer');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

console.log('R2 Ads:', process.env.R2_BUCKET_NAME ? 'OK - ' + process.env.R2_BUCKET_NAME : 'MISSING');

const uploadToR2 = async (buffer, mediaType, originalname, mimetype) => {
  const safeName = String(originalname || (mediaType === 'video' ? 'ad.mp4' : 'ad.jpg')).replace(/\s+/g, '-');
  const key = `ads/${Date.now()}-${safeName}`;
  const url = await uploadPicToR2(buffer, key, mimetype || (mediaType === 'video' ? 'video/mp4' : 'image/jpeg'));
  return { secure_url: url, public_id: key };
};

// ===== Home + Product dono ka check =====
function isHomeAd(row) {
  return row.show_on_home === true || row.show_on_home === 'true' || row.is_home_card === true || row.is_home_card === 'true' || row.placement === 'customerHome' || row.showOnHome === true || row.showOnHome === 'true';
}
function isProductAd(row) {
  return row.placement === 'productList' || row.placement === 'products' || row.placement === 'product' || row.show_on_product === true || row.show_on_product === 'true' || row.is_product_card === true || row.is_product_card === 'true' || row.showOnProduct === true || row.showOnProduct === 'true';
}

function formatAd(row) {
  if (!row) return row;
  const isHome = isHomeAd(row);
  const isProduct = isProductAd(row);
  return {
    ...row,
    id: row.id,
    _id: row.id,
    title: row.title,
    mediaUrl: row.media_url,
    url: row.media_url,
    image: row.media_url,
    mediaType: row.media_type,
    type: row.media_type,
    duration: row.duration,
    role: row.role,
    target: row.target,
    audience: row.audience,
    publicId: row.public_id,
    cloudinaryId: row.public_id,
    isActive: row.is_active,
    createdAt: row.created_at,
    installButtonText: row.install_button_text || '',
    installLink: row.install_link || '',
    installButtonLink: row.install_link || '',
    showOnHome: isHome,
    show_on_home: isHome,
    isHomeCard: isHome,
    is_home_card: isHome,
    showOnProduct: isProduct,
    show_on_product: isProduct,
    isProductCard: isProduct,
    is_product_card: isProduct,
    placement: isHome ? 'customerHome' : (isProduct ? 'productList' : (row.placement || 'ads')),
  };
}

const createAd = async (req, res) => {
  try {
    const { title, videoUrl, imageUrl, duration, role, target, audience, mediaType, type, base64, installButtonText, install_button_text, installLink, install_link, installButtonLink, showOnHome, show_on_home, isHomeCard, is_home_card, showOnProduct, show_on_product, isProductCard, is_product_card, placement } = req.body;

    const finalInstallText = installButtonText || install_button_text || '';
    let finalInstallLink = installLink || install_link || installButtonLink || '';
    finalInstallLink = String(finalInstallLink).trim();

    const finalShowOnHome = showOnHome === true || showOnHome === 'true' || show_on_home === true || show_on_home === 'true' || isHomeCard === true || isHomeCard === 'true' || is_home_card === true || is_home_card === 'true' || placement === 'customerHome';
    const finalShowOnProduct = showOnProduct === true || showOnProduct === 'true' || show_on_product === true || show_on_product === 'true' || isProductCard === true || isProductCard === 'true' || is_product_card === true || is_product_card === 'true' || placement === 'productList' || placement === 'products' || placement === 'product';
    const finalPlacement = finalShowOnHome ? 'customerHome' : (finalShowOnProduct ? 'productList' : (placement || 'ads'));

    let finalUrl = videoUrl || imageUrl || '';
    let publicId = '';
    const file = req.file || (Array.isArray(req.files) ? req.files[0] : (req.files?.file?.[0] || req.files?.media?.[0] || req.files?.video?.[0] || req.files?.image?.[0]));
    if (file) {
      const finalType = (finalShowOnHome || finalShowOnProduct) ? 'image' : (mediaType || type || (file.mimetype?.includes('video') ? 'video' : 'image'));
      const uploaded = await uploadToR2(file.buffer, finalType, file.originalname, file.mimetype);
      finalUrl = uploaded.secure_url;
      publicId = uploaded.public_id;
    }
    if (!finalUrl && base64) {
      finalUrl = await uploadBase64ToR2(base64, 'ads');
      publicId = finalUrl.split('/ads/')[1] ? 'ads/' + finalUrl.split('/ads/')[1] : '';
    }
    if (!finalUrl) {
      return res.status(400).json({ success: false, message: 'Video / Image nahi mila' });
    }
    const finalTarget = target || audience || role || 'both';
    const finalMediaType = (finalShowOnHome || finalShowOnProduct) ? 'image' : (mediaType || type || (finalUrl.includes('.mp4') ? 'video' : 'image'));

    let newAd = null;
    const { data: tryData, error: tryError } = await supabase.from('ads').insert([{
      title: title || 'Sponsored',
      media_url: finalUrl,
      media_type: finalMediaType,
      duration: Number(duration) || 10,
      role: finalTarget,
      target: finalTarget,
      audience: finalTarget,
      public_id: publicId,
      is_active: true,
      install_button_text: finalInstallText,
      install_link: finalInstallLink,
      show_on_home: finalShowOnHome,
      is_home_card: finalShowOnHome,
      placement: finalPlacement,
    }]).select().single();

    if (tryError) {
      console.log('Home column nahi mila, purane tarike se save kar raha hun:', tryError.message);
      const { data: fallbackData, error: fallbackError } = await supabase.from('ads').insert([{
        title: title || 'Sponsored',
        media_url: finalUrl,
        media_type: finalMediaType,
        duration: Number(duration) || 10,
        role: finalTarget,
        target: finalTarget,
        audience: finalTarget,
        public_id: publicId,
        is_active: true,
        install_button_text: finalInstallText,
        install_link: finalInstallLink,
      }]).select().single();
      if (fallbackError) throw new Error(fallbackError.message);
      newAd = fallbackData;
    } else {
      newAd = tryData;
    }

    res.json({ success: true, message: 'Ad Supabase me save ho gaya', ad: formatAd(newAd) });
  } catch (e) {
    console.log('Ad Create Error:', e);
    res.status(500).json({ success: false, message: e.message });
  }
};

router.post('/', upload.any(), createAd);
router.post('/create', upload.any(), createAd);
router.post('/upload', upload.any(), createAd);

// ===== APP BACKGROUND VIDEO =====
router.get('/background', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('ads')
      .select('*')
      .eq('placement', 'appBackground')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) throw new Error(error.message);
    const bg = (data || [])[0];
    if (!bg || !bg.media_url) {
      return res.json({ success: true, enabled: false, videoUrl: '', overlay: 0.78 });
    }
    res.json({
      success: true,
      enabled: true,
      videoUrl: bg.media_url,
      url: bg.media_url,
      overlay: 0.78,
      background: { enabled: true, videoUrl: bg.media_url, overlay: 0.78 },
    });
  } catch (e) {
    console.log('Background Video Get Error:', e.message);
    res.json({ success: true, enabled: false, videoUrl: '', overlay: 0.78 });
  }
});

router.post('/background', upload.any(), async (req, res) => {
  try {
    const { videoUrl, url, enabled, base64 } = req.body || {};

    if (enabled === false || enabled === 'false') {
      await supabase.from('ads').update({ is_active: false }).eq('placement', 'appBackground');
      return res.json({ success: true, enabled: false, videoUrl: '', message: 'Background video band ho gayi' });
    }

    let finalUrl = videoUrl || url || '';
    let publicId = '';
    const file = req.file || (Array.isArray(req.files) ? req.files[0] : (req.files?.file?.[0] || req.files?.media?.[0] || req.files?.video?.[0]));
    if (file) {
      const safeName = String(file.originalname || 'background.mp4').replace(/\s+/g, '-');
      const key = `background/${Date.now()}-${safeName}`;
      finalUrl = await uploadPicToR2(file.buffer, key, file.mimetype || 'video/mp4');
      publicId = key;
    }
    if (!finalUrl && base64) {
      finalUrl = await uploadBase64ToR2(base64, 'background');
      publicId = finalUrl.split('/background/')[1] ? 'background/' + finalUrl.split('/background/')[1] : '';
    }
    if (!finalUrl) {
      return res.status(400).json({ success: false, message: 'Background video nahi mili' });
    }

    await supabase.from('ads').update({ is_active: false }).eq('placement', 'appBackground');

    const { data: newBg, error } = await supabase.from('ads').insert([{
      title: 'App Background',
      media_url: finalUrl,
      media_type: 'video',
      duration: 0,
      role: 'both',
      target: 'both',
      audience: 'both',
      public_id: publicId,
      is_active: true,
      install_button_text: '',
      install_link: '',
      show_on_home: false,
      is_home_card: false,
      placement: 'appBackground',
    }]).select().single();
    if (error) throw new Error(error.message);

    res.json({ success: true, enabled: true, videoUrl: finalUrl, message: 'Background video save ho gayi', background: formatAd(newBg) });
  } catch (e) {
    console.log('Background Video Save Error:', e);
    res.status(500).json({ success: false, message: e.message });
  }
});

router.delete('/background', async (req, res) => {
  try {
    const { data: rows, error } = await supabase
      .from('ads')
      .select('*')
      .eq('placement', 'appBackground');
    if (error) throw new Error(error.message);

    for (const row of (rows || [])) {
      if (row.media_url) {
        try { await deleteFromR2(row.media_url); } catch (e) { console.log('R2 se background delete nahi hui:', e.message); }
      } else if (row.public_id) {
        try { await deleteFromR2(row.public_id); } catch (e) {}
      }
    }

    const { error: delError } = await supabase
      .from('ads')
      .delete()
      .eq('placement', 'appBackground');
    if (delError) throw new Error(delError.message);

    res.json({
      success: true,
      enabled: false,
      videoUrl: '',
      message: 'Background video delete ho gayi',
      deleted: (rows || []).length,
    });
  } catch (e) {
    console.log('Background Video Delete Error:', e);
    res.status(500).json({ success: false, message: e.message });
  }
});

// ===== NEW - ProductList ke ads sirf yahan se milengay =====
router.get('/product', async (req, res) => {
  try {
    const { data, error } = await supabase.from('ads').select('*').eq('is_active', true).order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    const ads = (data || []).filter(a => isProductAd(a)).map(formatAd);
    res.json({ success: true, ads: ads, data: ads });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});
router.get('/product-list', async (req, res) => {
  try {
    const { data, error } = await supabase.from('ads').select('*').eq('is_active', true).order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    const ads = (data || []).filter(a => isProductAd(a)).map(formatAd);
    res.json({ success: true, ads: ads, data: ads });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// ===== NEW - CustomerHome ke ads sirf yahan se milengay =====
router.get('/home', async (req, res) => {
  try {
    const { data, error } = await supabase.from('ads').select('*').eq('is_active', true).order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    const ads = (data || []).filter(a => isHomeAd(a)).map(formatAd);
    res.json({ success: true, ads: ads, data: ads });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

router.get('/', async (req, res) => {
  try {
    const { data: ads, error } = await supabase.from('ads').select('*').order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    const formatted = (ads || []).map(formatAd);
    res.json({ success: true, ads: formatted, data: formatted });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

router.get('/active', async (req, res) => {
  try {
    const role = req.query.role || req.query.target || req.query.audience || 'worker';
    const { data: allAds, error } = await supabase.from('ads').select('*').eq('is_active', true).order('created_at', { ascending: true });
    if (error) throw new Error(error.message);

    const ads = (allAds || []).filter(a => {
      const p = a.placement || 'ads';
      if (p !== 'ads') return false;
      if (isHomeAd(a)) return false;
      if (isProductAd(a)) return false;
      const roles = [a.role, a.target, a.audience];
      return roles.includes(role) || roles.includes('both') || roles.includes('all') || (role === 'shop' && roles.includes('shop'));
    }).map(formatAd);

    if (!ads || ads.length === 0) return res.json({ success: false, message: 'Koi Ad nahi hai' });

    console.log(`Ads Active - Role: ${role}, Total: ${ads.length}`);
    ads.forEach((a, i) => console.log(i, a.title));

    res.json({ success: true, ads: ads, ad: ads[0], data: ads });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const { data: ad } = await supabase.from('ads').select('*').eq('id', req.params.id).maybeSingle();
    if (!ad) return res.status(404).json({ success: false, message: 'Ad nahi mila' });
    if (ad.media_url) {
      try { await deleteFromR2(ad.media_url); } catch (e) {}
    }
    await supabase.from('ads').delete().eq('id', req.params.id);
    res.json({ success: true, message: 'Ad delete ho gaya' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;