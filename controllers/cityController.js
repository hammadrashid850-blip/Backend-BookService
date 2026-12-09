const supabase = require('../config/supabase'); // NAYA - config Folder me hai

// Cities List - Supabase se
exports.getCities = async (req, res) => {
  try {
    // Agar country ka filter aaya hai to us hisaab se
    const countryId = req.params.countryId || req.query.countryId || req.query.country || '';

    let query = supabase.from('cities').select('*').order('created_at', { ascending: true });
    if (countryId) {
      query = query.eq('country_id', countryId);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    // Frontend wale format me bhejo - taake App ko fark na lage
    const cities = (data || []).map(c => ({
      ...c,
      id: c.id,
      _id: c.id,
      name: c.name,
      city: c.name,
      countryId: c.country_id,
      country: c.country_name,
      countryName: c.country_name,
      createdAt: c.created_at,
    }));

    res.json({ success: true, cities });
  } catch (e) {
    console.log('❌ getCities Error:', e.message);
    res.status(500).json({ success: false, message: e.message });
  }
};

// City Add - Supabase me
exports.addCity = async (req, res) => {
  console.log('➡️ addCity Aaya - Body:', req.body);
  try {
    let { name, city, countryId, country, countryName } = req.body;
    let cityName = (name || city || '').trim();
    if (!cityName) return res.status(400).json({ success: false, message: 'City ka naam khaali hai' });

    let finalCountryName = (countryName || country || '').trim();
    let finalCountryId = String(countryId || '').trim();

    // Country ko naam se dhoondo - Supabase me
    if (finalCountryName) {
      try {
        const { data: countries } = await supabase.from('countries').select('*');
        const found = (countries || []).find(c => c.name && c.name.toLowerCase() === finalCountryName.toLowerCase());
        if (found) {
          finalCountryId = String(found.id);
          finalCountryName = found.name;
        }
      } catch (e) { console.log('Country dhoondhne me error (ignore):', e.message); }
    }

    // Duplicate Check - Pehle jaisa hi
    const { data: allCities } = await supabase.from('cities').select('*');
    const exists = (allCities || []).find(c => {
      const nameMatch = c.name && c.name.toLowerCase() === cityName.toLowerCase();
      const countryMatch = String(c.country_id || '') === finalCountryId || (c.country_name || '').toLowerCase() === finalCountryName.toLowerCase();
      return nameMatch && countryMatch;
    });

    if (exists) {
      console.log('⚠️ Duplicate City:', cityName);
      return res.status(400).json({ success: false, message: cityName + ' pehle se ' + finalCountryName + ' me hai!' });
    }

    // Nayi City Save - Supabase me
    const { data: newCity, error } = await supabase
      .from('cities')
      .insert([{
        name: cityName,
        country_id: finalCountryId || null,
        country_name: finalCountryName || '',
      }])
      .select()
      .single();

    if (error) throw new Error(error.message);

    console.log('✅ City Save Ho Gayi:', cityName);

    // Frontend wale format me bhejo
    const formatted = {
      ...newCity,
      id: newCity.id,
      _id: newCity.id,
      name: newCity.name,
      city: newCity.name,
      countryId: newCity.country_id,
      country: newCity.country_name,
      countryName: newCity.country_name,
    };

    return res.json({ success: true, message: 'City add ho gayi', city: formatted });

  } catch (e) {
    console.log('❌ addCity Error:', e.message);
    return res.status(500).json({ success: false, message: 'Backend Error: ' + e.message });
  }
};

// City Delete - Supabase se
exports.deleteCity = async (req, res) => {
  try {
    let id = req.params.id;

    // Pehle ID se delete karo, agar na mile to Naam se
    let { data, error } = await supabase.from('cities').delete().eq('id', id).select();
    if (!data || data.length === 0) {
      const result = await supabase.from('cities').delete().eq('name', id).select();
      data = result.data;
      error = result.error;
    }

    if (error) throw new Error(error.message);
    if (!data || data.length === 0) return res.status(404).json({ success: false, message: 'City mili hi nahi' });

    return res.json({ success: true, message: 'City delete ho gayi' });
  } catch (e) {
    console.log('❌ deleteCity Error:', e.message);
    return res.status(500).json({ success: false, message: e.message });
  }
};