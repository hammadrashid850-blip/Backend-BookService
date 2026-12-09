const express = require('express');
const router = express.Router();
const supabase = require('../config/supabase'); // NAYA - config Folder me hai

// Country ko Frontend wale format me badalna
function formatCountry(c) {
  if (!c) return c;
  return {
    ...c,
    id: c.id,
    _id: c.id,
    name: c.name,
    flag: c.flag,
    code: c.code,
    dialCode: c.code,
    callingCode: c.code,
    phoneLength: c.phone_length,
    numberLength: c.phone_length,
    phoneNumberLength: c.phone_length,
    firstDigit: c.first_digit,
    firstDigits: c.first_digit,
    isActive: c.is_active,
  };
}

router.get('/', async (req, res) => {
  try {
    const { data: countries, error } = await supabase.from('countries').select('*').order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    res.json({ countries: (countries || []).map(formatCountry), success: true });
  } catch (e) { res.status(500).json({ message: e.message }); }
});

router.get('/:id', async (req, res) => {
  try {
    const { data: c, error } = await supabase.from('countries').select('*').eq('id', req.params.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!c) return res.status(404).json({ message: 'Country nahi mili' });
    const formatted = formatCountry(c);
    res.json({ country: formatted, ...formatted });
  } catch (e) { res.status(500).json({ message: e.message }); }
});

async function addCountryHandler(req, res) {
  try {
    console.log('POST /api/countries/add - Body:', req.body);
    let { name, flag, code, dialCode, phoneLength, firstDigit } = req.body;
    let cleanFirst = (firstDigit || req.body.firstDigits || '').toString().replace(/[^0-9]/g, '');
    let finalCode = code || dialCode || '';
    let finalLen = phoneLength || req.body.numberLength || '';
    if (!name) return res.status(400).json({ success: false, message: 'Country ka Naam chahiye' });

    const { data: country, error } = await supabase.from('countries').insert([{
      name: name.trim(),
      flag: flag || '',
      code: finalCode,
      phone_length: finalLen ? parseInt(finalLen) : null,
      first_digit: cleanFirst,
      is_active: true,
    }]).select().single();

    if (error) throw new Error(error.message);
    res.json({ success: true, country: formatCountry(country) });
  } catch (e) { res.status(500).json({ message: e.message }); }
}

router.post('/add', addCountryHandler);
router.post('/', addCountryHandler);

router.delete('/:id', async (req, res) => {
  try {
    const { error } = await supabase.from('countries').delete().eq('id', req.params.id);
    if (error) throw new Error(error.message);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ message: e.message }); }
});

module.exports = router;