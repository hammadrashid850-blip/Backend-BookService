const express = require('express');
const router = express.Router();
const c = require('../controllers/cityController');

console.log('✅ City Routes Loaded');

router.get('/', c.getCities);
router.get('/country/:countryId', c.getCities);
router.post('/', c.addCity);
router.post('/add', c.addCity);
router.delete('/:id', c.deleteCity);

module.exports = router;