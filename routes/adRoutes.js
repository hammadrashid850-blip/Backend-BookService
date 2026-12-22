const express = require('express');
const router = express.Router();
const supabase = require('../config/supabase');
const { v2: cloudinary } = require('cloudinary');
const multer = require('multer');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

if (process.env.CLOUDINARY_URL) {
  const url = process.env.CLOUDINARY_URL.replace('cloudinary://', '');
  const [auth, cloud_name] = url.split('@');
  const [api_key, api_secret] = auth.split(':');
  cloudinary.config({ cloud_name, api_key, api_secret });
} else {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}
console.log('Cloudinary:', cloudinary.config().cloud_name ? 'OK - ' + cloudinary.config().cloud_name : 'MISSING');

const uploadToCloudinary = (buffer, mediaType) => {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: mediaType === 'video' ? 'video' : 'image',
        folder: 'bookworker_ads',
      },
      (err, result) => {
        if (err) reject(err);
        else resolve(result);
      }
    );
    stream.end(buffer);
  });
};

// ===== NEW - Home Card wala field bhi Frontend ko bhejna =====
function formatAd(row) {
  if (!row) return row;
  // Supabase se 'true' / true / 'false' kuch bhi aaye, sahi Boolean bana do
  const isHome = row.show_on_home === true || row.show_on_home === 'true' || row.is_home_card === true || row.is_home_card === 'true' || row.placement === 'customerHome' || row.showOnHome === true || row.showOnHome === 'true';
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
    // ===== NEW - Home Card ke liye =====
    showOnHome: isHome,
    show_on_home: isHome,
    isHomeCard: isHome,
    is_home_card: isHome,
    placement: isHome ? 'customerHome' : (row.placement || 'ads'),
  };
}

const createAd = async (req, res) => {
  try {
    const { title, videoUrl, imageUrl, duration, role, target, audience, mediaType, type, base64, installButtonText, install_button_text, installLink, install_link, installButtonLink, showOnHome, show_on_home, isHomeCard, is_home_card, placement } = req.body;

    const finalInstallText = installButtonText || install_button_text || '';
    let finalInstallLink = installLink || install_link || installButtonLink || '';
    finalInstallLink = String(finalInstallLink).trim();

    // ===== NEW - AdminPanel se Home Card wala checkbox padhna =====
    // AdminPanel FormData se 'true' / 'false' String me aayega, is liye dono check kiya
    const finalShowOnHome = showOnHome === true || showOnHome === 'true' || show_on_home === true || show_on_home === 'true' || isHomeCard === true || isHomeCard === 'true' || is_home_card === true || is_home_card === 'true' || placement === 'customerHome';
    const finalPlacement = finalShowOnHome ? 'customerHome' : (placement || 'ads');

    let finalUrl = videoUrl || imageUrl || '';
    let publicId = '';
    const file = req.file || (Array.isArray(req.files) ? req.files[0] : (req.files?.file?.[0] || req.files?.media?.[0] || req.files?.video?.[0] || req.files?.image?.[0]));
    if (file) {
      const finalType = finalShowOnHome ? 'image' : (mediaType || type || (file.mimetype?.includes('video') ? 'video' : 'image'));
      const uploaded = await uploadToCloudinary(file.buffer, finalType);
      finalUrl = uploaded.secure_url;
      publicId = uploaded.public_id;
    }
    if (!finalUrl && base64) {
      const uploadRes = await cloudinary.uploader.upload(base64, {
        resource_type: 'auto',
        folder: 'bookworker_ads',
      });
      finalUrl = uploadRes.secure_url;
      publicId = uploadRes.public_id;
    }
    if (!finalUrl) {
      return res.status(400).json({ success: false, message: 'Video / Image nahi mila' });
    }
    const finalTarget = target || audience || role || 'both';
    const finalMediaType = finalShowOnHome ? 'image' : (mediaType || type || (finalUrl.includes('.mp4') ? 'video' : 'image'));

    // ===== NEW - Supabase me Home Card wale column ke saath save =====
    let newAd = null;
    let insertError = null;
    // Pehle Home wale column ke saath try karo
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
      // Agar Supabase me column abhi nahi bana to purane tarike se save kar do - Ad to save ho jaye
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
      insertError = null;
    } else {
      newAd = tryData;
    }

    if (insertError) throw new Error(insertError.message);

    res.json({ success: true, message: 'Ad Supabase me save ho gaya', ad: formatAd(newAd) });
  } catch (e) {
    console.log('Ad Create Error:', e);
    res.status(500).json({ success: false, message: e.message });
  }
};

router.post('/', upload.any(), createAd);
router.post('/create', upload.any(), createAd);
router.post('/upload', upload.any(), createAd);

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
    if (ad.public_id) {
      try { await cloudinary.uploader.destroy(ad.public_id, { resource_type: ad.media_type === 'video' ? 'video' : 'image' }); } catch (e) {}
    }
    await supabase.from('ads').delete().eq('id', req.params.id);
    res.json({ success: true, message: 'Ad delete ho gaya' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;