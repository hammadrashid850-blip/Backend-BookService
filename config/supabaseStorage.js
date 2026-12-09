const supabase = require('./supabase');

async function uploadPicToSupabase(buffer, fileName, mimetype) {
  const { error } = await supabase.storage
    .from('pics')
    .upload(fileName, buffer, {
      contentType: mimetype || 'image/jpeg',
      upsert: true,
    });
  if (error) throw new Error(error.message);
  const { data } = supabase.storage.from('pics').getPublicUrl(fileName);
  return data.publicUrl;
}

async function uploadBase64ToSupabase(base64, folder) {
  if (!base64 || !base64.startsWith('data:image')) return base64;
  const matches = base64.match(/^data:(image\/\w+);base64,(.+)$/);
  if (!matches) return base64;
  const mimetype = matches[1];
  const buffer = Buffer.from(matches[2], 'base64');
  const ext = mimetype.split('/')[1] || 'jpg';
  const fileName = `${folder || 'pics'}/${Date.now()}-${Math.floor(Math.random() * 10000)}.${ext}`;
  return await uploadPicToSupabase(buffer, fileName, mimetype);
}

module.exports = { uploadPicToSupabase, uploadBase64ToSupabase };