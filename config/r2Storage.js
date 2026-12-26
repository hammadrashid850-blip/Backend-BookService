const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');

const r2 = new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});

const BUCKET = process.env.R2_BUCKET_NAME;
const PUBLIC_URL = process.env.R2_PUBLIC_URL; // maslan https://pub-xxxx.r2.dev

async function uploadPicToR2(buffer, fileName, mimetype) {
  const key = String(fileName).replace(/\s+/g, '-');
  await r2.send(new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    Body: buffer,
    ContentType: mimetype || 'image/jpeg',
  }));
  return `${PUBLIC_URL}/${key}`;
}

async function uploadBase64ToR2(base64, folder) {
  const match = String(base64).match(/^data:(.+);base64,(.*)$/);
  if (!match) throw new Error('Base64 sahi nahi hai');
  const ext = match[1].split('/')[1] || 'jpg';
  const buffer = Buffer.from(match[2], 'base64');
  return uploadPicToR2(buffer, `${folder}/${Date.now()}.${ext}`, match[1]);
}

async function deleteFromR2(url) {
  if (!url || !url.startsWith(PUBLIC_URL)) return;
  const key = decodeURIComponent(url.replace(PUBLIC_URL + '/', '').split('?')[0]);
  await r2.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
}

module.exports = { uploadPicToR2, uploadBase64ToR2, deleteFromR2 };