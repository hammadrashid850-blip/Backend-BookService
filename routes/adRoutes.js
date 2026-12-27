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

// R2 par upload - Wapis link aur file ka naam (publicId) dono deta hai
const uploadToR2 = async (buffer, mediaType, originalname, mimetype) => {
  const safeName = String(originalname || (mediaType === 'video' ? 'ad.mp4' : 'ad.jpg')).replace(/\s+/g, '-');
  const key = `ads/${Date.now()}-${safeName}`;
  const url = await uploadPicToR2(buffer, key, mimetype || (mediaType === 'video' ? 'video/mp4' : 'image/jpeg'));
  return { secure_url: url, public_id: key };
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

// ===== NEW - APP BACKGROUND VIDEO =====
// Admin panel se video yahan upload hogi, app yahan se legi
// ads table me hi save hogi, placement = 'appBackground'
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
    // Column na ho to bhi app band na ho, video off bhej do
    res.json({ success: true, enabled: false, videoUrl: '', overlay: 0.78 });
  }
});

router.post('/background', upload.any(), async (req, res) => {
  try {
    const { videoUrl, url, enabled, base64 } = req.body || {};

    // Admin ne band kiya to purani background video off kar do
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

    // Purani background video band karo, sirf nayi chalegi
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
      // Background video ad me kabhi na aaye
      if (a.placement === 'appBackground') return false;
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