const express = require('express');
const router = express.Router();

const {
  checkPhone, savePhone, savePin, saveCity, saveName, saveEmail, saveProfile, verifyPin, savePhoto, saveRole, heartbeat, getActiveWorkers, deleteAccount, startSubscription, getLockStatus, unlockShop, lockShop, reportShopLock, getPaymentSettings, savePaymentSettings, getLockedShops, getAllShopsForAdmin, uploadPaymentQr, getPaymentAccounts, deletePaymentAccount, deleteShopForAdmin, changePin, resetPin, getAdminStats
} = require('../controllers/userController');

router.post('/check-phone', checkPhone);
router.post('/save-phone', savePhone);
router.post('/save-pin', savePin);
router.post('/verify-pin', verifyPin);
// ✅ NEW - Change PIN / Forgot PIN - Database se PIN change hoga
router.post('/change-pin', changePin);
router.post('/reset-pin', resetPin);
router.post('/forgot-pin', resetPin);
router.post('/save-city', saveCity);
router.post('/save-name', saveName);
router.post('/save-email', saveEmail);
router.post('/save-profile', saveProfile);
router.post('/save-photo', savePhoto);
router.post('/save-role', saveRole);
router.post('/heartbeat', heartbeat);
router.get('/active-workers', getActiveWorkers);

// Delete Account - Dono tareeke se chalega - DELETE bhi, POST bhi
router.delete('/delete-account', deleteAccount);
router.post('/delete-account', deleteAccount);

router.post('/shop/start-subscription', startSubscription);
router.get('/shop/lock-status/:phone', getLockStatus);
router.post('/shop/lock-report', reportShopLock);
router.post('/admin/unlock-shop', unlockShop);
router.post('/admin/lock-shop', lockShop);
// ADMIN DELETE SHOP - Admin Panel ke Delete Button se chalega
router.delete('/admin/delete-shop', deleteShopForAdmin);
router.post('/admin/delete-shop', deleteShopForAdmin);
router.get('/payment-settings', getPaymentSettings);
router.post('/payment-settings', savePaymentSettings);
router.post('/upload-payment-qr', uploadPaymentQr);
router.get('/payment-accounts', getPaymentAccounts);
router.post('/delete-payment-account', deletePaymentAccount);
router.get('/admin/locked-shops', getLockedShops);
router.get('/admin/all-shops', getAllShopsForAdmin);

// ===== NEW - ADMIN PANEL STATS - Total Users / Shop / Customer / Worker =====
router.get('/admin/stats', getAdminStats);

module.exports = router;